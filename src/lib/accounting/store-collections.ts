import { db } from "@/lib/db";
import { collectionChannel } from "@/lib/accounting/collection-channel";

/**
 * Store revenue of a period — cash basis, one function for the admin dashboard (cards + 6-month chart),
 * the accounting report's collection cards and the store dashboard, so all show the same figure.
 *
 * Counted as revenue (what was really collected in the period):
 *  - online: standing store orders confirmed in the period and paid through Paymob.
 *  - cash:   cash on delivery the courier/shipping company/club actually collected in the period
 *            (codCollectedAt in the period, the amount really collected), plus orders paid by hand
 *            (cash, InstaPay, transfer) confirmed in the period.
 * Shown apart, NOT revenue:
 *  - uncollectedCash: cash-on-delivery orders confirmed in the period whose money wasn't collected yet.
 * Cancelled and returned orders are never counted.
 */
export async function storeCollectionsForPeriod(period: { from: Date; to: Date }) {
  const r = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const [confirmed, codCollected] = await Promise.all([
    db.order.findMany({
      where: {
        businessUnit: "store",
        confirmedAt: { not: null, gte: period.from, lt: period.to },
        inventoryDeducted: true,
        status: { notIn: ["pending", "cancelled", "returned"] },
      },
      select: { id: true, total: true, paymentMethod: true, codStatus: true, paymentTransactions: { where: { status: "paid" }, take: 1, select: { provider: true } } },
    }),
    db.order.findMany({
      where: {
        businessUnit: "store",
        paymentMethod: "cod",
        codStatus: { in: ["collected", "remitted", "short"] },
        // older rows may lack the collection time: the delivery time stands in for it
        OR: [{ codCollectedAt: { gte: period.from, lt: period.to } }, { codCollectedAt: null, deliveredAt: { gte: period.from, lt: period.to } }],
        status: { notIn: ["cancelled", "returned"] },
      },
      select: { id: true, codCollectedAmount: true, total: true },
    }),
  ]);

  let online = 0;
  let cash = 0;
  let uncollectedCash = 0;
  let uncollectedOrders = 0;
  const collectedIds = new Set<string>();
  for (const o of confirmed) {
    const channel = collectionChannel(o.paymentMethod, o.paymentTransactions[0]?.provider);
    const amount = Number(o.total ?? 0);
    if (channel === "online") {
      online += amount;
      collectedIds.add(o.id);
    } else if (channel === "cash" && o.paymentMethod !== "cod") {
      cash += amount;
      collectedIds.add(o.id);
    } else if (o.paymentMethod === "cod" && (!o.codStatus || o.codStatus === "pending")) {
      uncollectedCash += amount;
      uncollectedOrders += 1;
    }
  }
  for (const o of codCollected) {
    cash += Number(o.codCollectedAmount ?? o.total ?? 0);
    collectedIds.add(o.id);
  }
  return {
    cash: r(cash),
    online: r(online),
    total: r(cash + online),
    /** cash-on-delivery sales of the period not collected yet — shown, not revenue */
    uncollectedCash: r(uncollectedCash),
    uncollectedOrders,
    /** orders whose money counts in this period */
    orders: collectedIds.size,
    /** store sales confirmed in the period (collected or not) */
    salesOrders: confirmed.length,
  };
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
