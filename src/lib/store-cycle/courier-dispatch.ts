import { randomInt } from "node:crypto";
import { db } from "@/lib/db";
import { sendCodeBySms } from "@/lib/phone-otp";
import { sendPush, type PushOptions } from "@/lib/fcm";
import { courierAssignBlocker, courierCashPositions, courierFeeForOrder, mapsDirectionsLink } from "@/lib/store-cycle/couriers";
import { dispatchBlocker, pickupBlocker } from "@/lib/store-cycle/dispatch-rules";
import { orderRef, raiseStaffAlert, resolveStaffAlerts } from "@/lib/store-cycle/staff-alerts";

/**
 * Courier app dispatch: a confirmed order is offered to the nearest available courier for a short time;
 * if he declines or doesn't answer, the next nearest gets it. No background job is needed — the sweep runs
 * whenever a courier's app checks in (every few seconds while he is available) and when the admin opens dispatch.
 */

export const CLUB_SPOT = { lat: 29.0760696, lng: 31.0986147 };
export const CLUB_PICKUP = {
  name: "FIT ZONE (الجيم)",
  address: "مقبل أمام بنك القاهرة بجوار شاهر للسياحة فوق كازيون",
  link: `https://www.google.com/maps/dir/?api=1&destination=${CLUB_SPOT.lat},${CLUB_SPOT.lng}`,
};

export type Pickup = { name: string; phone: string | null; address: string | null; link: string | null };
type PickupOrder = {
  items: Array<{ id?: string; product: { supplierId: string | null } }>;
  supplierFulfillments: Array<{
    mode: string;
    supplierId: string;
    /** Which order lines this shop sends (the rest comes from the gym). */
    lines?: Array<{ orderItemId: string }>;
    supplier: { name: string; phone: string | null; pickupAddress: string | null; address: string | null; pickupLat: number | null; pickupLng: number | null };
  }>;
};

/** Where the courier collects the order: shops our courier picks up from, and/or the gym for everything else. */
export function orderPickups(order: PickupOrder): Pickup[] {
  const shops: Pickup[] = order.supplierFulfillments
    .filter((f) => f.mode === "courier_pickup")
    .map((f) => ({
      name: f.supplier.name,
      phone: f.supplier.phone,
      address: f.supplier.pickupAddress || f.supplier.address,
      link: mapsDirectionsLink(f.supplier.pickupLat, f.supplier.pickupLng, f.supplier.pickupAddress || f.supplier.address),
    }));
  const byLines = order.items.every((i) => i.id) && order.supplierFulfillments.every((f) => Array.isArray(f.lines));
  const shopLines = new Set(order.supplierFulfillments.flatMap((f) => f.lines?.map((l) => l.orderItemId) ?? []));
  const viaClub =
    order.supplierFulfillments.some((f) => f.mode === "via_club") ||
    (byLines
      ? order.items.some((i) => !shopLines.has(i.id!))
      : order.items.some((i) => !i.product.supplierId || !order.supplierFulfillments.some((f) => f.supplierId === i.product.supplierId))) ||
    shops.length === 0;
  return viaClub ? [...shops, { name: CLUB_PICKUP.name, phone: null, address: CLUB_PICKUP.address, link: CLUB_PICKUP.link }] : shops;
}
export const OFFER_SECONDS = 60;
/** A courier counts as available only if his app checked in recently. */
export const ONLINE_FRESH_MS = 3 * 60 * 1000;
/** Orders a courier may carry at the same time. */
export const MAX_OPEN_PER_COURIER = 3;
/** A restaurant pre-order is offered to a courier this long before its delivery time. */
export const SCHEDULED_DISPATCH_LEAD_MS = 40 * 60 * 1000;
/** After this long, a courier whose offer simply ran out may get the same order again. */
const REOFFER_AFTER_MS = 3 * 60 * 1000;
const DISPATCHABLE = ["confirmed", "preparing", "ready_to_ship"];

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 100) / 100;
}

type OriginOrder = {
  supplierFulfillments: Array<{ mode: string; supplier: { pickupLat: number | null; pickupLng: number | null } }>;
};

