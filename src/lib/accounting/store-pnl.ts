import { db } from "@/lib/db";
import { collectionChannel } from "@/lib/accounting/collection-channel";

/**
 * Store profit & loss on a COLLECTION basis — the single place that decides when a store sale counts.
 *
 * A sale counts on the day its money came in, and its cost counts on that same day (the cost moves with it):
 *  - paid online (Paymob):  the moment the payment succeeded (paidAt) — so online sales match the Paymob dashboard.
 *  - cash on delivery:      the moment the courier / shipping company / club collected it, for the amount really collected.
 *  - paid by hand, wallet:  the moment the sale was confirmed.
 * A cash-on-delivery order not collected yet is not a sale yet (shown apart as "uncollected"); if it is cancelled
 * before collection it never becomes a sale, so neither its revenue nor its cost ever shows.
 *
 * Reversals (counted on their own day, only for sales that were counted):
 *  - an order cancelled after its money came in (cancelledAt),
 *  - a customer return refunded (ReturnRequest.refundedAt): its refund, the cost of the pieces back in stock, the shop's deduction,
 *  - an order marked "returned" without a return request (status history date).
 *
 * Cost of a sale = what each piece cost us: owned stock and consignment at the cost they were sold at
 * (inventory allocations, legacy orders from their sale movements); pieces sold by a portal shop are the shop's due.
 */

const STORE_PURPOSES = ["order", "store_guest_checkout"];
const ONLINE_PROVIDERS = ["paymob", "paytabs"];
const COLLECTED = ["collected", "remitted", "short"];
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => Number(v ?? 0) || 0;

export type StoreSaleKind = "online" | "cod" | "hand" | "wallet";

export type StoreSale = {
  orderId: string;
  kind: StoreSaleKind;
  at: Date;
  /** revenue recognized: the order total, or the cash really collected for cash on delivery */
  amount: number;
  /** money that came in for it: Paymob amount for online, cash collected, 0 for wallet / points */
  collectedOnline: number;
  collectedCash: number;
};

export type StoreReversal = {
  key: string;
  orderId: string;
  kind: "cancelled" | "return" | "returned";
  at: Date;
  amount: number;
  returnRequestId?: string;
  whole: boolean;
};

type Period = { from: Date | null; to: Date | null };
const inPeriod = (d: Date | null | undefined, p: Period) => Boolean(d) && (!p.from || d! >= p.from) && (!p.to || d! < p.to);
const range = (p: Period) => ({ ...(p.from ? { gte: p.from } : {}), ...(p.to ? { lt: p.to } : {}) });

/** When (and for how much) each order's money came in, for the given orders. Null = not a sale (yet). */
async function recognitionFor(orderIds: string[]) {
  const result = new Map<string, StoreSale>();
  if (orderIds.length === 0) return result;
  const [orders, txs] = await Promise.all([
    db.order.findMany({
      where: { id: { in: orderIds }, businessUnit: "store", confirmedAt: { not: null } },
      select: { id: true, total: true, paymentMethod: true, confirmedAt: true, codStatus: true, codCollectedAmount: true, codCollectedAt: true, deliveredAt: true },
    }),
    db.paymentTransaction.findMany({
      where: { orderId: { in: orderIds }, status: "paid", provider: { in: ONLINE_PROVIDERS } },
      select: { orderId: true, amount: true, paidAt: true, createdAt: true },
    }),
  ]);
  const online = new Map<string, { at: Date; amount: number }>();
  for (const tx of txs) {
    if (!tx.orderId) continue;
    const at = tx.paidAt ?? tx.createdAt;
    const cur = online.get(tx.orderId);
    online.set(tx.orderId, { at: !cur || at < cur.at ? at : cur.at, amount: r2((cur?.amount ?? 0) + num(tx.amount)) });
  }
  for (const o of orders) {
    const total = num(o.total);
    const paid = online.get(o.id);
    if (paid) {
      // The payment normally comes before the confirmation; never date the sale after it was confirmed.
      const at = paid.at < o.confirmedAt! ? paid.at : o.confirmedAt!;
      result.set(o.id, { orderId: o.id, kind: "online", at, amount: total, collectedOnline: paid.amount, collectedCash: 0 });
    } else if (o.paymentMethod === "cod") {
      if (o.codStatus && COLLECTED.includes(o.codStatus)) {
        const at = o.codCollectedAt ?? o.deliveredAt ?? o.confirmedAt!;
        const cash = o.codCollectedAmount == null ? total : num(o.codCollectedAmount);
        result.set(o.id, { orderId: o.id, kind: "cod", at, amount: cash, collectedOnline: 0, collectedCash: cash });
      }
    } else {
      const channel = collectionChannel(o.paymentMethod);
      // "online" method without a recorded payment: counted when confirmed (shows in the Paymob check as missing).
      const kind: StoreSaleKind = channel === "none" ? "wallet" : "hand";
      result.set(o.id, { orderId: o.id, kind, at: o.confirmedAt!, amount: total, collectedOnline: 0, collectedCash: channel === "cash" ? total : 0 });
    }
  }
  return result;
}

