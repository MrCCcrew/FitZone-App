import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAdminSession } from "@/lib/admin-session";
import { normalizeAdminPermissions } from "@/lib/admin-permissions";
import { alertVisibleTo } from "@/lib/store-cycle/staff-alerts";
import { runStoreOpsChecks } from "@/lib/store-cycle/store-ops-checks";

export const dynamic = "force-dynamic";

const STORE_FEATURES = ["orders", "store-ops", "store-ops-shops", "store-ops-finance", "store-ops-returns"];

async function viewer() {
  const session = await getAdminSession();
  if (!session || session.role === "supplier") return null;
  const allowed = normalizeAdminPermissions(session.role, session.permissions).filter((f) => STORE_FEATURES.includes(f));
  if (allowed.length === 0) return null;
  return { id: session.id, allowed: allowed as string[] };
}

/**
 * Open office alerts the signed-in staff member should see (by his permissions), plus the size of each
 * work queue he is responsible for. Polled by open admin pages; also runs the store time checks.
 */
export async function GET(req: Request) {
  const me = await viewer();
  if (!me) return NextResponse.json({ alerts: [], queues: [] }, { headers: { "Cache-Control": "no-store" } });
  await runStoreOpsChecks();
  const since = new URL(req.url).searchParams.get("since");
  const rows = await db.staffAlert.findMany({
    where: { resolvedAt: null },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const alerts = rows
    .filter((a) => alertVisibleTo(a.features, me.allowed))
    .map((a) => ({ id: a.id, kind: a.kind, severity: a.severity, title: a.title, body: a.body, orderId: a.orderId, returnId: a.returnId, createdAt: a.createdAt.toISOString(), isNew: since ? a.createdAt > new Date(since) : false }));

  const has = (f: string) => me.allowed.includes(f);
  const q: Array<{ key: string; label: string; count: number; tab: string; who: string }> = [];
  const count = async (key: string, label: string, tab: string, who: string, fn: () => Promise<number>) => {
    q.push({ key, label, count: await fn().catch(() => 0), tab, who });
  };
  if (has("orders")) {
    await count("confirm", "طلبات دفع عند الاستلام مستنية تأكيد بالتليفون", "confirm", "موظف الطلبات", () =>
      db.order.count({ where: { businessUnit: "store", status: "pending", paymentMethod: "cod" } }));
    await count("dispatch", "طلبات جاهزة ومفيش مندوب خدها", "dispatch", "مسؤول التوصيل", () =>
      db.order.count({ where: { businessUnit: "store", isClubPickup: false, status: { in: ["confirmed", "preparing", "ready_to_ship"] }, deliveryCompanyId: null, inventoryDeducted: true, supplierFulfillments: { none: { status: { in: ["new", "rejected"] } } } } }));
    await count("goods_back", "طلبات اتلغت والبضاعة لسه مع المندوب", "dispatch", "مسؤول التوصيل", () =>
      db.order.count({ where: { status: "cancelled", courierPickedUpAt: { not: null }, goodsBackAt: null, deliveryCompanyId: { not: null } } }));
  }
  if (has("store-ops")) {
    await count("shop_new", "طلبات مستنية رد المحل", "orders", "مسؤول المحلات", () => db.supplierFulfillment.count({ where: { status: "new", order: { status: { notIn: ["cancelled", "returned"] } } } }));
    await count("shop_rejected", "طلبات المحل رفضها — محتاجة قرار", "orders", "مسؤول المحلات", () => db.supplierFulfillment.count({ where: { status: "rejected", order: { status: { notIn: ["cancelled", "returned"] } } } }));
  }
  if (has("store-ops-returns")) {
    await count("returns_new", "طلبات إرجاع جديدة", "returns", "مسؤول المرتجعات", () => db.returnRequest.count({ where: { status: "requested" } }));
    await count("returns_pickup", "مرتجعات اتوافق عليها ومستنية تتستلم", "returns", "مسؤول المرتجعات", () => db.returnRequest.count({ where: { status: "approved" } }));
    await count("returns_refund", "مرتجعات اتستلمت ومستنية استرداد الفلوس", "returns", "مسؤول المرتجعات", () => db.returnRequest.count({ where: { status: { in: ["received", "refunding"] } } }));
  }
  if (has("store-ops-finance") || has("store-ops-returns")) {
    await count("refunds", "طلبات ملغية مدفوعة ومستنية استرداد", "refunds", "المحاسب", () => db.order.count({ where: { refundStatus: { in: ["needed", "processing"] } } }));
  }
  if (has("store-ops-finance")) {
    await count("cod_cash", "فلوس دفع عند الاستلام مع المناديب لسه ماتوردتش", "cod", "المحاسب", () => db.order.count({ where: { paymentMethod: "cod", codStatus: "collected" } }));
  }
  return NextResponse.json({ alerts, queues: q, serverTime: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}

/** Close an alert (it was handled). */
export async function POST(req: Request) {
  const me = await viewer();
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { id?: string } | null;
  if (!body?.id) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  const row = await db.staffAlert.findUnique({ where: { id: body.id }, select: { features: true, resolvedAt: true } });
  if (!row || !alertVisibleTo(row.features, me.allowed)) return NextResponse.json({ error: "التنبيه مش موجود" }, { status: 404 });
  if (!row.resolvedAt) await db.staffAlert.update({ where: { id: body.id }, data: { resolvedAt: new Date(), resolvedById: me.id } });
  return NextResponse.json({ ok: true });
}
