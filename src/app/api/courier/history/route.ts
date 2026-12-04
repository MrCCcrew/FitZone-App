import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCourierFromSession } from "@/lib/courier-session";
import { courierRange } from "@/lib/store-cycle/courier-days";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const DONE_BAD = ["cancelled", "returned", "refunded", "rejected", "failed"];
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => Number(v ?? 0) || 0;

/**
 * Courier app history: his orders, what he earned and collected, and his hand-overs, for a period of Cairo days
 * (?from=YYYY-MM-DD&to=YYYY-MM-DD, default the last 30 days).
 */
export async function GET(req: Request) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401, headers: NO_STORE });
  const url = new URL(req.url);
  const range = courierRange(url.searchParams.get("from"), url.searchParams.get("to"));
  const inRange = { gte: range.start, lt: range.end };
  const company = courier.deliveryCompanyId;

  const [orders, delivered, collected, remittances] = await Promise.all([
    db.order.findMany({
      where: { deliveryCompanyId: company, OR: [{ courierAssignedAt: inRange }, { deliveredAt: inRange }] },
      orderBy: { courierAssignedAt: "desc" },
      take: 300,
      select: {
        id: true, status: true, total: true, paymentMethod: true, codStatus: true, codCollectedAmount: true,
        courierShippingCost: true, courierAssignedAt: true, courierPickedUpAt: true, deliveredAt: true,
        recipientName: true, address: true,
        user: { select: { name: true } },
        items: { select: { quantity: true } },
        supplierFulfillments: { select: { supplier: { select: { name: true } } } },
      },
    }),
    db.order.findMany({
      where: { deliveryCompanyId: company, status: "delivered", deliveredAt: inRange },
      select: { courierShippingCost: true },
    }),
    db.order.findMany({
      where: { deliveryCompanyId: company, paymentMethod: "cod", codCollectedAt: inRange },
      select: { codCollectedAmount: true },
    }),
    db.courierRemittance.findMany({
      where: { deliveryCompanyId: company, statementDate: inRange },
      orderBy: { statementDate: "desc" },
      select: { id: true, number: true, statementDate: true, grossCollected: true, totalFees: true, netTransferred: true, status: true, _count: { select: { lines: true } } },
    }),
  ]);

  const confirmed = remittances.filter((r) => r.status === "confirmed");
  return NextResponse.json(
    {
      from: range.from,
      to: range.to,
      summary: {
        delivered: delivered.length,
        earned: round2(delivered.reduce((s, o) => s + num(o.courierShippingCost), 0)),
        collected: round2(collected.reduce((s, o) => s + num(o.codCollectedAmount), 0)),
        handedOver: round2(confirmed.reduce((s, r) => s + num(r.netTransferred), 0)),
        feesKept: round2(confirmed.reduce((s, r) => s + num(r.totalFees), 0)),
        notDelivered: orders.filter((o) => DONE_BAD.includes(o.status)).length,
      },
      orders: orders.map((o) => ({
        id: o.id,
        ref: o.id.slice(-8).toUpperCase(),
        status: o.status,
        assignedAt: o.courierAssignedAt?.toISOString() ?? null,
        pickedUpAt: o.courierPickedUpAt?.toISOString() ?? null,
        deliveredAt: o.deliveredAt?.toISOString() ?? null,
        cod: o.paymentMethod === "cod",
        total: num(o.total),
        collected: o.codCollectedAmount === null ? null : num(o.codCollectedAmount),
        cashStatus: o.codStatus,
        fee: o.courierShippingCost === null ? null : num(o.courierShippingCost),
        pieces: o.items.reduce((s, i) => s + i.quantity, 0),
        shops: [...new Set(o.supplierFulfillments.map((f) => f.supplier?.name).filter(Boolean))],
        customer: o.recipientName || o.user?.name || null,
        address: o.address ? o.address.slice(0, 120) : null,
      })),
      remittances: remittances.map((r) => ({
        id: r.id,
        number: r.number,
        date: r.statementDate.toISOString(),
        gross: num(r.grossCollected),
        fees: num(r.totalFees),
        net: num(r.netTransferred),
        confirmed: r.status === "confirmed",
        orders: r._count.lines,
      })),
    },
    { headers: NO_STORE },
  );
}
