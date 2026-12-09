import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { COURIER_COOKIE, courierCookieOptions, createCourierToken, getCourierFromSession } from "@/lib/courier-session";
import { orderPickups, sweepDispatch } from "@/lib/store-cycle/courier-dispatch";
import { pickupBlocker } from "@/lib/store-cycle/dispatch-rules";
import { getCourierSettings, mapsDirectionsLink } from "@/lib/store-cycle/couriers";
import { currentCallFor } from "@/lib/courier-calls";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const OPEN = ["confirmed", "preparing", "ready_to_ship", "shipped_to_courier", "in_transit"];
const shortId = (id: string) => id.slice(-8).toUpperCase();
const round2 = (n: number) => Math.round(n * 100) / 100;

const ORDER_SELECT = {
  id: true, status: true, total: true, paymentMethod: true, codStatus: true,
  recipientName: true, recipientPhone: true, address: true, customerLat: true, customerLng: true,
  courierPickedUpAt: true, courierShippingCost: true, deliveredAt: true, createdAt: true, deliveryCodeTries: true, goodsBackAt: true,
  user: { select: { name: true, phone: true } },
  items: { select: { id: true, quantity: true, product: { select: { name: true, supplierId: true } } } },
  supplierFulfillments: {
    select: {
      status: true, mode: true, supplierId: true, lines: { select: { orderItemId: true } },
      supplier: { select: { name: true, phone: true, pickupAddress: true, address: true, pickupLat: true, pickupLng: true } },
    },
  },
} as const;

/**
 * The courier app checks in here every few seconds: it reports his availability and location,
 * runs the dispatch sweep, and gets back his offer, his orders and his wallet.
 */