/** Where the courier starts: the first shop he collects from (if it has a map spot), otherwise the gym. */
export function pickupOrigin(order: OriginOrder) {
  const shop = order.supplierFulfillments.find((f) => f.mode === "courier_pickup" && f.supplier.pickupLat != null && f.supplier.pickupLng != null);
  return shop ? { lat: shop.supplier.pickupLat!, lng: shop.supplier.pickupLng! } : CLUB_SPOT;
}

type Candidate = { id: string; lat: number | null; lng: number | null; busyWithOffer: boolean; openOrders: number; blocked: boolean };
type PastOffer = { courierId: string; status: string; offeredAt: Date };

/**
 * Nearest courier who may get this order now, or null. Pure, so it can be tested.
 * A courier whose location is unknown still counts, after everyone whose location is known.
 */
export function pickNearestCourier(origin: { lat: number; lng: number }, candidates: Candidate[], past: PastOffer[], now = Date.now()) {
  let best: { id: string; km: number | null; rank: number } | null = null;
  for (const c of candidates) {
    if (c.busyWithOffer || c.blocked || c.openOrders >= MAX_OPEN_PER_COURIER) continue;
    const mine = past.filter((p) => p.courierId === c.id);
    if (mine.some((p) => p.status === "declined" || p.status === "accepted")) continue;
    if (mine.some((p) => now - p.offeredAt.getTime() < REOFFER_AFTER_MS)) continue;
    const km = c.lat != null && c.lng != null ? distanceKm(origin, { lat: c.lat, lng: c.lng }) : null;
    const rank = km ?? Number.POSITIVE_INFINITY;
    if (!best || rank < best.rank) best = { id: c.id, km, rank };
  }
  return best ? { id: best.id, km: best.km } : null;
}

/** Ring the courier's Android app (no-op for couriers using the website only). Never throws. */
export async function notifyCourier(courierId: string, title: string, body: string, data: Record<string, string> = {}, options: PushOptions = {}) {
  try {
    const courier = await db.courier.findUnique({ where: { id: courierId }, select: { pushToken: true } });
    if (!courier?.pushToken) return;
    const result = await sendPush(courier.pushToken, title, body, data, options);
    if (result === "invalid_token") {
      await db.courier.updateMany({ where: { id: courierId, pushToken: courier.pushToken }, data: { pushToken: null, pushTokenAt: null } });
    }
  } catch (error) {
    console.error("[COURIER_PUSH]", error instanceof Error ? error.message : "unknown");
  }
}

let sweeping: Promise<void> | null = null;

/** Creates any missing shop part of the order (and rings the shop). Returns how many were created. */
export async function ensureShopParts(orderId: string): Promise<number> {
  try {
    const { dispatchSupplierFulfillments } = await import("@/lib/store-cycle/supplier-fulfillment");
    const created = await dispatchSupplierFulfillments(orderId);
    if (created.length > 0) {
      const { ringSuppliersForFulfillments } = await import("@/lib/store-cycle/supplier-ring");
      void ringSuppliersForFulfillments(created).catch(() => null);
    }
    return created.length;
  } catch (error) {
    console.error("[ENSURE_SHOP_PARTS]", error instanceof Error ? error.message : "unknown");
    return 0;
  }
}