/** Store sales whose money came in during the period. */
export async function storeSalesInPeriod(period: Period): Promise<StoreSale[]> {
  const [txOrders, codOrders, handOrders] = await Promise.all([
    db.paymentTransaction.findMany({
      where: {
        status: "paid",
        provider: { in: ONLINE_PROVIDERS },
        orderId: { not: null },
        OR: [{ paidAt: range(period) }, { paidAt: null, createdAt: range(period) }],
      },
      select: { orderId: true },
    }),
    db.order.findMany({
      where: {
        businessUnit: "store",
        paymentMethod: "cod",
        confirmedAt: { not: null },
        codStatus: { in: COLLECTED },
        OR: [{ codCollectedAt: range(period) }, { codCollectedAt: null, deliveredAt: range(period) }],
      },
      select: { id: true },
    }),
    db.order.findMany({
      where: { businessUnit: "store", paymentMethod: { not: "cod" }, confirmedAt: range(period) },
      select: { id: true },
    }),
  ]);
  const ids = [...new Set([...txOrders.map((t) => t.orderId!), ...codOrders.map((o) => o.id), ...handOrders.map((o) => o.id)])];
  const recognized = await recognitionFor(ids);
  return [...recognized.values()].filter((s) => inPeriod(s.at, period));
}

/** Reversals of counted sales during the period. */
export async function storeReversalsInPeriod(period: Period): Promise<StoreReversal[]> {
  const [cancelled, refunds, returnedHistory] = await Promise.all([
    db.order.findMany({
      where: { businessUnit: "store", status: "cancelled", confirmedAt: { not: null }, cancelledAt: range(period) },
      select: { id: true, cancelledAt: true },
    }),
    db.returnRequest.findMany({
      where: { status: { in: ["refunded", "closed"] }, refundedAt: range(period) },
      select: { id: true, orderId: true, refundedAt: true, refundAmount: true, order: { select: { status: true } } },
    }),
    db.orderStatusHistory.findMany({
      where: { toStatus: "returned", createdAt: range(period), order: { businessUnit: "store", status: "returned", returnRequests: { none: {} } } },
      select: { orderId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const recognized = await recognitionFor([...new Set([...cancelled.map((o) => o.id), ...refunds.map((r) => r.orderId), ...returnedHistory.map((h) => h.orderId)])]);
  const out: StoreReversal[] = [];
  for (const o of cancelled) {
    const sale = recognized.get(o.id);
    // Only a sale that was counted; the reversal is never dated before its sale.
    if (sale) out.push({ key: `c-${o.id}`, orderId: o.id, kind: "cancelled", at: sale.at > o.cancelledAt! ? sale.at : o.cancelledAt!, amount: sale.amount, whole: true });
  }
  const seenReturned = new Set<string>();
  for (const h of returnedHistory) {
    if (seenReturned.has(h.orderId)) continue;
    seenReturned.add(h.orderId);
    const sale = recognized.get(h.orderId);
    if (sale) out.push({ key: `r-${h.orderId}`, orderId: h.orderId, kind: "returned", at: h.createdAt, amount: sale.amount, whole: true });
  }
  for (const r of refunds) {
    if (!recognized.get(r.orderId)) continue;
    out.push({ key: `rr-${r.id}`, orderId: r.orderId, kind: "return", at: r.refundedAt!, amount: r2(num(r.refundAmount)), returnRequestId: r.id, whole: r.order.status === "returned" });
  }
  return out;
}

/** Cost of the pieces of these orders: at sale (sold + later returned allocations) or what came back (returned allocations). */
async function orderCosts(orderIds: string[], which: "sale" | "back") {
  const cost = new Map<string, number>();
  if (orderIds.length === 0) return cost;
  const items = await db.orderItem.findMany({
    where: { orderId: { in: orderIds } },
    select: {
      orderId: true,
      fulfillmentLine: { select: { id: true } },
      allocations: { where: { status: { in: which === "sale" ? ["sold", "returned"] : ["returned"] } }, select: { quantity: true, unitCost: true } },
    },
  });
  const withAllocations = new Set<string>();
  const anyAllocation = await db.orderInventoryAllocation.findMany({ where: { orderId: { in: orderIds }, status: { in: ["sold", "returned"] } }, select: { orderId: true }, distinct: ["orderId"] });
  for (const a of anyAllocation) withAllocations.add(a.orderId);
  for (const item of items) {
    if (item.fulfillmentLine) continue; // a portal shop's piece: its cost is the shop's due
    const c = item.allocations.reduce((s, a) => s + a.quantity * num(a.unitCost), 0);
    cost.set(item.orderId, r2((cost.get(item.orderId) ?? 0) + c));
  }
  // Older orders sold before allocations existed: their stock movements.
  const legacy = orderIds.filter((id) => !withAllocations.has(id));
  if (legacy.length) {
    const moves = await db.inventoryMovement.findMany({
      where: { referenceType: { in: ["order", "Order"] }, referenceId: { in: legacy }, type: which === "sale" ? "sale" : "return" },
      select: { referenceId: true, quantityChange: true, unitCost: true },
    });
    for (const m of moves) {
      if (!m.referenceId) continue;
      cost.set(m.referenceId, r2((cost.get(m.referenceId) ?? 0) + Math.abs(m.quantityChange) * num(m.unitCost)));
    }
  }
  return cost;
}

/** What we owe portal shops for these orders (a shop that turned the order down is owed nothing). */
async function shopDueOf(orderIds: string[]) {
  const due = new Map<string, number>();
  if (orderIds.length === 0) return due;
  const rows = await db.supplierFulfillment.findMany({
    where: {
      orderId: { in: orderIds },
      status: { not: "rejected" },
      NOT: { status: "cancelled", order: { status: { notIn: ["cancelled", "returned"] } } },
    },
    select: { orderId: true, supplierTotal: true },
  });
  for (const r of rows) due.set(r.orderId, r2((due.get(r.orderId) ?? 0) + num(r.supplierTotal)));
  return due;
}

export type StorePnl = Awaited<ReturnType<typeof storePnlForPeriod>>;

/** The store's profit and loss of a period, on a collection basis (see the top of this file). */
export async function storePnlForPeriod(period: Period) {
  const [sales, reversals] = await Promise.all([storeSalesInPeriod(period), storeReversalsInPeriod(period)]);
  const saleIds = sales.map((s) => s.orderId);
  const wholeBackIds = reversals.filter((r) => r.whole && r.kind !== "return").map((r) => r.orderId);
  const wholeReturnRequestIds = reversals.filter((r) => r.kind === "return" && r.whole).map((r) => r.orderId);
  const partial = reversals.filter((r) => r.kind === "return" && !r.whole);

  const [saleCost, backCost, saleDue, backDue, partialMoves, partialRequests, saleOrders, uncollected, failedTrips, returnPickupFees] = await Promise.all([
    orderCosts(saleIds, "sale"),
    orderCosts([...wholeBackIds, ...wholeReturnRequestIds], "back"),
    shopDueOf(saleIds),
    shopDueOf([...wholeBackIds, ...wholeReturnRequestIds]),
    partial.length
      ? db.inventoryMovement.findMany({ where: { referenceType: "ReturnRequest", referenceId: { in: partial.map((p) => p.returnRequestId!) }, type: "return" }, select: { referenceId: true, quantityChange: true, unitCost: true } })
      : Promise.resolve([]),
    partial.length ? db.returnRequest.findMany({ where: { id: { in: partial.map((p) => p.returnRequestId!) } }, select: { id: true, supplierDeduction: true } }) : Promise.resolve([]),
    saleIds.length
      ? db.order.findMany({
          where: { id: { in: saleIds } },
          select: { id: true, shippingFee: true, discountTotal: true, courierShippingCost: true, paymentMethod: true, items: { select: { vatAmount: true } }, paymentTransactions: { where: { status: "paid" }, take: 1, select: { provider: true } } },
        })
      : Promise.resolve([]),
    // Cash-on-delivery sales confirmed in the period and not collected yet: shown apart, not revenue.
    db.order.aggregate({
      where: {
        businessUnit: "store",
        paymentMethod: "cod",
        confirmedAt: { not: null, ...range(period) },
        status: { notIn: ["pending", "cancelled", "returned"] },
        OR: [{ codStatus: null }, { codStatus: "pending" }],
      },
      _sum: { total: true },
      _count: { _all: true },
    }),
    // A courier trip for an order that was cancelled before its money came in: the trip still cost us.
    db.order.findMany({
      where: { businessUnit: "store", status: "cancelled", cancelledAt: range(period), courierShippingCost: { gt: 0 } },
      select: { id: true, courierShippingCost: true },
    }),
    db.returnRequest
      .aggregate({ where: { pickupFee: { gt: 0 }, pickedFromCustomerAt: { not: null, ...range(period) } }, _sum: { pickupFee: true } })
      .then((r) => num(r._sum.pickupFee))
      .catch(() => 0),
  ]);

  // Shipping the customer paid is not product revenue: it pays the courier. It is kept apart so only the part
  // of the delivery we carry ourselves (courier cost above what she paid, or free shipping) is a cost.
  const shippingOfOrder = new Map<string, number>(saleOrders.map((o) => [o.id, num(o.shippingFee)]));
  const [reversalOrdersShipping, returnShipping] = await Promise.all([
    db.order.findMany({ where: { id: { in: reversals.filter((r) => r.kind !== "return").map((r) => r.orderId) } }, select: { id: true, shippingFee: true } }),
    db.returnRequest.findMany({ where: { id: { in: reversals.filter((r) => r.kind === "return").map((r) => r.returnRequestId!) } }, select: { id: true, shippingRefund: true } }),
  ]);
  const reversalShippingOf = new Map<string, number>([
    ...reversalOrdersShipping.map((o) => [o.id, num(o.shippingFee)] as [string, number]),
    ...returnShipping.map((r) => [r.id, num(r.shippingRefund)] as [string, number]),
  ]);
  const shippingInSales = r2(sales.reduce((t, x) => t + Math.min(x.amount, shippingOfOrder.get(x.orderId) ?? 0), 0));
  const shippingInReversals = r2(
    reversals.reduce((t, x) => t + Math.min(x.amount, reversalShippingOf.get(x.kind === "return" ? x.returnRequestId! : x.orderId) ?? 0), 0),
  );

  const saleIdSet = new Set(saleIds);
  const reversalOrderIds = new Set(reversals.map((r) => r.orderId));
  const grossSales = r2(sales.reduce((s, x) => s + x.amount, 0));
  const returnsTotal = r2(reversals.reduce((s, x) => s + x.amount, 0));
  const partialCost = partialMoves.reduce((s, m) => s + Math.abs(m.quantityChange) * num(m.unitCost), 0);
  const cogs = r2([...saleCost.values()].reduce((s, v) => s + v, 0) - [...backCost.values()].reduce((s, v) => s + v, 0) - partialCost);
  const shopDue = r2(
    [...saleDue.values()].reduce((s, v) => s + v, 0) -
      [...backDue.values()].reduce((s, v) => s + v, 0) -
      partialRequests.reduce((s, r) => s + num(r.supplierDeduction), 0),
  );
  // Our couriers' fee for counted sales, failed trips (cancelled, never counted), and return pickups.
  const failedTripCost = failedTrips.filter((o) => !saleIdSet.has(o.id) && !reversalOrderIds.has(o.id)).reduce((s, o) => s + num(o.courierShippingCost), 0);
  const deliveryCost = r2(saleOrders.reduce((s, o) => s + num(o.courierShippingCost), 0) + failedTripCost + returnPickupFees);

  const shippingCharged = r2(shippingInSales - shippingInReversals);
  return {
    sales,
    reversals,
    saleOrders,
    /** everything the customers paid, products + shipping, less reversals */
    totalSales: r2(grossSales - returnsTotal),
    /** products only (shipping kept apart) */
    grossSales: r2(grossSales - shippingInSales),
    returnsTotal: r2(returnsTotal - shippingInReversals),
    netSales: r2(grossSales - shippingInSales - (returnsTotal - shippingInReversals)),
    /** shipping the customers paid (less shipping refunded) */
    shippingCharged,
    /** shipping result: what customers paid for shipping − what the couriers cost us (negative = a cost we carry) */
    shippingResult: r2(shippingCharged - deliveryCost),
    cogs,
    shopDue,
    deliveryCost,
    vatCollected: r2(saleOrders.reduce((s, o) => s + o.items.reduce((t, i) => t + num(i.vatAmount), 0), 0)),
    discounts: r2(saleOrders.reduce((s, o) => s + num(o.discountTotal), 0)),
    collectedCash: r2(sales.reduce((s, x) => s + x.collectedCash, 0)),
    collectedOnline: r2(sales.reduce((s, x) => s + x.collectedOnline, 0)),
    uncollectedCash: r2(num(uncollected._sum.total)),
    uncollectedOrders: uncollected._count._all,
  };
}

/**
 * Paymob check for a period: every successful Paymob payment and every refund sent back through Paymob,
 * from the site's own records — compare these with the Paymob dashboard for the same days.
 */
export async function paymobCheckForPeriod(period: Period) {
  const [paid, orderRefunds, returnRefunds] = await Promise.all([
    db.paymentTransaction.findMany({
      where: { status: "paid", provider: "paymob", OR: [{ paidAt: range(period) }, { paidAt: null, createdAt: range(period) }] },
      select: { amount: true, purpose: true, orderId: true },
    }),
    db.order.findMany({
      where: { refundMethod: "original", refundStatus: "done", refundedAt: range(period) },
      select: { refundAmount: true },
    }),
    db.returnRequest.findMany({
      where: { refundMethod: "original", status: { in: ["refunded", "closed"] }, refundedAt: range(period) },
      select: { refundAmount: true },
    }),
  ]);
  const isStore = (p: { purpose: string; orderId: string | null }) => STORE_PURPOSES.includes(p.purpose) || Boolean(p.orderId);
  const sum = (rows: Array<{ amount: unknown }>) => r2(rows.reduce((s, r) => s + num(r.amount), 0));
  const store = paid.filter(isStore);
  const topups = paid.filter((p) => !isStore(p) && p.purpose === "wallet_topup");
  const gym = paid.filter((p) => !isStore(p) && p.purpose !== "wallet_topup");
  const refunds = r2(orderRefunds.reduce((s, r) => s + num(r.refundAmount), 0) + returnRefunds.reduce((s, r) => s + num(r.refundAmount), 0));
  const total = sum(paid);
  return {
    paidCount: paid.length,
    paidTotal: total,
    store: sum(store),
    gym: sum(gym),
    walletTopups: sum(topups),
    refunds,
    refundsCount: orderRefunds.length + returnRefunds.length,
    net: r2(total - refunds),
  };
}
