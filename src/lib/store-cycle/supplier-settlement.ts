import { db } from "@/lib/db";
import { documentNumber, round2, toNumber } from "@/lib/store-cycle/money";

/**
 * Shop statements. A statement takes every delivered, not yet settled fulfilment of the shop up to
 * the period end, minus returned pieces, minus returns of goods that were already settled earlier.
 */

export type SettlementPreview = {
  supplierId: string;
  periodFrom: Date;
  periodTo: Date;
  fulfillmentIds: string[];
  returnIds: string[];
  salesTotal: number;
  supplierDue: number;
  commissionTotal: number;
  returnsDeduction: number;
  netPayable: number;
  orders: Array<{ id: string; orderNumber: string; deliveredAt: Date | null; pieces: number; returned: number; supplierAmount: number; salesAmount: number }>;
};

export async function previewSettlement(supplierId: string, periodFrom: Date, periodTo: Date): Promise<SettlementPreview> {
  const fulfillments = await db.supplierFulfillment.findMany({
    where: {
      supplierId,
      settlementId: null,
      status: { in: ["delivered", "returned"] },
      deliveredAt: { lte: periodTo },
    },
    orderBy: { deliveredAt: "asc" },
    select: {
      id: true,
      orderId: true,
      deliveredAt: true,
      lines: { select: { quantity: true, returnedQuantity: true, unitPrice: true, unitSupplierAmount: true } },
    },
  });

  // Returns of goods that were in an earlier, already settled statement.
  const lateReturns = await db.returnRequest.findMany({
    where: {
      status: { in: ["received", "refunded", "closed"] },
      chargeSupplier: true,
      deductedInSettlementId: null,
      supplierDeduction: { gt: 0 },
      order: { supplierFulfillments: { some: { supplierId, settlementId: { not: null } } } },
    },
    select: { id: true, supplierDeduction: true },
  });

  let salesTotal = 0;
  let supplierDue = 0;
  const orders = fulfillments.map((f: (typeof fulfillments)[number]) => {
    let pieces = 0;
    let returned = 0;
    let supplierAmount = 0;
    let salesAmount = 0;
    for (const line of f.lines) {
      const kept = Math.max(0, line.quantity - line.returnedQuantity);
      pieces += line.quantity;
      returned += line.returnedQuantity;
      supplierAmount += kept * toNumber(line.unitSupplierAmount);
      salesAmount += kept * toNumber(line.unitPrice);
    }
    salesTotal += salesAmount;
    supplierDue += supplierAmount;
    return {
      id: f.id,
      orderNumber: `ORD-${f.orderId.slice(-8).toUpperCase()}`,
      deliveredAt: f.deliveredAt,
      pieces,
      returned,
      supplierAmount: round2(supplierAmount),
      salesAmount: round2(salesAmount),
    };
  });
  const returnsDeduction = round2(lateReturns.reduce((s: number, r: { supplierDeduction: unknown }) => s + toNumber(r.supplierDeduction as never), 0));
  salesTotal = round2(salesTotal);
  supplierDue = round2(supplierDue);
  return {
    supplierId,
    periodFrom,
    periodTo,
    fulfillmentIds: fulfillments.map((f: { id: string }) => f.id),
    returnIds: lateReturns.map((r: { id: string }) => r.id),
    salesTotal,
    supplierDue,
    commissionTotal: round2(salesTotal - supplierDue),
    returnsDeduction,
    netPayable: round2(supplierDue - returnsDeduction),
    orders,
  };
}

/** Creates a draft statement from the preview, claiming its fulfilments so they are never paid twice. */
export async function createSettlement(input: { supplierId: string; periodFrom: Date; periodTo: Date; adjustments?: number; notes?: string | null; userId: string | null }) {
  const preview = await previewSettlement(input.supplierId, input.periodFrom, input.periodTo);
  if (preview.fulfillmentIds.length === 0 && preview.returnIds.length === 0) {
    throw new Error("مفيش طلبات متسلّمة ومش متسوّية للمحل ده في الفترة دي");
  }
  const adjustments = round2(Number(input.adjustments ?? 0));
  return db.$transaction(async (tx) => {
    const count = await tx.supplierSettlement.count();
    const settlement = await tx.supplierSettlement.create({
      data: {
        number: documentNumber("ST", count + 1),
        supplierId: input.supplierId,
        periodFrom: input.periodFrom,
        periodTo: input.periodTo,
        salesTotal: preview.salesTotal,
        supplierDue: preview.supplierDue,
        commissionTotal: preview.commissionTotal,
        returnsDeduction: preview.returnsDeduction,
        adjustments,
        netPayable: round2(preview.netPayable + adjustments),
        notes: input.notes?.slice(0, 2000) || null,
        createdByUserId: input.userId,
      },
    });
    const claimed = await tx.supplierFulfillment.updateMany({
      where: { id: { in: preview.fulfillmentIds }, settlementId: null },
      data: { settlementId: settlement.id },
    });
    if (claimed.count !== preview.fulfillmentIds.length) throw new Error("فيه طلبات اتسوّت في كشف تاني من شوية، أعيدي المحاولة");
    if (preview.returnIds.length) {
      await tx.returnRequest.updateMany({ where: { id: { in: preview.returnIds }, deductedInSettlementId: null }, data: { deductedInSettlementId: settlement.id } });
    }
    return settlement;
  });
}

/** Draft → issued (the shop can see it) → paid. Void frees its orders for a new statement. */
export async function moveSettlement(id: string, action: "issue" | "pay" | "void", payment?: { amount?: number; reference?: string | null }) {
  const row = await db.supplierSettlement.findUnique({ where: { id } });
  if (!row) throw new Error("الكشف مش موجود");
  if (action === "issue") {
    if (row.status !== "draft") throw new Error("الكشف ده مش مسودة");
    return db.supplierSettlement.update({ where: { id }, data: { status: "issued", issuedAt: new Date() } });
  }
  if (action === "pay") {
    if (row.status !== "issued" && row.status !== "draft") throw new Error("الكشف ده اتدفع أو اتلغى");
    const amount = round2(Number(payment?.amount ?? toNumber(row.netPayable)));
    if (!(amount > 0)) throw new Error("اكتبي المبلغ المدفوع");
    return db.supplierSettlement.update({
      where: { id },
      data: {
        status: "paid",
        paidAmount: amount,
        paidAt: new Date(),
        issuedAt: row.issuedAt ?? new Date(),
        paymentReference: payment?.reference?.trim().slice(0, 120) || null,
      },
    });
  }
  if (row.status === "paid") throw new Error("كشف مدفوع مايتلغيش");
  return db.$transaction(async (tx) => {
    await tx.supplierFulfillment.updateMany({ where: { settlementId: id }, data: { settlementId: null } });
    await tx.returnRequest.updateMany({ where: { deductedInSettlementId: id }, data: { deductedInSettlementId: null } });
    return tx.supplierSettlement.update({ where: { id }, data: { status: "void" } });
  });
}
