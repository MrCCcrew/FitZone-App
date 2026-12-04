import { randomInt } from "node:crypto";
import { db } from "@/lib/db";
import { sendCodeBySms } from "@/lib/phone-otp";
import { sendPush, type PushOptions } from "@/lib/fcm";
import { courierAssignBlocker, courierCashPositions, getCourierSettings, mapsDirectionsLink } from "@/lib/store-cycle/couriers";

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
  items: Array<{ product: { supplierId: string | null } }>;
  supplierFulfillments: Array<{
    mode: string;
    supplierId: string;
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
  const viaClub =
    order.supplierFulfillments.some((f) => f.mode === "via_club") ||
    order.items.some((i) => !i.product.supplierId || !order.supplierFulfillments.some((f) => f.supplierId === i.product.supplierId)) ||
    shops.length === 0;
  return viaClub ? [...shops, { name: CLUB_PICKUP.name, phone: null, address: CLUB_PICKUP.address, link: CLUB_PICKUP.link }] : shops;
}
export const OFFER_SECONDS = 60;
/** A courier counts as available only if his app checked in recently. */
export const ONLINE_FRESH_MS = 3 * 60 * 1000;
/** Orders a courier may carry at the same time. */
export const MAX_OPEN_PER_COURIER = 3;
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

/** Expire old offers and offer every waiting order to the nearest available courier. Never throws. */
export async function sweepDispatch(): Promise<void> {
  if (sweeping) return sweeping;
  sweeping = (async () => {
    try {
      const now = new Date();
      await db.courierOffer.updateMany({ where: { status: "offered", expiresAt: { lt: now } }, data: { status: "expired" } });

      const orders = await db.order.findMany({
        where: { businessUnit: "store", isClubPickup: false, status: { in: DISPATCHABLE }, deliveryCompanyId: null, inventoryDeducted: true },
        orderBy: { createdAt: "asc" },
        take: 20,
        select: {
          id: true, total: true, paymentMethod: true,
          supplierFulfillments: { select: { mode: true, supplier: { select: { pickupLat: true, pickupLng: true } } } },
          courierOffers: { select: { courierId: true, status: true, offeredAt: true, expiresAt: true } },
        },
      });
      const waiting = orders.filter((o) => !o.courierOffers.some((x) => x.status === "offered" && x.expiresAt > now));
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
    select: { id: true, status: true, courierId: true, expiresAt: true, order: { select: { id: true, status: true, total: true, paymentMethod: true, deliveryCompanyId: true } } },
  });
  if (!offer || offer.courierId !== courier.id) throw new CourierActionError("الطلب ده مش ليك.");
  if (offer.status !== "offered" || offer.expiresAt < now) throw new CourierActionError("وقت الطلب ده خلص.");
  if (offer.order.deliveryCompanyId || !DISPATCHABLE.includes(offer.order.status)) throw new CourierActionError("الطلب ده اتاخد خلاص.");
  const positions = await courierCashPositions([courier.deliveryCompanyId]);
  const blocker = courierAssignBlocker(courier, positions.get(courier.deliveryCompanyId), offer.order.paymentMethod === "cod" ? Number(offer.order.total) : 0);
  if (blocker) throw new CourierActionError(blocker);
  const { feePerDelivery } = await getCourierSettings();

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
    select: { id: true, status: true, deliveryCompanyId: true, courierPickedUpAt: true, inventoryDeducted: true, shippedAt: true, recipientPhone: true, user: { select: { phone: true } } },
  });
  if (!order || order.deliveryCompanyId !== courier.deliveryCompanyId) throw new CourierActionError("الطلب ده مش ليك.");
  if (order.courierPickedUpAt) return { codeSent: true };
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
}

/** Something went wrong at the door (no answer, refused...): the admin sees it in the order history. */
export async function reportProblem(orderId: string, courier: CourierRef, reason: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, status: true, deliveryCompanyId: true } });
  if (!order || order.deliveryCompanyId !== courier.deliveryCompanyId) throw new CourierActionError("الطلب ده مش ليك.");
  const text = reason.trim().slice(0, 500);
  if (!text) throw new CourierActionError("اكتب المشكلة.");
  await db.orderStatusHistory.create({
    data: { orderId: order.id, fromStatus: order.status, toStatus: order.status, notes: `⚠️ مشكلة من المندوب ${courier.name}: ${text}` },
  });
}