/** Expire old offers and offer every waiting order to the nearest available courier. Never throws. */
export async function sweepDispatch(): Promise<void> {
  if (sweeping) return sweeping;
  sweeping = (async () => {
    try {
      // Meal-subscription deliveries due soon become orders first (throttled, never throws).
      await import("@/lib/restaurants/meal-subscriptions").then((m) => m.materializeDueDeliveries()).catch(() => 0);
      const now = new Date();
      await db.courierOffer.updateMany({ where: { status: "offered", expiresAt: { lt: now } }, data: { status: "expired" } });

      const orders = await db.order.findMany({
        where: {
          businessUnit: "store", isClubPickup: false, status: { in: DISPATCHABLE }, deliveryCompanyId: null, inventoryDeducted: true,
          AND: [
            { OR: [{ scheduledFor: null }, { scheduledFor: { lte: new Date(now.getTime() + SCHEDULED_DISPATCH_LEAD_MS) } }] },
            // A meal-subscription payment has nothing to deliver itself (each delivery is its own order).
            { OR: [{ orderType: null }, { orderType: { not: "meal_plan" } }] },
          ],
        },
        orderBy: { createdAt: "asc" },
        take: 20,
        select: {
          id: true, total: true, paymentMethod: true, scheduledFor: true,
          items: { select: { id: true, product: { select: { supplierId: true } } } },
          supplierFulfillments: { select: { mode: true, status: true, supplierId: true, lines: { select: { orderItemId: true } }, supplier: { select: { pickupLat: true, pickupLng: true } } } },
          courierOffers: { select: { courierId: true, status: true, offeredAt: true, expiresAt: true } },
        },
      });
      // The shops' part must exist before a courier is called (it is created right after confirmation,
      // in the background): if it's missing, create it now and leave the order for the next round.
      const justSentToShops = new Set<string>();
      for (const o of orders) {
        const shops = new Set(o.items.map((i) => i.product.supplierId).filter((v): v is string => Boolean(v)));
        for (const f of o.supplierFulfillments) shops.delete(f.supplierId);
        if (shops.size === 0) continue;
        // Skip it this round even when another request created the parts meanwhile: this snapshot
        // has no shop parts, so it can't tell whether the shop delivers itself.
        await ensureShopParts(o.id);
        justSentToShops.add(o.id);
      }
      // A shop that hasn't confirmed (or refused) holds the order back: no courier trip for nothing.
      const waiting = orders.filter(
        (o) =>
          !justSentToShops.has(o.id) &&
          !dispatchBlocker(o) &&
          !o.courierOffers.some((x) => x.status === "offered" && x.expiresAt > now) &&
          // A restaurant pre-order waits until shortly before its delivery time.
          !(o.scheduledFor && o.scheduledFor.getTime() - now.getTime() > SCHEDULED_DISPATCH_LEAD_MS),
      );
      if (waiting.length === 0) return;

      const couriers = await db.courier.findMany({
        where: {
          status: "active",
          declarationSignedAt: { not: null },
          isOnline: true,
          lastSeenAt: { gt: new Date(now.getTime() - ONLINE_FRESH_MS) },
        },
        select: { id: true, deliveryCompanyId: true, lastLat: true, lastLng: true, status: true, declarationSignedAt: true, cashLimit: true },
      });
      if (couriers.length === 0) return;
      const [positions, liveOffers] = await Promise.all([
        courierCashPositions(couriers.map((c) => c.deliveryCompanyId)),
        db.courierOffer.findMany({ where: { status: "offered", expiresAt: { gt: now } }, select: { courierId: true } }),
      ]);
      const busy = new Set(liveOffers.map((o) => o.courierId));
      for (const order of waiting) {
        const cash = order.paymentMethod === "cod" ? Number(order.total) : 0;
        const candidates: Candidate[] = couriers.map((c) => {
          const pos = positions.get(c.deliveryCompanyId);
          return {
            id: c.id,
            lat: c.lastLat,
            lng: c.lastLng,
            busyWithOffer: busy.has(c.id),
            openOrders: pos?.openOrders ?? 0,
            blocked: courierAssignBlocker(c, pos, cash) !== null,
          };
        });
        const best = pickNearestCourier(pickupOrigin(order), candidates, order.courierOffers, now.getTime());
        if (!best) continue;
        // Re-check right before offering (another sweep may have just offered it).
        const live = await db.courierOffer.count({ where: { orderId: order.id, status: "offered", expiresAt: { gt: new Date() } } });
        if (live > 0) continue;
        const offer = await db.courierOffer.create({
          data: { orderId: order.id, courierId: best.id, distanceKm: best.km, expiresAt: new Date(Date.now() + OFFER_SECONDS * 1000) },
        });
        busy.add(best.id);
        void notifyCourier(
          best.id,
          "🔔 طلب توصيل جديد",
          `${order.paymentMethod === "cod" ? `تحصيل ${order.total} ج` : "مدفوع"}${best.km != null ? ` · ${best.km} كم` : ""} — افتح التطبيق واقبله خلال دقيقة`,
          { type: "offer", offerId: offer.id },
        );
      }
    } catch (error) {
      console.error("[COURIER_DISPATCH_SWEEP]", error instanceof Error ? error.message : "unknown");
    } finally {
      sweeping = null;
      // Time-based follow-up (late shops, stalled couriers...), at most once a minute.
      void import("@/lib/store-cycle/store-ops-checks").then((m) => m.runStoreOpsChecks()).catch(() => null);
    }
  })();
  return sweeping;
}

