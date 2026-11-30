import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { round2, toNumber } from "@/lib/store-cycle/money";

export const dynamic = "force-dynamic";

/**
 * Cash on delivery follow-up:
 * pending (not delivered yet) → collected (delivered, cash with the courier) → remitted (money reached us),
 * or short (courier paid less than the order).
 */
export async function GET(req: Request) {
  const guard = await requireAdminFeature("store-ops-finance");
  if ("error" in guard) return guard.error;
  const params = new URL(req.url).searchParams;
  const status = params.get("status") ?? "collected";
  const companyId = params.get("deliveryCompanyId");
  const where = {
    paymentMethod: "cod",
    businessUnit: "store",
    ...(status === "all" ? { codStatus: { not: null } } : { codStatus: status }),
    ...(companyId ? { deliveryCompanyId: companyId } : {}),
  };
  const [rows, groups] = await Promise.all([
    db.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 300,
      select: {
        id: true,
        total: true,
        status: true,
        codStatus: true,
        codCollectedAmount: true,
        codCollectedAt: true,
        deliveredAt: true,
        trackingNumber: true,
        recipientName: true,
        isClubPickup: true,
        deliveryCompany: { select: { id: true, name: true } },
      },
    }),
    db.order.groupBy({
      by: ["codStatus"],
      where: { paymentMethod: "cod", businessUnit: "store", codStatus: { not: null } },
      _sum: { total: true, codCollectedAmount: true },
      _count: { _all: true },
    }),
  ]);
  return NextResponse.json({
    summary: groups.map((g: (typeof groups)[number]) => ({
      status: g.codStatus,
      orders: g._count._all,
      expected: round2(Number(g._sum.total ?? 0)),
      collected: round2(toNumber(g._sum.codCollectedAmount)),
    })),
    orders: rows.map((o: (typeof rows)[number]) => ({
      ...o,
      orderNumber: `ORD-${o.id.slice(-8).toUpperCase()}`,
      codCollectedAmount: o.codCollectedAmount === null ? null : toNumber(o.codCollectedAmount),
    })),
  });
}

/** Manual follow-up for one order, e.g. cash handed in at the club or a courier settling by hand. */
export async function PATCH(req: Request) {
  const guard = await requireAdminFeature("store-ops-finance");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { id?: string; codStatus?: string; amount?: number } | null;
  const allowed = ["pending", "collected", "remitted", "short", "written_off"];
  if (!body?.id || !body.codStatus || !allowed.includes(body.codStatus)) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  const order = await db.order.findFirst({ where: { id: body.id, paymentMethod: "cod" }, select: { id: true, total: true } });
  if (!order) return NextResponse.json({ error: "الطلب مش دفع عند الاستلام" }, { status: 404 });
  const data: Record<string, unknown> = { codStatus: body.codStatus };
  if (["collected", "remitted", "short"].includes(body.codStatus)) {
    data.codCollectedAmount = round2(body.amount === undefined ? order.total : Number(body.amount));
    data.codCollectedAt = new Date();
  }
  await db.order.update({ where: { id: order.id }, data });
  return NextResponse.json({ ok: true });
}