async function handle(req: Request, update: { online?: unknown; lat?: unknown; lng?: unknown } | null) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401, headers: NO_STORE });

  const data: Record<string, unknown> = { lastSeenAt: new Date() };
  if (typeof update?.online === "boolean") data.isOnline = update.online;
  const lat = Number(update?.lat);
  const lng = Number(update?.lng);
  // Any real spot is kept (a courier testing from abroad still works); distance decides who is nearest.
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)) {
    data.lastLat = Math.round(lat * 1e6) / 1e6;
    data.lastLng = Math.round(lng * 1e6) / 1e6;
  }
  const me = await db.courier.update({ where: { id: courier.id }, data });
  if (data.isOnline === false) {
    // Going off duty hands any waiting offer to the next courier.
    await db.courierOffer.updateMany({ where: { courierId: me.id, status: "offered" }, data: { status: "declined", respondedAt: new Date() } });
  }
  if (me.isOnline) await sweepDispatch();

  const now = new Date();
  // Start of today in Cairo.
  const cairoNow = new Date(now.toLocaleString("en-US", { timeZone: "Africa/Cairo" }));
  const todayFrom = new Date(now.getTime() - ((cairoNow.getHours() * 60 + cairoNow.getMinutes()) * 60 + cairoNow.getSeconds()) * 1000);

  const [offer, mine, collected, today, settings, call, goodsToReturn, returnPickups, returnFeesToday] = await Promise.all([
    db.courierOffer.findFirst({
      where: { courierId: me.id, status: "offered", expiresAt: { gt: now } },
      orderBy: { offeredAt: "asc" },
      select: { id: true, distanceKm: true, expiresAt: true, order: { select: ORDER_SELECT } },
    }),
    db.order.findMany({ where: { deliveryCompanyId: me.deliveryCompanyId, status: { in: OPEN } }, orderBy: { courierAssignedAt: "asc" }, select: ORDER_SELECT }),
    db.order.findMany({
      where: { deliveryCompanyId: me.deliveryCompanyId, paymentMethod: "cod", codStatus: "collected" },
      select: { codCollectedAmount: true, courierShippingCost: true },
    }),
    db.order.findMany({
      where: { deliveryCompanyId: me.deliveryCompanyId, status: "delivered", deliveredAt: { gte: todayFrom } },
      select: { courierShippingCost: true },
    }),
    getCourierSettings(),
    currentCallFor(me.id).catch(() => null),
    // Cancelled after he collected them: the goods must go back.
    db.order.findMany({
      where: { deliveryCompanyId: me.deliveryCompanyId, status: "cancelled", courierPickedUpAt: { not: null }, goodsBackAt: null, cancelledAt: { gte: new Date(now.getTime() - 14 * 86400000) } },
      orderBy: { cancelledAt: "asc" },
      select: ORDER_SELECT,
    }),
    // Returns he has to collect from the customer.
    db.returnRequest.findMany({
      where: { pickupCompanyId: me.deliveryCompanyId, status: "approved" },
      orderBy: { pickupAssignedAt: "asc" },
      select: {
        id: true, number: true, pickedFromCustomerAt: true, pickupFee: true,
        items: { select: { quantity: true, orderItem: { select: { size: true, product: { select: { name: true } } } } } },
        order: { select: { recipientName: true, recipientPhone: true, address: true, customerLat: true, customerLng: true, user: { select: { name: true, phone: true } } } },
      },
    }),
    db.returnRequest.findMany({
      where: { pickupCompanyId: me.deliveryCompanyId, pickedFromCustomerAt: { gte: todayFrom } },
      select: { pickupFee: true },
    }),
  ]);

  const cashInHand = round2(collected.reduce((s, o) => s + Number(o.codCollectedAmount ?? 0), 0));
  const feesOnCash = round2(collected.reduce((s, o) => s + Number(o.courierShippingCost ?? 0), 0));

  const view = (o: NonNullable<typeof offer>["order"], full: boolean) => {
    const cash = o.paymentMethod === "cod" ? o.total : 0;
    return {
      id: o.id,
      ref: shortId(o.id),
      status: o.status,
      pickedUp: Boolean(o.courierPickedUpAt),
      cashToCollect: cash,
      fee: o.courierShippingCost === null ? null : Number(o.courierShippingCost),
      pieces: o.items.reduce((s, i) => s + i.quantity, 0),
      items: o.items.map((i) => `${i.product.name} × ${i.quantity}`),
      pickups: orderPickups(o),
      shopsReady: o.supplierFulfillments.every((f) => f.mode !== "courier_pickup" || ["ready", "handed_over", "delivered"].includes(f.status)),
      // Stopped by the office/shop: don't go, wait for a call.
      blocked: o.status === "cancelled" ? null : o.courierPickedUpAt ? null : pickupBlocker(o.supplierFulfillments),
      // Cancelled while he had the goods: bring them back here.
      mustReturn: o.status === "cancelled" && Boolean(o.courierPickedUpAt) && !o.goodsBackAt,
      // The customer's details are shown only once the order is his.
      customer: full
        ? {
            name: o.recipientName || o.user?.name || "العميلة",
            phone: o.recipientPhone || o.user?.phone || null,
            address: o.address,
            link: mapsDirectionsLink(o.customerLat, o.customerLng, o.address),
            pinned: o.customerLat !== null && o.customerLng !== null,
            // She has an account: he can call her from the app (she answers on the website).
            appCall: Boolean(o.user) && o.status !== "cancelled",
          }
        : null,
      codeTriesLeft: Math.max(0, 5 - o.deliveryCodeTries),
    };
  };

  const response = NextResponse.json(
    {
      courier: {
        name: me.name,
        online: me.isOnline,
        cashLimit: Number(me.cashLimit),
        hasLocation: me.lastLat !== null,
        phone: me.phone,
        photoUrl: me.photoUrl,
        vehicle: me.vehicle,
        since: (me.declarationSignedAt ?? me.createdAt).toISOString(),
        // Last 4 digits only: enough for him to recognise it.
        nationalIdEnd: me.nationalIdNumber ? me.nationalIdNumber.slice(-4) : null,
      },
      office: { phone: settings.adminPhone || null, feePerDelivery: settings.feePerDelivery },
      call: call ? { id: call.id, status: call.status, direction: call.direction, from: call.adminName } : null,
      offer: offer
        ? { id: offer.id, distanceKm: offer.distanceKm, secondsLeft: Math.max(0, Math.round((offer.expiresAt.getTime() - now.getTime()) / 1000)), order: view(offer.order, false) }
        : null,
      orders: [...goodsToReturn.map((o) => view(o, true)), ...mine.map((o) => view(o, true))],
      returnPickups: returnPickups.map((r) => ({
        id: r.id,
        number: r.number,
        pickedUp: Boolean(r.pickedFromCustomerAt),
        fee: Number(r.pickupFee ?? 0),
        items: r.items.map((i) => `${i.orderItem.product.name}${i.orderItem.size ? ` (${i.orderItem.size})` : ""} × ${i.quantity}`),
        customer: {
          name: r.order.recipientName || r.order.user?.name || "العميلة",
          phone: r.order.recipientPhone || r.order.user?.phone || null,
          address: r.order.address,
          link: mapsDirectionsLink(r.order.customerLat, r.order.customerLng, r.order.address),
        },
        deliverTo: { name: "FIT ZONE (الجيم)", link: orderPickups({ items: [], supplierFulfillments: [] })[0]?.link ?? null },
      })),
      wallet: {
        cashInHand,
        feesOnCash,
        toHandOver: round2(cashInHand - feesOnCash),
        deliveredToday: today.length,
        earnedToday: round2(today.reduce((s, o) => s + Number(o.courierShippingCost ?? 0), 0) + returnFeesToday.reduce((s, r) => s + Number(r.pickupFee ?? 0), 0)),
      },
    },
    { headers: NO_STORE },
  );
  // Rolling sign-in: every check-in extends it, so an active courier never has to enter a code again
  // on the same phone (the admin can still sign him out, and suspending him ends it).
  response.cookies.set({ name: COURIER_COOKIE, value: createCourierToken(me.id, me.sessionVersion), ...courierCookieOptions });
  return response;
}

export async function GET(req: Request) {
  return handle(req, null);
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { online?: unknown; lat?: unknown; lng?: unknown } | null;
  return handle(req, body);
}