type CourierRef = { id: string; name: string; deliveryCompanyId: string; status: string; declarationSignedAt: Date | null; cashLimit: unknown };

export class CourierActionError extends Error {}

/** The courier takes the order he was offered. */
export async function acceptOffer(offerId: string, courier: CourierRef) {
  const now = new Date();
  const offer = await db.courierOffer.findUnique({
    where: { id: offerId },
    select: {
      id: true, status: true, courierId: true, expiresAt: true,
      order: {
        select: {
          id: true, status: true, total: true, paymentMethod: true, deliveryCompanyId: true,
          items: { select: { id: true, product: { select: { supplierId: true } } } },
          supplierFulfillments: { select: { mode: true, status: true, supplierId: true, lines: { select: { orderItemId: true } } } },
        },
      },
    },
  });
  if (!offer || offer.courierId !== courier.id) throw new CourierActionError("الطلب ده مش ليك.");
  if (offer.status !== "offered" || offer.expiresAt < now) throw new CourierActionError("وقت الطلب ده خلص.");
  if (offer.order.status === "cancelled") throw new CourierActionError("الطلب ده اتلغى من الإدارة.");
  if (offer.order.deliveryCompanyId || !DISPATCHABLE.includes(offer.order.status)) throw new CourierActionError("الطلب ده اتاخد خلاص.");
  if ((await ensureShopParts(offer.order.id)) > 0) {
    await db.courierOffer.updateMany({ where: { id: offer.id, status: "offered" }, data: { status: "cancelled" } });
    throw new CourierActionError("الطلب اتوقف: مستني المحل يأكد إن المنتج موجود.");
  }
  const blocked = dispatchBlocker(offer.order);
  if (blocked) {
    await db.courierOffer.updateMany({ where: { id: offer.id, status: "offered" }, data: { status: "cancelled" } });
    throw new CourierActionError(`الطلب اتوقف: ${blocked}.`);
  }
  const positions = await courierCashPositions([courier.deliveryCompanyId]);
  const blocker = courierAssignBlocker(courier, positions.get(courier.deliveryCompanyId), offer.order.paymentMethod === "cod" ? Number(offer.order.total) : 0);
  if (blocker) throw new CourierActionError(blocker);
  const feePerDelivery = await courierFeeForOrder(offer.order.id);

  await db.$transaction(async (tx) => {
    const claimed = await tx.order.updateMany({
      where: { id: offer.order.id, deliveryCompanyId: null, status: { in: DISPATCHABLE } },
      data: { deliveryCompanyId: courier.deliveryCompanyId, courierAssignedAt: now, courierShippingCost: feePerDelivery },
    });
    if (claimed.count !== 1) throw new CourierActionError("الطلب ده اتاخد خلاص.");
    await tx.courierOffer.update({ where: { id: offer.id }, data: { status: "accepted", respondedAt: now } });
    await tx.courierOffer.updateMany({ where: { orderId: offer.order.id, status: "offered", id: { not: offer.id } }, data: { status: "cancelled" } });
    await tx.orderStatusHistory.create({
      data: { orderId: offer.order.id, fromStatus: offer.order.status, toStatus: offer.order.status, notes: `المندوب ${courier.name} قبل الطلب من التطبيق` },
    });
  });
  await resolveStaffAlerts({ orderId: offer.order.id, kinds: ["no_courier"] });
}

export async function declineOffer(offerId: string, courierId: string) {
  await db.courierOffer.updateMany({ where: { id: offerId, courierId, status: "offered" }, data: { status: "declined", respondedAt: new Date() } });
  void sweepDispatch();
}

function egyptE164(phone: string | null | undefined) {
  const digits = (phone ?? "").replace(/[^\d+]/g, "");
  if (/^01[0125]\d{8}$/.test(digits)) return `+2${digits}`;
  if (/^\+201[0125]\d{8}$/.test(digits)) return digits;
  if (/^201[0125]\d{8}$/.test(digits)) return `+${digits}`;
  return null;
}

async function syncShops(orderId: string, status: string) {
  const { syncFulfillmentsWithOrderStatus } = await import("@/lib/store-cycle/supplier-fulfillment");
  await syncFulfillmentsWithOrderStatus(orderId, status).catch((err) => console.error("[SUPPLIER_FULFILLMENT_SYNC]", err));
}

