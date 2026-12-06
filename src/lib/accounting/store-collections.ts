import { db } from "@/lib/db";
import { collectionChannel, splitByChannel } from "@/lib/accounting/collection-channel";

/**
 * Store money taken in a period, split by drawer (cash on delivery vs online/Paymob).
 * One function for the admin dashboard and the store dashboard, so both always show the same figure:
 * standing store sales confirmed in the period (cancelled/returned/unconfirmed left out).
 */
export async function storeCollectionsForPeriod(period: { from: Date; to: Date }) {
  const storeOrders = await db.order.findMany({
    where: {
      businessUnit: "store",
      confirmedAt: { not: null, gte: period.from, lt: period.to },
      inventoryDeducted: true,
      status: { notIn: ["pending", "cancelled", "returned"] },
    },
    select: { total: true, paymentMethod: true, paymentTransactions: { where: { status: "paid" }, take: 1, select: { provider: true } } },
  });
  return {
    ...splitByChannel(
      storeOrders,
      (o) => o.total,
      (o) => collectionChannel(o.paymentMethod, o.paymentTransactions[0]?.provider),
    ),
    orders: storeOrders.length,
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
