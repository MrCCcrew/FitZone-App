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