/** He has the order in hand: it is on its way, and the customer gets her delivery code by SMS. */
export async function markPickedUp(orderId: string, courier: CourierRef) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      id: true, status: true, deliveryCompanyId: true, courierPickedUpAt: true, inventoryDeducted: true, shippedAt: true, recipientPhone: true,
      user: { select: { phone: true } },
      supplierFulfillments: { select: { mode: true, status: true } },
    },
  });
  if (!order || order.deliveryCompanyId !== courier.deliveryCompanyId) throw new CourierActionError("الطلب ده مش ليك.");
  if (order.courierPickedUpAt) return { codeSent: true };
  if (order.status === "cancelled") throw new CourierActionError("الطلب ده اتلغى. ماتستلمش حاجة.");
  const blocked = pickupBlocker(order.supplierFulfillments);
  if (blocked) throw new CourierActionError(blocked);
  if (!["confirmed", "preparing", "ready_to_ship", "shipped_to_courier"].includes(order.status)) throw new CourierActionError("حالة الطلب ماتسمحش.");
  if (!order.inventoryDeducted) throw new CourierActionError("الطلب لسه ماتأكدش من الإدارة. كلّمهم.");
  const code = String(randomInt(0, 10000)).padStart(4, "0");
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: order.id },
      data: { status: "in_transit", courierPickedUpAt: now, shippedAt: order.shippedAt ?? now, deliveryCode: code, deliveryCodeTries: 0 },
    });
    await tx.orderStatusHistory.create({
      data: { orderId: order.id, fromStatus: order.status, toStatus: "in_transit", notes: `المندوب ${courier.name} استلم الطلب` },
    });
  });
  await syncShops(order.id, "in_transit");
  await resolveStaffAlerts({ orderId: order.id, kinds: ["courier_stalled", "no_courier"] });
  const phone = egyptE164(order.recipientPhone || order.user?.phone);
  const codeSent = phone ? await sendCodeBySms(phone, code).catch(() => false) : false;
  return { codeSent };
}

/** Handed to the customer: the code she gives him proves it; cash on delivery is now in his hands. */
export async function markDelivered(orderId: string, courier: CourierRef, givenCode: string) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: { id: true, status: true, deliveryCompanyId: true, deliveryCode: true, deliveryCodeTries: true, paymentMethod: true, codStatus: true, total: true, isClubPickup: true },
  });
  if (!order || order.deliveryCompanyId !== courier.deliveryCompanyId) throw new CourierActionError("الطلب ده مش ليك.");
  if (order.status === "delivered") return;
  if (order.status !== "in_transit") throw new CourierActionError("دوس «استلمت الطلب» الأول.");
  if (order.deliveryCodeTries >= 5) throw new CourierActionError("الكود اتكتب غلط كتير. كلّم الإدارة تكمّل التسليم.");
  const code = givenCode.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
  if (!order.deliveryCode || code !== order.deliveryCode) {
    await db.order.update({ where: { id: order.id }, data: { deliveryCodeTries: { increment: 1 } } });
    throw new CourierActionError(`الكود غلط. اسأل العميلة على الكود اللي وصلها في رسالة (باقي ${Math.max(0, 4 - order.deliveryCodeTries)} محاولات).`);
  }
  const now = new Date();
  const data: Record<string, unknown> = { status: "delivered", deliveredAt: now };
  if (order.paymentMethod === "cod" && (!order.codStatus || order.codStatus === "pending")) {
    data.codStatus = "collected";
    data.codCollectedAmount = order.total;
    data.codCollectedAt = now;
  }
  await db.$transaction(async (tx) => {
    const done = await tx.order.updateMany({ where: { id: order.id, status: "in_transit" }, data });
    if (done.count !== 1) throw new CourierActionError("حالة الطلب اتغيرت. حدّث الصفحة.");
    await tx.orderStatusHistory.create({
      data: { orderId: order.id, fromStatus: "in_transit", toStatus: "delivered", notes: `المندوب ${courier.name} سلّم الطلب بكود العميلة` },
    });
  });
  await syncShops(order.id, "delivered");
  await resolveStaffAlerts({ orderId: order.id });
}

export const PROBLEM_KINDS = {
  shop_missing: "الطلب مش موجود عند المحل",
  shop_closed: "المحل مقفول",
  customer_no_answer: "العميلة مابتردش",
  customer_refused: "العميلة رفضت الاستلام",
  wrong_address: "العنوان غلط أو ناقص",
  other: "مشكلة تانية",
} as const;
export type ProblemKind = keyof typeof PROBLEM_KINDS;

