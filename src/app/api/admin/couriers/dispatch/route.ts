import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { logAudit } from "@/lib/audit-context";
import {
  courierAssignBlocker,
  courierCashPositions,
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
const CLUB = { name: "FIT ZONE (الجيم)", address: "مقبل أمام بنك القاهرة بجوار شاهر للسياحة فوق كازيون", link: "https://maps.app.goo.gl/cX9N9JSidgqdLe1h9" };
const shortId = (id: string) => id.slice(-8).toUpperCase();

type Pickup = { name: string; phone: string | null; address: string | null; link: string | null };

async function loadOrders(where: Record<string, unknown>) {
  return db.order.findMany({
    where: { businessUnit: "store", isClubPickup: false, ...where },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: {
      id: true, status: true, total: true, shippingFee: true, paymentMethod: true, codStatus: true,
      recipientName: true, recipientPhone: true, address: true, customerLat: true, customerLng: true,
      deliveryCompanyId: true, courierAssignedAt: true, courierPickedUpAt: true, courierShippingCost: true,
      staffConfirmedAt: true, createdAt: true,
      user: { select: { name: true, phone: true } },
      items: { select: { quantity: true, product: { select: { name: true, supplierId: true } } } },
      supplierFulfillments: {
        select: {
          status: true, mode: true, supplierId: true,
          supplier: { select: { name: true, phone: true, pickupAddress: true, address: true, pickupLat: true, pickupLng: true } },
        },
      },
    },
  });
}
type OrderRow = Awaited<ReturnType<typeof loadOrders>>[number];

function pickupsOf(order: OrderRow): Pickup[] {
  const shops: Pickup[] = order.supplierFulfillments
    .filter((f) => f.mode === "courier_pickup")
    .map((f) => ({
      name: f.supplier.name,
      phone: f.supplier.phone,
      address: f.supplier.pickupAddress || f.supplier.address,
      link: mapsDirectionsLink(f.supplier.pickupLat, f.supplier.pickupLng, f.supplier.pickupAddress || f.supplier.address),
    }));
  // Products a shop brings to the gym, and our own stock, are collected from the gym.
  const viaClub = order.supplierFulfillments.some((f) => f.mode === "via_club") || order.items.some((i) => !i.product.supplierId || !order.supplierFulfillments.some((f) => f.supplierId === i.product.supplierId)) || shops.length === 0;
  return viaClub ? [...shops, { name: CLUB.name, phone: null, address: CLUB.address, link: CLUB.link }] : shops;
}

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
          courierId: courier?.id ?? null,
          courierName: courier?.name ?? null,
          courierFee: o.courierShippingCost === null ? null : Number(o.courierShippingCost),
          assignedAt: o.courierAssignedAt?.toISOString() ?? null,
          pickedUpAt: o.courierPickedUpAt?.toISOString() ?? null,
          createdAt: o.createdAt.toISOString(),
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
  const fee = alreadyHis && order.courierShippingCost !== null ? Number(order.courierShippingCost) : settings.feePerDelivery;
  if (!alreadyHis) {
    await db.order.update({
      where: { id: order.id },
      data: { deliveryCompanyId: courier.deliveryCompanyId, courierAssignedAt: new Date(), courierShippingCost: fee },
    });
    await db.orderStatusHistory.create({
      data: { orderId: order.id, fromStatus: order.status, toStatus: order.status, notes: `اتسلم للمندوب: ${courier.name}`, performedByUserId: guard.session.user.id },
    });
    void logAudit({ action: "assign_courier", targetType: "Order", targetId: order.id, details: { courierId: courier.id } }).catch(() => null);
  }
  const text = whatsappText(order, pickupsOf(order), fee);
  return NextResponse.json({ ok: true, whatsapp: waLink(courier.phone, text), text });
}
