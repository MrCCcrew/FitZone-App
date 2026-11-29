import { db } from "@/lib/db";
import { round2, toNumber } from "@/lib/store-cycle/money";

/**
 * Real profit of store orders in a period (by delivery date).
 * Revenue = item prices after the order discount, for pieces kept (returns taken off) + shipping charged.
 * Cost = what each kept piece cost us (shop amount for shop orders, sold cost otherwise)
 *      + what the courier really charged (from its statements) + refunds of shipping.
 */

export type ProfitRow = {
  key: string;
  label: string;
  orders: number;
  pieces: number;
  revenue: number;
  cost: number;
  courier: number;
  profit: number;
  margin: number;
};

export type ProfitReport = {
  from: string;
  to: string;
  totals: ProfitRow & { shippingCharged: number; refunds: number; courierCostMissing: number };
  byOrder: Array<ProfitRow & { orderId: string; deliveredAt: string | null; courierKnown: boolean }>;
  byProduct: ProfitRow[];
  bySupplier: ProfitRow[];
};

function emptyRow(key: string, label: string): ProfitRow {
  return { key, label, orders: 0, pieces: 0, revenue: 0, cost: 0, courier: 0, profit: 0, margin: 0 };
}

function finish(row: ProfitRow): ProfitRow {
  row.revenue = round2(row.revenue);
  row.cost = round2(row.cost);
  row.courier = round2(row.courier);
  row.profit = round2(row.revenue - row.cost - row.courier);
  row.margin = row.revenue > 0 ? round2((row.profit / row.revenue) * 100) : 0;
  return row;
}

export async function buildProfitReport(from: Date, to: Date): Promise<ProfitReport> {
  const orders = await db.order.findMany({
    where: { businessUnit: "store", deliveredAt: { gte: from, lte: to }, status: { in: ["delivered", "returned"] } },
    orderBy: { deliveredAt: "asc" },
    take: 5000,
    select: {
      id: true,
      subtotal: true,
      discountTotal: true,
      shippingFee: true,
      deliveredAt: true,
      isClubPickup: true,
      courierShippingCost: true,
      courierCodFee: true,
      items: {
        select: {
          id: true,
          productId: true,
          quantity: true,
          price: true,
          costPrice: true,
          product: { select: { name: true, supplier: { select: { id: true, name: true } } } },
          fulfillmentLine: { select: { unitSupplierAmount: true } },
          allocations: { where: { status: { in: ["sold", "returned"] } }, select: { quantity: true, unitCost: true } },
          returnItems: { where: { returnRequest: { status: { in: ["received", "refunded", "closed"] } } }, select: { quantity: true } },
        },
      },
      returnRequests: { where: { status: { in: ["refunded", "closed"] } }, select: { shippingRefund: true } },
    },
  });

  const products = new Map<string, ProfitRow>();
  const suppliers = new Map<string, ProfitRow>();
  const byOrder: ProfitReport["byOrder"] = [];
  const totals = { ...emptyRow("all", "الإجمالي"), shippingCharged: 0, refunds: 0, courierCostMissing: 0 };

  for (const order of orders) {
    const gross = order.items.reduce((s: number, i: { price: number; quantity: number }) => s + i.price * i.quantity, 0);
    const discountRatio = gross > 0 ? Math.min(1, Math.max(0, order.discountTotal / gross)) : 0;
    const shippingRefund = order.returnRequests.reduce((s: number, r: { shippingRefund: unknown }) => s + toNumber(r.shippingRefund as never), 0);
    const courierKnown = order.isClubPickup || order.courierShippingCost !== null;
    const courier = toNumber(order.courierShippingCost) + toNumber(order.courierCodFee);
    const row = { ...emptyRow(order.id, `ORD-${order.id.slice(-8).toUpperCase()}`), orderId: order.id, deliveredAt: order.deliveredAt?.toISOString() ?? null, courierKnown };
    row.orders = 1;

    for (const item of order.items) {
      const returned = item.returnItems.reduce((s: number, r: { quantity: number }) => s + r.quantity, 0);
      const kept = Math.max(0, item.quantity - returned);
      const revenue = kept * item.price * (1 - discountRatio);
      const allocQty = item.allocations.reduce((s: number, a: { quantity: number }) => s + a.quantity, 0);
      const allocCost = item.allocations.reduce((s: number, a: { quantity: number; unitCost: unknown }) => s + a.quantity * toNumber(a.unitCost as never), 0);
      const unitCost = item.fulfillmentLine
        ? toNumber(item.fulfillmentLine.unitSupplierAmount)
        : allocQty > 0
          ? allocCost / allocQty
          : Number(item.costPrice ?? 0);
      const cost = kept * unitCost;
      row.pieces += kept;
      row.revenue += revenue;
      row.cost += cost;

      const p = products.get(item.productId) ?? emptyRow(item.productId, item.product.name);
      p.orders += 1;
      p.pieces += kept;
      p.revenue += revenue;
      p.cost += cost;
      products.set(item.productId, p);

      const supplierKey = item.product.supplier?.id ?? "club";
      const s = suppliers.get(supplierKey) ?? emptyRow(supplierKey, item.product.supplier?.name ?? "مخزون النادي");
      s.pieces += kept;
      s.revenue += revenue;
      s.cost += cost;
      suppliers.set(supplierKey, s);
    }
    for (const key of new Set(order.items.map((i: { product: { supplier: { id: string } | null } }) => i.product.supplier?.id ?? "club"))) {
      const s = suppliers.get(key as string);
      if (s) s.orders += 1;
    }

    row.revenue += order.shippingFee - shippingRefund;
    row.courier = courier;
    totals.shippingCharged += order.shippingFee - shippingRefund;
    totals.refunds += shippingRefund;
    if (!courierKnown) totals.courierCostMissing += 1;
    finish(row);
    byOrder.push(row);

    totals.orders += 1;
    totals.pieces += row.pieces;
    totals.revenue += row.revenue;
    totals.cost += row.cost;
    totals.courier += row.courier;
  }

  finish(totals);
  totals.shippingCharged = round2(totals.shippingCharged);
  totals.refunds = round2(totals.refunds);
  const sort = (rows: ProfitRow[]) => rows.map(finish).sort((a, b) => b.profit - a.profit);
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    totals,
    byOrder: byOrder.sort((a, b) => a.profit - b.profit),
    byProduct: sort([...products.values()]),
    bySupplier: sort([...suppliers.values()]),
  };
}