/**
 * Something went wrong (at the shop or at the door): it goes in the order history and the office is
 * alerted right away. "Not at the shop" also stops the order and tells the shop team.
 */
export async function reportProblem(orderId: string, courier: CourierRef, reason: string, kind: string = "other") {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: { id: true, status: true, deliveryCompanyId: true, courierPickedUpAt: true, supplierFulfillments: { select: { id: true, status: true, mode: true, supplier: { select: { name: true } } } } },
  });
  if (!order || order.deliveryCompanyId !== courier.deliveryCompanyId) throw new CourierActionError("الطلب ده مش ليك.");
  const k: ProblemKind = kind in PROBLEM_KINDS ? (kind as ProblemKind) : "other";
  const text = reason.trim().slice(0, 500);
  if (k === "other" && !text) throw new CourierActionError("اكتب المشكلة.");
  const label = PROBLEM_KINDS[k];
  const full = text ? `${label}: ${text}` : label;
  await db.orderStatusHistory.create({
    data: { orderId: order.id, fromStatus: order.status, toStatus: order.status, notes: `⚠️ مشكلة من المندوب ${courier.name}: ${full}` },
  });
  const ref = orderRef(order.id);
  if ((k === "shop_missing" || k === "shop_closed") && !order.courierPickedUpAt) {
    // The shop's part goes back to "refused" so nothing moves until the office decides.
    const shopIds = order.supplierFulfillments.filter((f) => f.mode === "courier_pickup" && ["new", "accepted", "ready"].includes(f.status)).map((f) => f.id);
    if (shopIds.length) {
      await db.supplierFulfillment.updateMany({
        where: { id: { in: shopIds } },
        data: { status: "rejected", rejectReason: `المندوب: ${full}` },
      });
    }
    const shop = order.supplierFulfillments.find((f) => f.mode === "courier_pickup")?.supplier.name ?? "المحل";
    await raiseStaffAlert({
      kind: "shop_missing",
      features: ["orders", "store-ops"],
      severity: "urgent",
      title: `🚫 ${ref}: ${label} (${shop})`,
      body: `المندوب ${courier.name} راح ${shop} و${text ? `قال: ${text}` : "ملقاش الطلب"}. الطلب اتوقف لحد ما تقرر: تأكّد مع المحل، أو حوّله، أو الغيه وبلّغ العميلة.`,
      orderId: order.id,
    });
    return;
  }
  await raiseStaffAlert({
    kind: "courier_problem",
    features: ["orders"],
    severity: "urgent",
    title: `⚠️ ${ref}: ${label}`,
    body: `المندوب ${courier.name}: ${full}`,
    orderId: order.id,
  });
}

/** After a cancellation, the courier brought the goods back (to the shop or the gym). */
export async function markGoodsBack(orderId: string, courier: CourierRef) {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, status: true, deliveryCompanyId: true, courierPickedUpAt: true, goodsBackAt: true } });
  if (!order || order.deliveryCompanyId !== courier.deliveryCompanyId) throw new CourierActionError("الطلب ده مش ليك.");
  if (order.status !== "cancelled" || !order.courierPickedUpAt) throw new CourierActionError("الطلب ده مش محتاج يرجع.");
  if (order.goodsBackAt) return;
  await db.order.update({ where: { id: order.id }, data: { goodsBackAt: new Date() } });
  await db.orderStatusHistory.create({
    data: { orderId: order.id, fromStatus: "cancelled", toStatus: "cancelled", notes: `المندوب ${courier.name} قال إنه رجّع بضاعة الطلب الملغي` },
  });
  await resolveStaffAlerts({ orderId: order.id, kinds: ["cancel_with_courier"] });
  await raiseStaffAlert({
    kind: "goods_back",
    features: ["orders", "store-ops"],
    severity: "info",
    title: `📦 ${orderRef(order.id)}: المندوب رجّع البضاعة`,
    body: "اتأكّد إن البضاعة وصلت المحل أو الجيم سليمة، وبعدين اقفل التنبيه.",
    orderId: order.id,
    dedupeKey: `goods_back:${order.id}`,
  });
}
