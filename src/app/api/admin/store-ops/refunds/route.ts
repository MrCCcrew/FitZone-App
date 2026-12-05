import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { canAccessAdminFeature } from "@/lib/admin-permissions";
import { RefundError, paidForOrder, refundCancelledOrder } from "@/lib/store-cycle/order-cancel";
import { getAdminSession } from "@/lib/admin-session";

export const dynamic = "force-dynamic";

async function guard() {
  // Finance or returns staff handle money going back.
  const session = await getAdminSession();
  if (session && (canAccessAdminFeature(session.role, session.permissions, "store-ops-finance") || canAccessAdminFeature(session.role, session.permissions, "store-ops-returns"))) {
    const g = await requireAdminFeature(canAccessAdminFeature(session.role, session.permissions, "store-ops-finance") ? "store-ops-finance" : "store-ops-returns");
    return g;
  }
  return requireAdminFeature("store-ops-finance");
}

/** Cancelled orders that were already paid (online and/or from the site wallet), and their refunds. */
export async function GET(req: Request) {
  const g = await guard();
  if ("error" in g) return g.error;
  const status = new URL(req.url).searchParams.get("status");
  const rows = await db.order.findMany({
    where: status === "done" ? { refundStatus: { in: ["done", "none"] } } : { refundStatus: { in: ["needed", "processing"] } },
    orderBy: { cancelledAt: "desc" },
    take: 200,
    select: {
      id: true, total: true, paymentMethod: true, cancelledAt: true, refundStatus: true, refundMethod: true, refundAmount: true, refundedAt: true, refundReference: true,
      recipientName: true, recipientPhone: true, userId: true, user: { select: { name: true, phone: true } },
    },
  });
  const out = [];
  for (const o of rows) {
    const paid = await paidForOrder(o.id);
    out.push({
      id: o.id,
      orderNumber: `ORD-${o.id.slice(-8).toUpperCase()}`,
      customer: o.user?.name || o.recipientName || "عميلة",
      phone: o.user?.phone || o.recipientPhone || null,
      hasAccount: Boolean(o.userId),
      total: o.total,
      paidOnline: paid.paymob,
      paidWallet: paid.wallet,
      cancelledAt: o.cancelledAt?.toISOString() ?? null,
      refundStatus: o.refundStatus,
      refundMethod: o.refundMethod,
      refundAmount: o.refundAmount === null ? null : Number(o.refundAmount),
      refundedAt: o.refundedAt?.toISOString() ?? null,
      refundReference: o.refundReference,
    });
  }
  return NextResponse.json({ refunds: out }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const g = await guard();
  if ("error" in g) return g.error;
  const body = (await req.json().catch(() => null)) as { orderId?: string; method?: string; note?: string } | null;
  const method = body?.method;
  if (!body?.orderId || !["paymob", "wallet", "cash", "none"].includes(String(method))) {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  try {
    const result = await refundCancelledOrder(body.orderId, method as "paymob" | "wallet" | "cash" | "none", g.session.user.id, body.note);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof RefundError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[ADMIN_ORDER_REFUND]", error);
    return NextResponse.json({ error: "تعذّر تنفيذ الاسترداد" }, { status: 500 });
  }
}
