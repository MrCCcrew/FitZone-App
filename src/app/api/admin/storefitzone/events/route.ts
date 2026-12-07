import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { storeViewer } from "@/lib/storefitzone/access";
import { ringingOfficeCalls } from "@/lib/courier-calls";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_BACK_MS = 10 * 60 * 1000;

/**
 * What just happened in the store, for the dashboard's sounds: new orders, cancelled orders, orders a
 * courier delivered (all since `since`), plus courier calls ringing at the office right now.
 * The first poll (no `since`) only returns the server time, so opening the page doesn't replay old events.
 */
export async function GET(req: Request) {
  const me = await storeViewer();
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  const now = new Date();
  const raw = new URL(req.url).searchParams.get("since");
  const parsed = raw ? new Date(raw) : null;
  const canCall = me.can("store-ops-shops") || me.can("orders");
  const calls = canCall ? await ringingOfficeCalls() : [];
  if (!parsed || Number.isNaN(parsed.getTime())) {
    return NextResponse.json({ serverTime: now.toISOString(), newOrders: [], cancelled: [], delivered: [], calls }, { headers: NO_STORE });
  }
  // Never look back more than a few minutes (a laptop waking up shouldn't play an hour of sounds).
  const since = new Date(Math.max(parsed.getTime(), now.getTime() - MAX_BACK_MS));
  const ref = (id: string) => id.slice(-8).toUpperCase();

  const [created, cancelled, delivered] = await Promise.all([
    db.order.findMany({
      where: { businessUnit: "store", createdAt: { gt: since, lte: now } },
      orderBy: { createdAt: "asc" },
      take: 20,
      select: { id: true, total: true, paymentMethod: true },
    }),
    db.order.findMany({
      where: { businessUnit: "store", status: "cancelled", cancelledAt: { gt: since, lte: now } },
      orderBy: { cancelledAt: "asc" },
      take: 20,
      select: { id: true, total: true },
    }),
    db.order.findMany({
      where: { businessUnit: "store", status: "delivered", deliveredAt: { gt: since, lte: now }, deliveryCompanyId: { not: null } },
      orderBy: { deliveredAt: "asc" },
      take: 20,
      select: { id: true, total: true, deliveryCompanyId: true },
    }),
  ]);

  // Who delivered: our couriers are delivery companies of type internal_courier.
  const companyIds = [...new Set(delivered.map((o) => o.deliveryCompanyId!).filter(Boolean))];
  const couriers = companyIds.length
    ? await db.courier.findMany({ where: { deliveryCompanyId: { in: companyIds } }, select: { name: true, deliveryCompanyId: true } })
    : [];
  const courierName = new Map<string, string>(couriers.flatMap((c) => (c.deliveryCompanyId ? [[c.deliveryCompanyId, c.name] as [string, string]] : [])));
  const byCourier = delivered.filter((o) => o.deliveryCompanyId != null && courierName.has(o.deliveryCompanyId));

  return NextResponse.json(
    {
      serverTime: now.toISOString(),
      newOrders: created.map((o) => ({ id: o.id, ref: ref(o.id), total: o.total, cod: o.paymentMethod === "cod" })),
      cancelled: cancelled.map((o) => ({ id: o.id, ref: ref(o.id), total: o.total })),
      delivered: byCourier.map((o) => ({ id: o.id, ref: ref(o.id), total: o.total, courier: courierName.get(o.deliveryCompanyId ?? "") ?? null })),
      calls,
    },
    { headers: NO_STORE },
  );
}
