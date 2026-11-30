import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { toNumber } from "@/lib/store-cycle/money";
import { ReturnError, approveReturn, closeReturn, createReturnRequest, receiveReturn, refundReturn, rejectReturn } from "@/lib/store-cycle/returns";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = await requireAdminFeature("store-ops-returns");
  if ("error" in guard) return guard.error;
  const status = new URL(req.url).searchParams.get("status");
  const rows = await db.returnRequest.findMany({
    where: status && status !== "all" ? { status } : { status: { in: ["requested", "approved", "received"] } },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      items: { include: { orderItem: { select: { size: true, color: true, product: { select: { name: true, images: true } } } } } },
      order: { select: { id: true, total: true, paymentMethod: true, recipientName: true, recipientPhone: true, userId: true, user: { select: { name: true, phone: true } } } },
    },
  });
  return NextResponse.json({
    returns: rows.map((row: (typeof rows)[number]) => ({
      ...row,
      orderNumber: `ORD-${row.orderId.slice(-8).toUpperCase()}`,
      refundAmount: toNumber(row.refundAmount),
      shippingRefund: toNumber(row.shippingRefund),
      supplierDeduction: toNumber(row.supplierDeduction),
      items: row.items.map((i: (typeof row.items)[number]) => ({ ...i, unitPrice: toNumber(i.unitPrice) })),
    })),
  });
}

/** action create | approve | reject | receive | refund | close */
export async function POST(req: Request) {
  const guard = await requireAdminFeature("store-ops-returns");
  if ("error" in guard) return guard.error;
  const userId = guard.session.user.id;
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    id?: string;
    note?: string;
    orderId?: string;
    reason?: string;
    items?: Array<{ orderItemId: string; quantity: number }>;
    restock?: boolean;
    chargeSupplier?: boolean;
    method?: "wallet" | "cash" | "original" | "none";
    amount?: number;
    shippingRefund?: number;
  } | null;
  try {
    switch (body?.action) {
      case "create": {
        const row = await createReturnRequest({ orderId: String(body.orderId ?? ""), userId: null, byAdmin: true, items: body.items ?? [], reason: body.reason ?? "", note: body.note });
        return NextResponse.json({ ok: true, id: row.id, number: row.number });
      }
      case "approve":
        await approveReturn(String(body.id), userId, body.note);
        break;
      case "reject":
        await rejectReturn(String(body.id), userId, String(body.note ?? ""));
        break;
      case "receive":
        await receiveReturn(String(body.id), userId, { restock: body.restock !== false, chargeSupplier: body.chargeSupplier !== false });
        break;
      case "refund":
        await refundReturn(String(body.id), userId, { method: body.method ?? "wallet", amount: body.amount, shippingRefund: body.shippingRefund });
        break;
      case "close":
        await closeReturn(String(body.id), userId);
        break;
      default:
        return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const status = error instanceof ReturnError ? error.status : 400;
    if (!(error instanceof ReturnError)) console.error("[ADMIN_RETURNS]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر تنفيذ العملية" }, { status });
  }
}
