import { NextResponse } from "next/server";
import { dispatchBlocker } from "@/lib/store-cycle/dispatch-rules";
import { resolveStaffAlerts } from "@/lib/store-cycle/staff-alerts";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { logAudit } from "@/lib/audit-context";
import { ensureShopParts, notifyCourier, orderPickups, sweepDispatch, type Pickup } from "@/lib/store-cycle/courier-dispatch";
import {
  courierAssignBlocker,
  courierCashPositions,
  courierFeeForOrder,
  getCourierSettings,
  mapsDirectionsLink,
} from "@/lib/store-cycle/couriers";

/**
 * Hand orders to our own couriers (phase 1: a staff member picks the courier) and build the WhatsApp
 * message with the pickup and drop-off map links. Status changes (picked up / delivered) keep using
 * the normal order screen so stock, cash-on-delivery and history stay in one place.
 */

export const dynamic = "force-dynamic";

const OPEN_STATUSES = ["confirmed", "preparing", "ready_to_ship", "shipped_to_courier", "in_transit"];
const shortId = (id: string) => id.slice(-8).toUpperCase();

async function loadOrders(where: Record<string, unknown>) {
  return db.order.findMany({
    where: { businessUnit: "store", isClubPickup: false, ...where },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: {
      id: true, status: true, total: true, shippingFee: true, paymentMethod: true, codStatus: true,
      recipientName: true, recipientPhone: true, address: true, customerLat: true, customerLng: true,
      deliveryCompanyId: true, courierAssignedAt: true, courierPickedUpAt: true, courierShippingCost: true,
      staffConfirmedAt: true, createdAt: true, deliveryCode: true,
      user: { select: { name: true, phone: true } },
      items: { select: { id: true, quantity: true, product: { select: { name: true, supplierId: true } } } },
      supplierFulfillments: {
        select: {
          status: true, mode: true, supplierId: true, lines: { select: { orderItemId: true } },
          supplier: { select: { name: true, phone: true, pickupAddress: true, address: true, pickupLat: true, pickupLng: true } },
        },
      },
      courierOffers: { where: { status: "offered" }, select: { courierId: true, expiresAt: true } },
    },
  });
}
type OrderRow = Awaited<ReturnType<typeof loadOrders>>[number];
const pickupsOf = (order: OrderRow) => orderPickups(order);

function whatsappText(order: OrderRow, pickups: Pickup[], fee: number) {
  const name = order.recipientName || order.user?.name || "العميلة";
  const phone = order.recipientPhone || order.user?.phone || "";
  const dropLink = mapsDirectionsLink(order.customerLat, order.customerLng, order.address);
  const cash = order.paymentMethod === "cod" ? `💵 المطلوب تحصيله من العميلة: ${order.total} ج` : "✅ الطلب مدفوع، ماتحصّلش حاجة";
  return [
    `طلب توصيل FitZone #${shortId(order.id)}`,
    "",
    ...pickups.flatMap((p, i) => [
      `📦 استلام ${pickups.length > 1 ? `(${i + 1}) ` : ""}من: ${p.name}${p.phone ? ` – ${p.phone}` : ""}`,
      ...(p.address ? [`🏠 ${p.address}`] : []),
      ...(p.link ? [`📍 ${p.link}`] : []),
    ]),
    "",
    `👤 التسليم لـ: ${name}${phone ? ` – ${phone}` : ""}`,
    ...(order.address ? [`🏠 ${order.address}`] : []),
    ...(dropLink ? [`📍 ${dropLink}`] : []),
    "",
    cash,
    `🛵 أجرتك: ${fee} ج`,
  ].join("\n");
}

