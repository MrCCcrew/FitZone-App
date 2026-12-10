import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { parseDateEnd, parseDateStart } from "@/lib/accounting-report-service";
import {
  getUEFeeRules,
  ordersUnitEconomics,
  outstandingPromises,
  periodPromotions,
  subscriptionsUnitEconomics,
  type UELine,
} from "@/lib/accounting/unit-economics";

export const dynamic = "force-dynamic";

const r2 = (n: number) => Math.round(n * 100) / 100;

type Row = { original: number; discounts: number; due: number; cashIn: number; nonCash: number; costs: number; net: number; lines: UELine[] };

/** Totals of a list of sales, and the total of every kind of line (each discount, each commission…). */
function summarize<T extends Row>(rows: T[], groupKey: (r: T) => string) {
  const totals = { count: rows.length, original: 0, discounts: 0, due: 0, cashIn: 0, nonCash: 0, costs: 0, net: 0 };
  const lines = new Map<string, { key: string; label: string; group: string; amount: number; count: number }>();
  const groups = new Map<string, { key: string; count: number; original: number; cashIn: number; costs: number; net: number }>();
  for (const r of rows) {
    totals.original += r.original;
    totals.discounts += r.discounts;
    totals.due += r.due;
    totals.cashIn += r.cashIn;
    totals.nonCash += r.nonCash;
    totals.costs += r.costs;
    totals.net += r.net;
    for (const l of r.lines) {
      if (l.group !== "discount" && l.group !== "cost" && l.key !== "refunds") continue;
      // One line per kind (fees and named commissions are grouped by their kind, not the person).
      const kind = l.key;
      const label = l.key === "partner" ? "عمولات الشركاء" : l.key === "coach" ? "نصيب المدربين من الاشتراكات" : l.key === "referral_reward" ? "مكافآت الإحالة اللي اتصرفت" : l.key === "points_granted" ? "فيتزونات اتمنحت" : l.key === "offer" ? "خصومات العروض والأسعار الخاصة" : l.key === "code" ? "خصومات الأكواد" : l.label;
      const cur = lines.get(kind) ?? { key: kind, label, group: l.key === "refunds" ? "refund" : l.group, amount: 0, count: 0 };
      cur.amount += Math.abs(l.amount);
      cur.count += 1;
      lines.set(kind, cur);
    }
    const g = groupKey(r);
    const cur = groups.get(g) ?? { key: g, count: 0, original: 0, cashIn: 0, costs: 0, net: 0 };
    cur.count += 1;
    cur.original += r.original;
    cur.cashIn += r.cashIn;
    cur.costs += r.costs;
    cur.net += r.net;
    groups.set(g, cur);
  }
  for (const k of Object.keys(totals) as Array<keyof typeof totals>) if (k !== "count") totals[k] = r2(totals[k]);
  return {
    totals,
    byKind: [...lines.values()].map((l) => ({ ...l, amount: r2(l.amount) })).sort((a, b) => b.amount - a.amount),
    byGroup: [...groups.values()]
      .map((g) => ({ ...g, original: r2(g.original), cashIn: r2(g.cashIn), costs: r2(g.costs), net: r2(g.net), avgNet: g.count ? r2(g.net / g.count) : 0, margin: g.cashIn > 0 ? r2((g.net / g.cashIn) * 100) : 0 }))
      .sort((a, b) => b.count - a.count),
  };
}

export async function GET(req: Request) {
  const guard = await requireAdminFeature("accounting");
  if ("error" in guard) return guard.error;
  const params = new URL(req.url).searchParams;
  const from = parseDateStart(params.get("from"));
  const to = parseDateEnd(params.get("to"));
  const period = { from, to };
  const rules = await getUEFeeRules();
  const [subs, orders, promos, outstanding] = await Promise.all([
    subscriptionsUnitEconomics(period, rules),
    ordersUnitEconomics(period, rules),
    periodPromotions(period),
    outstandingPromises(),
  ]);
  return NextResponse.json({
    subscriptions: { ...summarize(subs.rows, (r) => r.plan), rows: subs.rows },
    orders: { ...summarize(orders.rows, () => "orders"), rows: orders.rows },
    promotions: promos,
    outstanding,
    feeRules: rules.map((r) => r.label),
  });
}
