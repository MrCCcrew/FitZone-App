import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { SHOP_FULFILLMENT_INCLUDE, shopView } from "@/lib/store-cycle/supplier-fulfillment";

export const dynamic = "force-dynamic";

/** Shop orders across all shops, for the admin's store operations screen. */
export async function GET(req: Request) {
  const guard = await requireAdminFeature("store-ops");
  if ("error" in guard) return guard.error;
  const params = new URL(req.url).searchParams;
  const status = params.get("status");
  const supplierId = params.get("supplierId");
  const rows = await db.supplierFulfillment.findMany({
    where: {
      ...(status ? { status } : { status: { in: ["new", "accepted", "rejected", "ready", "handed_over"] } }),
      ...(supplierId ? { supplierId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { ...SHOP_FULFILLMENT_INCLUDE, supplier: { select: { id: true, name: true } } },
  });
  return NextResponse.json({
    fulfillments: rows.map((row: (typeof rows)[number]) => ({
      ...shopView(row),
      orderId: row.orderId,
      supplier: row.supplier,
      // Admin always sees where the order goes.
      delivery: {
        recipientName: row.order.recipientName,
        recipientPhone: row.order.recipientPhone,
        governorate: row.order.governorate,
        city: row.order.city,
        address: row.order.address,
        collectOnDelivery: row.order.paymentMethod === "cod" ? row.order.total : 0,
        courier: row.order.deliveryCompany?.name ?? null,
        trackingNumber: row.order.trackingNumber,
      },
    })),
  });
}

const ADMIN_MOVES: Record<string, { to: string; from: string[]; stamp?: string }> = {
  accept: { to: "accepted", from: ["new", "rejected"], stamp: "acceptedAt" },
  ready: { to: "ready", from: ["new", "accepted"], stamp: "readyAt" },
  handed_over: { to: "handed_over", from: ["accepted", "ready"], stamp: "handedOverAt" },
  cancel: { to: "cancelled", from: ["new", "accepted", "rejected", "ready"], stamp: "cancelledAt" },
  reopen: { to: "new", from: ["rejected", "cancelled"] },
};

const ACTION_AR: Record<string, string> = { accept: "أكّد نيابة عن المحل", ready: "جاهز", handed_over: "اتسلّم للشحن", cancel: "إلغاء", reopen: "اتبعت للمحل تاني" };

/** The admin moves a shop order on the shop's behalf (e.g. the shop confirmed by phone). */
export async function PATCH(req: Request) {
  const guard = await requireAdminFeature("store-ops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { id?: string; action?: string; note?: string } | null;
  const move = body?.action ? ADMIN_MOVES[body.action] : undefined;
  if (!body?.id || !move) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  // Cancelling one shop's part of a live order would leave the customer, the courier's cash and the
  // shop's dues on the old total. Until a part can be taken off the bill properly, the whole order is
  // cancelled instead (from «طلبات المحلات» → «الغي الطلب كله»), and she can order the rest again.
  if (body.action === "cancel") {
    const target = await db.supplierFulfillment.findUnique({ where: { id: body.id }, select: { order: { select: { status: true } } } });
    if (target && !["cancelled", "returned"].includes(target.order.status)) {
      return NextResponse.json(
        { error: "مينفعش تلغي نصيب محل لوحده والطلب شغال: الفاتورة وفلوس المندوب هيفضلوا على الإجمالي القديم. أكّد مع المحل، أو الغي الطلب كله." },
        { status: 409 },
      );
    }
  }
  const data: Record<string, unknown> = { status: move.to, acknowledgedAt: new Date() };
  if (move.stamp) data[move.stamp] = new Date();
  if (body.action === "reopen") {
    data.rejectReason = null;
    data.acknowledgedAt = null;
    data.cancelledAt = null;
  }
  if (typeof body.note === "string" && body.note.trim()) data.supplierNote = body.note.trim().slice(0, 1000);
  const updated = await db.supplierFulfillment.updateMany({ where: { id: body.id, status: { in: move.from } }, data });
  if (updated.count !== 1) return NextResponse.json({ error: "الحالة الحالية مش بتسمح بالخطوة دي" }, { status: 409 });
  const row = await db.supplierFulfillment.findUnique({ where: { id: body.id }, select: { orderId: true, order: { select: { status: true } } } });
  if (row) {
    const { afterShopMoved } = await import("@/lib/store-cycle/supplier-fulfillment");
    await afterShopMoved(row.orderId);
    await db.orderStatusHistory.create({
      data: { orderId: row.orderId, fromStatus: row.order.status, toStatus: row.order.status, notes: `الإدارة: ${ACTION_AR[String(body.action)] ?? body.action} (نصيب المحل)`, performedByUserId: guard.session.user.id },
    }).catch(() => null);
  }
  return NextResponse.json({ ok: true });
}