function waLink(phone: string, text: string) {
  const intl = phone.startsWith("0") ? `2${phone}` : phone.replace(/^\+/, "");
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export async function GET() {
  const guard = await requireAdminFeature("orders");
  if ("error" in guard) return guard.error;
  await sweepDispatch();
  const [orders, couriers, settings] = await Promise.all([
    loadOrders({ status: { in: OPEN_STATUSES } }),
    db.courier.findMany({ where: { status: { in: ["active", "suspended"] } }, orderBy: { name: "asc" } }),
    getCourierSettings(),
  ]);
  const positions = await courierCashPositions(couriers.map((c) => c.deliveryCompanyId));
  const byCompany = new Map(couriers.map((c) => [c.deliveryCompanyId, c]));
  return NextResponse.json(
    {
      settings,
      couriers: couriers.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        status: c.status,
        signed: Boolean(c.declarationSignedAt),
        cashLimit: Number(c.cashLimit),
        ...(positions.get(c.deliveryCompanyId) ?? { cashInHand: 0, carrying: 0, openOrders: 0 }),
      })),
      orders: orders.map((o) => {
        const courier = o.deliveryCompanyId ? byCompany.get(o.deliveryCompanyId) : undefined;
        const pickups = pickupsOf(o);
        return {
          id: o.id,
          ref: shortId(o.id),
          status: o.status,
          total: o.total,
          paymentMethod: o.paymentMethod,
          recipientName: o.recipientName || o.user?.name || null,
          recipientPhone: o.recipientPhone || o.user?.phone || null,
          address: o.address,
          dropLink: mapsDirectionsLink(o.customerLat, o.customerLng, o.address),
          hasPin: o.customerLat !== null && o.customerLng !== null,
          items: o.items.reduce((sum, i) => sum + i.quantity, 0),
          pickups,
          shopsReady: o.supplierFulfillments.length === 0 || o.supplierFulfillments.every((f) => ["ready", "handed_over", "shipped", "delivered"].includes(f.status)),
          // Why it can't go to a courier yet (shop refused / not confirmed...), or null.
          blocker: dispatchBlocker(o),
          courierId: courier?.id ?? null,
          courierName: courier?.name ?? null,
          courierFee: o.courierShippingCost === null ? null : Number(o.courierShippingCost),
          assignedAt: o.courierAssignedAt?.toISOString() ?? null,
          pickedUpAt: o.courierPickedUpAt?.toISOString() ?? null,
          deliveryCode: o.status === "in_transit" ? o.deliveryCode : null,
          createdAt: o.createdAt.toISOString(),
          offeredTo: (() => {
            const live = o.courierOffers.find((x) => x.expiresAt > new Date());
            const c = live ? couriers.find((k) => k.id === live.courierId) : undefined;
            return c ? c.name : null;
          })(),
          whatsapp: courier ? waLink(courier.phone, whatsappText(o, pickups, Number(o.courierShippingCost ?? settings.feePerDelivery))) : null,
        };
      }),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const guard = await requireAdminFeature("orders");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { orderId?: string; courierId?: string | null } | null;
  if (!body?.orderId) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });

  const [order] = await loadOrders({ id: body.orderId });
  if (!order) return NextResponse.json({ error: "الطلب مش موجود أو استلامه من الجيم." }, { status: 404 });
  if (!OPEN_STATUSES.includes(order.status)) {
    return NextResponse.json({ error: order.status === "pending" ? "الطلب لسه محتاج تأكيد مع العميلة." : "الطلب ده مقفول." }, { status: 400 });
  }
  if (order.courierPickedUpAt) return NextResponse.json({ error: "المندوب استلم الطلب خلاص، ماينفعش يتغير." }, { status: 400 });

  // A staff decision replaces any offer waiting in the courier app.
  await db.courierOffer.updateMany({ where: { orderId: order.id, status: "offered" }, data: { status: "cancelled" } });

  // Unassign
  if (!body.courierId) {
    await db.order.update({
      where: { id: order.id },
      data: { deliveryCompanyId: null, courierAssignedAt: null, courierShippingCost: null },
    });
    await db.orderStatusHistory.create({
      data: { orderId: order.id, fromStatus: order.status, toStatus: order.status, notes: "اتشال من المندوب", performedByUserId: guard.session.user.id },
    });
    void logAudit({ action: "unassign_courier", targetType: "Order", targetId: order.id }).catch(() => null);
    return NextResponse.json({ ok: true });
  }

  // A shop that refused or hasn't confirmed holds the order: first sort it out in «طلبات المحلات».
  if ((await ensureShopParts(order.id)) > 0) {
    return NextResponse.json({ error: "اتبعت للمحل دلوقتي — استنى المحل يأكد إن المنتج موجود." }, { status: 409 });
  }
  const blocked = dispatchBlocker(order);
  if (blocked) return NextResponse.json({ error: `مينفعش يتبعت لمندوب دلوقتي: ${blocked}.` }, { status: 409 });

  const courier = await db.courier.findUnique({ where: { id: body.courierId } });
  if (!courier) return NextResponse.json({ error: "المندوب مش موجود." }, { status: 404 });
  const positions = await courierCashPositions([courier.deliveryCompanyId]);
  const alreadyHis = order.deliveryCompanyId === courier.deliveryCompanyId;
  const position = positions.get(courier.deliveryCompanyId);
  // His own open orders already count in "carrying"; don't count this one twice when re-sending.
  const orderCash = order.paymentMethod === "cod" && !alreadyHis ? Number(order.total) : 0;
  const blocker = courierAssignBlocker(courier, position, orderCash);
  if (blocker) return NextResponse.json({ error: blocker }, { status: 400 });

  const settings = await getCourierSettings();
  const fee = alreadyHis && order.courierShippingCost !== null ? Number(order.courierShippingCost) : await courierFeeForOrder(order.id, settings);
  if (!alreadyHis) {
    await db.order.update({
      where: { id: order.id },
      data: { deliveryCompanyId: courier.deliveryCompanyId, courierAssignedAt: new Date(), courierShippingCost: fee, courierStallAlertedAt: null },
    });
    await resolveStaffAlerts({ orderId: order.id, kinds: ["no_courier", "courier_stalled"] }, guard.session.user.id);
    await db.orderStatusHistory.create({
      data: { orderId: order.id, fromStatus: order.status, toStatus: order.status, notes: `اتسلم للمندوب: ${courier.name}`, performedByUserId: guard.session.user.id },
    });
    void logAudit({ action: "assign_courier", targetType: "Order", targetId: order.id, details: { courierId: courier.id } }).catch(() => null);
    void notifyCourier(courier.id, "📦 طلب اتعيّن لك", "الإدارة عيّنت لك طلب توصيل — افتح التطبيق", { type: "assigned", orderId: order.id });
  }
  const text = whatsappText(order, pickupsOf(order), fee);
  return NextResponse.json({ ok: true, whatsapp: waLink(courier.phone, text), text });
}
