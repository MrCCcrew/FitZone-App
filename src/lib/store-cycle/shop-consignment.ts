import { db } from "@/lib/db";

/**
 * Old "consignment" (أمانات) records of a shop that now sells from its own portal.
 * The goods never sat in the gym: the shop sends each order itself and is paid through its order
 * statements. These lots are therefore not stock of ours — they are closed as "returned to the shop"
 * (no money moves: receiving consignment never posted any journal).
 */

export type ShopConsignmentState = {
  openLots: number;
  units: number;
  reservedUnits: number;
  /** Past orders where this shop was owed twice (consignment ledger + order statement). */
  doubleOrders: Array<{ orderId: string; orderNumber: string; consignment: number; statement: number }>;
};

export async function shopConsignmentState(supplierIds: string[]): Promise<Map<string, ShopConsignmentState>> {
  const out = new Map<string, ShopConsignmentState>();
  if (supplierIds.length === 0) return out;
  const [lots, liabilities] = await Promise.all([
    db.consignmentLot.findMany({
      where: { supplierId: { in: supplierIds }, status: "open" },
      select: { supplierId: true, quantityAvailable: true, quantityReserved: true },
    }),
    db.consignmentSupplierLiability.findMany({
      where: { supplierId: { in: supplierIds }, status: { not: "reversed" } },
      select: { supplierId: true, orderId: true, grossAmount: true, reversedAmount: true },
    }),
  ]);
  for (const id of supplierIds) out.set(id, { openLots: 0, units: 0, reservedUnits: 0, doubleOrders: [] });
  for (const lot of lots) {
    const s = out.get(lot.supplierId)!;
    s.openLots += 1;
    s.units += lot.quantityAvailable;
    s.reservedUnits += lot.quantityReserved;
  }
  if (liabilities.length) {
    const fulfillments = await db.supplierFulfillment.findMany({
      where: {
        orderId: { in: [...new Set(liabilities.map((l) => l.orderId))] },
        status: { notIn: ["rejected", "cancelled"] },
      },
      select: { supplierId: true, orderId: true, supplierTotal: true },
    });
    const byKey = new Map(fulfillments.map((f) => [`${f.supplierId}:${f.orderId}`, Number(f.supplierTotal ?? 0)]));
    const sums = new Map<string, number>();
    for (const l of liabilities) {
      const key = `${l.supplierId}:${l.orderId}`;
      if (!byKey.has(key)) continue;
      sums.set(key, (sums.get(key) ?? 0) + Number(l.grossAmount) - Number(l.reversedAmount));
    }
    for (const [key, consignment] of sums) {
      const [supplierId, orderId] = key.split(":");
      out.get(supplierId)?.doubleOrders.push({
        orderId,
        orderNumber: `ORD-${orderId.slice(-8).toUpperCase()}`,
        consignment: Math.round(consignment * 100) / 100,
        statement: byKey.get(key) ?? 0,
      });
    }
  }
  return out;
}

/** Closes the shop's open consignment lots ("the goods are at the shop"). Lots held by a pending order stay. */
export async function closeShopConsignment(supplierId: string, userId: string | null) {
  const supplier = await db.supplier.findUnique({ where: { id: supplierId }, select: { id: true, portalEnabled: true } });
  if (!supplier) throw new Error("المحل مش موجود");
  if (!supplier.portalEnabled) throw new Error("فعّل بوابة المحل الأول: المحل هو اللي هيبيع البضاعة دي من عنده.");
  const lots = await db.consignmentLot.findMany({
    where: { supplierId, status: "open" },
    select: { id: true, productId: true, variantId: true, quantityAvailable: true, quantityReserved: true, quantityReturned: true, unitCost: true },
  });
  let closed = 0;
  let units = 0;
  let skipped = 0;
  for (const lot of lots) {
    if (lot.quantityReserved > 0) {
      skipped += 1;
      continue;
    }
    await db.$transaction(async (tx) => {
      const updated = await tx.consignmentLot.updateMany({
        where: { id: lot.id, status: "open", quantityAvailable: lot.quantityAvailable, quantityReserved: 0 },
        data: { status: "returned", quantityAvailable: 0, quantityReturned: { increment: lot.quantityAvailable } },
      });
      if (updated.count !== 1) return;
      if (lot.quantityAvailable > 0) {
        await tx.consignmentMovement.create({
          data: {
            lotId: lot.id,
            supplierId,
            productId: lot.productId,
            variantId: lot.variantId,
            type: "RETURN_TO_SUPPLIER",
            quantityChange: -lot.quantityAvailable,
            quantityBefore: lot.quantityAvailable,
            quantityAfter: 0,
            unitCost: lot.unitCost,
            reason: "البضاعة عند المحل — المحل بيبيع من بوابته ويتحاسب من كشف الطلبات",
            actorUserId: userId,
          },
        });
      }
      closed += 1;
      units += lot.quantityAvailable;
    });
  }
  return { closed, units, skipped };
}
