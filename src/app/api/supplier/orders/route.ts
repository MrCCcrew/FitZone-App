import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSupplierPortal } from "@/lib/store-cycle/supplier-session";
import { SHOP_FULFILLMENT_INCLUDE, canShopMove, shopView } from "@/lib/store-cycle/supplier-fulfillment";

export const dynamic = "force-dynamic";

const GROUPS: Record<string, string[]> = {
  open: ["new", "accepted", "ready"],
  done: ["handed_over", "delivered"],
  closed: ["rejected", "cancelled", "returned"],
};

/** The shop's own orders only. */
export async function GET(req: Request) {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const group = new URL(req.url).searchParams.get("group") ?? "open";
  const statuses = GROUPS[group];
  // Subscription deliveries due soon become orders before the restaurant looks (throttled).
  if (guard.ctx.supplier.kind === "restaurant") {
    const { materializeDueDeliveries } = await import("@/lib/restaurants/meal-subscriptions");
    await materializeDueDeliveries().catch(() => 0);
  }

  const rows = await db.supplierFulfillment.findMany({
    where: { supplierId: guard.ctx.supplier.id, ...(statuses ? { status: { in: statuses } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: SHOP_FULFILLMENT_INCLUDE,
  });
  return NextResponse.json({ orders: rows.map(shopView) });
}

const ACTION_TO_STATUS: Record<string, string> = {
  accept: "accepted",
  reject: "rejected",
  ready: "ready",
  handed_over: "handed_over",
};

/** The shop confirms availability, rejects, marks ready, or hands the parcel to the courier. */
export async function PATCH(req: Request) {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { id?: string; action?: string; reason?: string; note?: string } | null;
  // A restaurant that delivers with its own rider tells us the customer got the order.
  if (body?.id && body.action === "delivered") return restaurantDelivered(guard.ctx.supplier, body.id);
  const target = body?.action ? ACTION_TO_STATUS[body.action] : undefined;
  if (!body?.id || !target) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });

  const row = await db.supplierFulfillment.findFirst({
    where: { id: body.id, supplierId: guard.ctx.supplier.id },
    select: { id: true, status: true, mode: true, orderId: true },
  });
  if (!row) return NextResponse.json({ error: "الطلب مش موجود" }, { status: 404 });
  if (!canShopMove(row.status, target)) {
    return NextResponse.json({ error: "مش ممكن تغيّر حالة الطلب ده دلوقتي" }, { status: 409 });
  }
  if (target === "handed_over" && row.mode !== "ship_direct" && row.mode !== "courier_pickup") {
    return NextResponse.json({ error: "الطلب ده بيتسلّم للنادي، والنادي هو اللي بيسلّمه لشركة الشحن" }, { status: 409 });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (target === "rejected" && !reason) return NextResponse.json({ error: "اكتب سبب الرفض" }, { status: 400 });

  const now = new Date();
  const data: Record<string, unknown> = { status: target, acknowledgedAt: now };
  if (target === "accepted") data.acceptedAt = now;
  if (target === "ready") data.readyAt = now;
  if (target === "handed_over") data.handedOverAt = now;
  if (target === "rejected") data.rejectReason = reason;
  if (typeof body.note === "string") data.supplierNote = body.note.trim().slice(0, 1000) || null;

  // Only move it if nobody else moved it first.
  const updated = await db.supplierFulfillment.updateMany({ where: { id: row.id, status: row.status }, data });
  if (updated.count !== 1) return NextResponse.json({ error: "الطلب اتغيّر من شوية، حدّث الصفحة" }, { status: 409 });

  const { afterShopRejected, afterShopMoved } = await import("@/lib/store-cycle/supplier-fulfillment");
  if (target === "rejected") await afterShopRejected(row.id, "shop");
  else await afterShopMoved(row.orderId);

  const fresh = await db.supplierFulfillment.findUnique({ where: { id: row.id }, include: SHOP_FULFILLMENT_INCLUDE });
  return NextResponse.json({ order: fresh ? shopView(fresh) : null });
}

/**
 * Self-delivering restaurant: its rider handed the meal to the customer. The restaurant's part is marked
 * delivered and the office is asked to close the order (cash and accounting stay with the office).
 */
async function restaurantDelivered(supplier: { id: string; kind: string; name: string; publicName: string | null }, id: string) {
  if (supplier.kind !== "restaurant") return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  const row = await db.supplierFulfillment.findFirst({
    where: { id, supplierId: supplier.id },
    select: { id: true, status: true, mode: true, orderId: true, order: { select: { status: true } } },
  });
  if (!row) return NextResponse.json({ error: "الطلب مش موجود" }, { status: 404 });
  if (row.mode !== "ship_direct" || row.status !== "handed_over") {
    return NextResponse.json({ error: "سجّل «خرج مع المندوب» الأول" }, { status: 409 });
  }
  const now = new Date();
  const updated = await db.supplierFulfillment.updateMany({ where: { id: row.id, status: "handed_over" }, data: { status: "delivered", deliveredAt: now } });
  if (updated.count !== 1) return NextResponse.json({ error: "الطلب اتغيّر من شوية، حدّث الصفحة" }, { status: 409 });
  await db.orderStatusHistory.create({
    data: { orderId: row.orderId, fromStatus: row.order.status, toStatus: row.order.status, notes: `🍽️ ${supplier.publicName || supplier.name}: الطلب وصل للعميلة مع مندوب المطعم` },
  });
  try {
    const { orderRef, raiseStaffAlert } = await import("@/lib/store-cycle/staff-alerts");
    await raiseStaffAlert({
      kind: "restaurant_delivered",
      features: ["orders"],
      title: `🍽️ ${orderRef(row.orderId)} وصل مع مندوب ${supplier.publicName || supplier.name}`,
      body: "أكّد التسليم من الطلبات علشان يتقفل الطلب ويتحسب.",
      orderId: row.orderId,
      dedupeKey: `restaurant_delivered:${row.id}`,
      url: "/admin?section=orders",
    });
  } catch {
    /* the alert is a convenience; the order history already has the note */
  }
  const fresh = await db.supplierFulfillment.findUnique({ where: { id: row.id }, include: SHOP_FULFILLMENT_INCLUDE });
  return NextResponse.json({ order: fresh ? shopView(fresh) : null });
}
