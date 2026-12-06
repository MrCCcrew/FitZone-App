import { db } from "@/lib/db";
import { storeReversalsInPeriod, storeSalesInPeriod } from "@/lib/accounting/store-pnl";

/**
 * Store money of a period — collection basis, the same rule as the store P&L (see store-pnl.ts), used by the
 * admin dashboard cards, the accounting report and the store dashboard so all show the same figure:
 *  - cash:   cash on delivery collected in the period (amount really collected) + sales paid by hand.
 *  - online: Paymob amounts of store sales whose payment succeeded in the period.
 *  - uncollectedCash: cash-on-delivery sales confirmed in the period, money not collected yet — not revenue.
 */
export async function storeCollectionsForPeriod(period: { from: Date; to: Date }) {
  const r = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const [sales, uncollected] = await Promise.all([
    storeSalesInPeriod(period),
    db.order.aggregate({
      where: {
        businessUnit: "store",
        paymentMethod: "cod",
        confirmedAt: { not: null, gte: period.from, lt: period.to },
        status: { notIn: ["pending", "cancelled", "returned"] },
        OR: [{ codStatus: null }, { codStatus: "pending" }],
      },
      _sum: { total: true },
      _count: { _all: true },
    }),
  ]);
  const cash = r(sales.reduce((s, x) => s + x.collectedCash, 0));
  const online = r(sales.reduce((s, x) => s + x.collectedOnline, 0));
  return {
    cash,
    online,
    total: r(cash + online),
    uncollectedCash: r(Number(uncollected._sum.total ?? 0)),
    uncollectedOrders: uncollected._count._all,
    orders: sales.length,
  };
}

/** Store net sales of a period (sales counted − reversals), as in the store P&L. */
export async function storeNetSalesForPeriod(period: { from: Date; to: Date }) {
  const [sales, reversals] = await Promise.all([storeSalesInPeriod(period), storeReversalsInPeriod(period)]);
  const sum = (rows: Array<{ amount: number }>) => rows.reduce((s, x) => s + x.amount, 0);
  return Math.round((sum(sales) - sum(reversals) + Number.EPSILON) * 100) / 100;
}

/**
 * Where the store's cash-on-delivery money is right now (not tied to a month):
 * - withCouriers: collected at the door by our couriers or a shipping company and not handed over yet.
 * - notCollectedYet: confirmed orders still on their way; the customer hasn't paid yet.
 */
export async function storeCodPicture() {
  const [withCouriers, open] = await Promise.all([
    db.order.aggregate({
      where: { businessUnit: "store", paymentMethod: "cod", codStatus: "collected" },
      _sum: { codCollectedAmount: true },
      _count: { _all: true },
    }),
    db.order.aggregate({
      where: {
        businessUnit: "store",
        paymentMethod: "cod",
        confirmedAt: { not: null },
        status: { in: ["confirmed", "preparing", "ready_to_ship", "shipped_to_courier", "in_transit"] },
        OR: [{ codStatus: null }, { codStatus: "pending" }],
      },
      _sum: { total: true },
      _count: { _all: true },
    }),
  ]);
  const r = (n: unknown) => Math.round((Number(n ?? 0) + Number.EPSILON) * 100) / 100;
  return {
    withCouriers: r(withCouriers._sum.codCollectedAmount),
    withCouriersOrders: withCouriers._count._all,
    notCollectedYet: r(open._sum.total),
    notCollectedOrders: open._count._all,
  };
}
