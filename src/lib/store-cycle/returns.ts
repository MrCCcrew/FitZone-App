import { db } from "@/lib/db";
import { documentNumber, round2, toNumber } from "@/lib/store-cycle/money";

/**
 * Returns and refunds.
 * requested → approved → received (goods back: stock and shop amounts adjusted) → refunded → closed,
 * or requested → rejected. A return of the whole order uses the existing full-order return
 * (stock, consignment and accounting), so nothing is restored twice.
 */

export const RETURN_WINDOW_DAYS = 14;

export const RETURN_REASONS = ["wrong_size", "damaged", "not_as_described", "wrong_item", "changed_mind", "other"] as const;

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

const GL = { CASH: "1020", PAYMOB_CLEARING: "1030", WALLET_LIABILITY: "2020", INVENTORY_ASSET: "1010", SALES_REVENUE: "4010", COGS: "5010" };

function paymentAccount(method: string | null | undefined) {
  return String(method ?? "").toLowerCase() === "cod" ? GL.CASH : GL.PAYMOB_CLEARING;
}

export class ReturnError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Pieces of each order line that are not already in an open or finished return. */
export async function returnableQuantities(orderId: string, excludeReturnId?: string) {
  const items = await db.orderItem.findMany({ where: { orderId }, select: { id: true, quantity: true, price: true, productId: true } });
  const taken = await db.returnItem.findMany({
    where: {
      orderItem: { orderId },
      returnRequest: { status: { notIn: ["rejected"] }, ...(excludeReturnId ? { id: { not: excludeReturnId } } : {}) },
    },
    select: { orderItemId: true, quantity: true },
  });
  const used = new Map<string, number>();
  for (const row of taken) used.set(row.orderItemId, (used.get(row.orderItemId) ?? 0) + row.quantity);
  return items.map((item: { id: string; quantity: number; price: number; productId: string }) => ({
    orderItemId: item.id,
    productId: item.productId,
    unitPrice: item.price,
    purchased: item.quantity,
    available: Math.max(0, item.quantity - (used.get(item.id) ?? 0)),
  }));
}

export async function createReturnRequest(input: {
  orderId: string;
  userId: string | null;
  byAdmin?: boolean;
  items: Array<{ orderItemId: string; quantity: number }>;
  reason: string;
  note?: string | null;
}) {
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    select: { id: true, userId: true, status: true, deliveredAt: true, businessUnit: true },
  });
  if (!order || (!input.byAdmin && order.userId !== input.userId)) throw new ReturnError("الطلب مش موجود", 404);
  if (order.status !== "delivered") throw new ReturnError("ممكن ترجعي الطلب بعد ما يوصلك بس");
  if (!input.byAdmin && order.deliveredAt && Date.now() - order.deliveredAt.getTime() > RETURN_WINDOW_DAYS * 86400000) {
    throw new ReturnError(`مدة الإرجاع ${RETURN_WINDOW_DAYS} يوم من الاستلام وخلصت`);
  }
  const reason = String(input.reason ?? "").trim();
  if (!reason) throw new ReturnError("اختاري سبب الإرجاع");

  const available = new Map((await returnableQuantities(order.id)).map((row) => [row.orderItemId, row]));
  const items = input.items
    .map((item) => ({ orderItemId: item.orderItemId, quantity: Math.floor(Number(item.quantity) || 0) }))
    .filter((item) => item.quantity > 0);
  if (items.length === 0) throw new ReturnError("اختاري المنتجات اللي عايزة ترجعيها");
  for (const item of items) {
    const row = available.get(item.orderItemId);
    if (!row) throw new ReturnError("منتج مش من الطلب ده");
    if (item.quantity > row.available) throw new ReturnError("الكمية أكبر من المتاح للإرجاع");
  }

  const count = await db.returnRequest.count();
  const created = await db.returnRequest.create({
    data: {
      number: documentNumber("RT", count + 1),
      orderId: order.id,
      userId: order.userId,
      reason: reason.slice(0, 120),
      customerNote: input.note?.trim().slice(0, 2000) || null,
      refundAmount: round2(items.reduce((sum, item) => sum + item.quantity * Number(available.get(item.orderItemId)!.unitPrice), 0)),
      items: {
        create: items.map((item) => ({
          orderItemId: item.orderItemId,
          quantity: item.quantity,
          unitPrice: round2(Number(available.get(item.orderItemId)!.unitPrice)),
        })),
      },
    },
    include: { items: true },
  });
  const { raiseStaffAlert, orderRef } = await import("@/lib/store-cycle/staff-alerts");
  await raiseStaffAlert({
    kind: "return_requested",
    features: ["store-ops-returns"],
    title: `↩️ طلب إرجاع ${created.number} (${orderRef(order.id)})`,
    body: `${input.byAdmin ? "اتسجل من الإدارة" : "من العميلة"} — قيمة ${toNumber(created.refundAmount)} ج. وافق أو ارفض، واختار المرتجع يرجع إزاي.`,
    orderId: order.id,
    returnId: created.id,
    dedupeKey: `return_requested:${created.id}`,
    url: "/admin?section=store-ops&tab=returns",
  });
  return created;
}

async function loadReturn(id: string) {
  const row = await db.returnRequest.findUnique({
    where: { id },
    include: {
      items: { include: { orderItem: { select: { id: true, quantity: true, productId: true, price: true } } } },
      order: { select: { id: true, total: true, status: true, paymentMethod: true, userId: true, inventoryDeducted: true, items: { select: { id: true, quantity: true } } } },
    },
  });
  if (!row) throw new ReturnError("طلب الإرجاع مش موجود", 404);
  return row;
}

export async function approveReturn(id: string, userId: string | null, note?: string | null) {
  const updated = await db.returnRequest.updateMany({
    where: { id, status: "requested" },
    data: { status: "approved", approvedAt: new Date(), handledById: userId, adminNote: note?.trim().slice(0, 2000) || undefined },
  });
  if (updated.count !== 1) throw new ReturnError("طلب الإرجاع مش في حالة تسمح بالموافقة", 409);
  await notifyCustomer(id, "اتوافق على طلب الإرجاع", (n) => `اتوافق على طلب الإرجاع ${n}. هنكلمك نتفق على استلام المنتج.`);
  const { resolveStaffAlerts } = await import("@/lib/store-cycle/staff-alerts");
  await resolveStaffAlerts({ returnId: id, kinds: ["return_requested"] }, userId);
}

/** Tell the customer how her return is going (on her account notifications). Never throws. */
async function notifyCustomer(id: string, title: string, body: (number: string) => string, type = "info") {
  try {
    const row = await db.returnRequest.findUnique({ where: { id }, select: { number: true, userId: true } });
    if (!row?.userId) return;
    await db.notification.create({ data: { userId: row.userId, title, body: body(row.number), type } });
  } catch {
    /* best effort */
  }
}

/**
 * Who brings the goods back: our courier collects them from the customer (pickupCompanyId = his company),
 * or she drops them off at the gym (courierId null). Only while the return is approved and not yet received.
 */
export async function assignReturnPickup(id: string, courierId: string | null, userId: string | null) {
  const row = await db.returnRequest.findUnique({ where: { id }, select: { id: true, number: true, status: true, pickedFromCustomerAt: true, pickupCompanyId: true, orderId: true } });
  if (!row) throw new ReturnError("طلب الإرجاع مش موجود", 404);
  if (row.status !== "approved") throw new ReturnError("لازم توافق على المرتجع الأول", 409);
  if (row.pickedFromCustomerAt) throw new ReturnError("المندوب استلم المرتجع خلاص", 409);
  if (!courierId) {
    await db.returnRequest.update({ where: { id }, data: { pickupBy: "dropoff", pickupCompanyId: null, pickupAssignedAt: null, pickupFee: 0, handledById: userId } });
    await notifyCustomer(id, "تسليم المرتجع", (n) => `من فضلك سلّمي منتجات المرتجع ${n} في الجيم.`);
    return;
  }
  const courier = await db.courier.findUnique({ where: { id: courierId }, select: { id: true, name: true, status: true, deliveryCompanyId: true } });
  if (!courier || courier.status !== "active") throw new ReturnError("المندوب مش متاح");
  const { courierFeeForOrder } = await import("@/lib/store-cycle/couriers");
  const feePerDelivery = await courierFeeForOrder(row.orderId);
  await db.returnRequest.update({
    where: { id },
    data: { pickupBy: "courier", pickupCompanyId: courier.deliveryCompanyId, pickupAssignedAt: new Date(), pickupFee: feePerDelivery, handledById: userId },
  });
  const { notifyCourier } = await import("@/lib/store-cycle/courier-dispatch");
  void notifyCourier(courier.id, "↩️ مرتجع تستلمه", `مرتجع ${row.number}: استلمه من العميلة ووصّله الجيم. التفاصيل في التطبيق.`, { type: "return", returnId: id });
  await notifyCustomer(id, "مندوب جاي ياخد المرتجع", (n) => `مندوب FitZone هييجي ياخد منتجات المرتجع ${n}.`);
}

/** The courier took the goods from the customer; the gym receives them from him. */
export async function courierCollectedReturn(id: string, courier: { name: string; deliveryCompanyId: string }) {
  const row = await db.returnRequest.findUnique({ where: { id }, select: { id: true, number: true, orderId: true, status: true, pickupCompanyId: true, pickedFromCustomerAt: true } });
  if (!row || row.pickupCompanyId !== courier.deliveryCompanyId) throw new ReturnError("المرتجع ده مش ليك", 404);
  if (row.status !== "approved") throw new ReturnError("المرتجع ده اتقفل", 409);
  if (row.pickedFromCustomerAt) return;
  await db.returnRequest.update({ where: { id }, data: { pickedFromCustomerAt: new Date() } });
  const { raiseStaffAlert } = await import("@/lib/store-cycle/staff-alerts");
  await raiseStaffAlert({
    kind: "return_picked",
    features: ["store-ops-returns"],
    severity: "info",
    title: `📦 ${courier.name} استلم المرتجع ${row.number} من العميلة`,
    body: "استلمه منه في الجيم، اتأكّد من المنتجات، ودوس «استلمنا» في شاشة المرتجعات.",
    orderId: row.orderId,
    returnId: row.id,
    dedupeKey: `return_picked:${row.id}`,
    url: "/admin?section=store-ops&tab=returns",
  });
}

/** Problem collecting a return (no answer, she changed her mind...). */
export async function courierReturnProblem(id: string, courier: { name: string; deliveryCompanyId: string }, reason: string) {
  const row = await db.returnRequest.findUnique({ where: { id }, select: { id: true, number: true, orderId: true, pickupCompanyId: true } });
  if (!row || row.pickupCompanyId !== courier.deliveryCompanyId) throw new ReturnError("المرتجع ده مش ليك", 404);
  const text = reason.trim().slice(0, 500);
  if (!text) throw new ReturnError("اكتب المشكلة");
  await db.returnRequest.update({ where: { id }, data: { adminNote: `مشكلة من المندوب ${courier.name}: ${text}` } });
  const { raiseStaffAlert } = await import("@/lib/store-cycle/staff-alerts");
  await raiseStaffAlert({
    kind: "return_pickup_problem",
    features: ["store-ops-returns"],
    severity: "urgent",
    title: `⚠️ مشكلة في استلام المرتجع ${row.number}`,
    body: `${courier.name}: ${text}`,
    orderId: row.orderId,
    returnId: row.id,
    url: "/admin?section=store-ops&tab=returns",
  });
}

export async function rejectReturn(id: string, userId: string | null, note: string) {
  if (!note?.trim()) throw new ReturnError("اكتب سبب الرفض");
  const updated = await db.returnRequest.updateMany({
    where: { id, status: { in: ["requested", "approved"] } },
    data: { status: "rejected", rejectedAt: new Date(), handledById: userId, adminNote: note.trim().slice(0, 2000) },
  });
  if (updated.count !== 1) throw new ReturnError("طلب الإرجاع مش في حالة تسمح بالرفض", 409);
  await notifyCustomer(id, "طلب الإرجاع اترفض", (n) => `طلب الإرجاع ${n} اترفض: ${note.trim()}`, "warning");
  const { resolveStaffAlerts } = await import("@/lib/store-cycle/staff-alerts");
  await resolveStaffAlerts({ returnId: id }, userId);
}

/** Is this return every piece of the order (and no other return touched it)? */
function isWholeOrder(row: Awaited<ReturnType<typeof loadReturn>>, otherReturned: Map<string, number>) {
  return row.order.items.every((item: { id: string; quantity: number }) => {
    const here = row.items.filter((i: { orderItemId: string }) => i.orderItemId === item.id).reduce((s: number, i: { quantity: number }) => s + i.quantity, 0);
    return here === item.quantity && (otherReturned.get(item.id) ?? 0) === 0;
  });
}

/**
 * Goods are back. Stock is restored (whole order: existing full-order return; part: owned stock of the
 * returned pieces), shop lines are marked returned, and a shop that was already paid for them is
 * charged on its next statement.
 */
export async function receiveReturn(id: string, userId: string | null, options: { restock: boolean; chargeSupplier: boolean }) {
  const row = await loadReturn(id);
  if (row.status !== "approved") throw new ReturnError("لازم توافقي على طلب الإرجاع الأول", 409);

  const others = await db.returnItem.findMany({
    where: { orderItem: { orderId: row.orderId }, returnRequest: { id: { not: id }, status: { in: ["received", "refunded", "closed"] } } },
    select: { orderItemId: true, quantity: true },
  });
  const otherReturned = new Map<string, number>();
  for (const o of others) otherReturned.set(o.orderItemId, (otherReturned.get(o.orderItemId) ?? 0) + o.quantity);
  const whole = isWholeOrder(row, otherReturned);

  await db.$transaction(async (tx: Tx) => {
    const claimed = await tx.returnRequest.updateMany({
      where: { id, status: "approved" },
      data: { status: "received", receivedAt: new Date(), handledById: userId, restock: options.restock, chargeSupplier: options.chargeSupplier },
    });
    if (claimed.count !== 1) throw new ReturnError("طلب الإرجاع اتغيّر من شوية", 409);

    if (options.restock && whole && row.order.inventoryDeducted) {
      await restoreWholeOrder(tx, row.orderId, row.order.total, row.order.paymentMethod, userId);
      await tx.returnItem.updateMany({ where: { returnId: id }, data: { restocked: true } });
    } else if (options.restock) {
      await restockPart(tx, id, row.orderId, row.items, userId);
    }

    // Shop lines: mark the returned pieces; charge the shop later if those pieces were already settled.
    let deduction = 0;
    for (const item of row.items) {
      const line = await tx.supplierFulfillmentLine.findUnique({
        where: { orderItemId: item.orderItemId },
        select: { id: true, quantity: true, returnedQuantity: true, unitSupplierAmount: true, fulfillment: { select: { id: true, settlementId: true } } },
      });
      if (!line) continue;
      const qty = Math.min(item.quantity, line.quantity - line.returnedQuantity);
      if (qty <= 0) continue;
      await tx.supplierFulfillmentLine.update({ where: { id: line.id }, data: { returnedQuantity: { increment: qty } } });
      if (options.chargeSupplier && line.fulfillment.settlementId) deduction += qty * toNumber(line.unitSupplierAmount);
    }
    if (deduction > 0) await tx.returnRequest.update({ where: { id }, data: { supplierDeduction: round2(deduction) } });
    if (whole) {
      await tx.supplierFulfillment.updateMany({ where: { orderId: row.orderId, status: "delivered" }, data: { status: "returned" } });
    }
  }, { timeout: 20000 });
  const { resolveStaffAlerts } = await import("@/lib/store-cycle/staff-alerts");
  await resolveStaffAlerts({ returnId: id, kinds: ["return_requested", "return_picked", "return_pickup_problem"] }, userId);
}

/** The existing full-order return: allocations back to stock/consignment, accounting reversed, order "returned". */
async function restoreWholeOrder(tx: Tx, orderId: string, total: number, paymentMethod: string, userId: string | null) {
  const sold = await tx.orderInventoryAllocation.count({ where: { orderId, status: "sold" } });
  if (sold > 0) {
    const { returnOrderInventoryAllocations } = await import("@/lib/order-inventory-allocation-service");
    const results = await returnOrderInventoryAllocations(tx, orderId);
    try {
      const { postAllocatedReturnJournal } = await import("@/lib/accounting-service");
      await postAllocatedReturnJournal(tx, orderId, total, results, paymentMethod);
    } catch (err) {
      console.error("[GL_RETURN_REQUEST_FULL]", err);
    }
  }
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
  await tx.order.update({ where: { id: orderId }, data: { status: "returned", inventoryDeducted: false } });
  await tx.orderStatusHistory.create({
    data: { orderId, fromStatus: order?.status ?? null, toStatus: "returned", notes: "مرتجع كامل من طلب إرجاع", performedByUserId: userId },
  });
}

/** Part of an order back: owned stock of the returned pieces at the cost they were sold at. */
async function restockPart(
  tx: Tx,
  returnId: string,
  orderId: string,
  items: Array<{ id: string; orderItemId: string; quantity: number; orderItem: { productId: string } }>,
  userId: string | null,
) {
  let restoredCost = 0;
  for (const item of items) {
    const product = await tx.product.findUnique({ where: { id: item.orderItem.productId }, select: { id: true, stock: true, averageCost: true, trackInventory: true } });
    if (!product?.trackInventory) continue;
    const owned = await tx.orderInventoryAllocation.findFirst({
      where: { orderItemId: item.orderItemId, status: "sold", source: "owned" },
      select: { quantity: true, unitCost: true },
    });
    // Consignment pieces go back through the shop's consignment screen, not here.
    if (!owned) continue;
    const qty = Math.min(item.quantity, owned.quantity);
    const unitCost = Number(owned.unitCost ?? product.averageCost ?? 0);
    const before = product.stock;
    const after = before + qty;
    const avgAfter = after > 0 ? (before * Number(product.averageCost) + qty * unitCost) / after : unitCost;
    await tx.product.update({ where: { id: product.id }, data: { stock: after, averageCost: round2(avgAfter) } });
    await tx.inventoryMovement.create({
      data: {
        productId: product.id,
        type: "return",
        quantityChange: qty,
        quantityBefore: before,
        quantityAfter: after,
        unitCost,
        averageCostBefore: Number(product.averageCost),
        averageCostAfter: round2(avgAfter),
        referenceType: "ReturnRequest",
        referenceId: returnId,
        reason: "مرتجع جزئي من عميلة",
        performedByUserId: userId,
      },
    });
    await tx.returnItem.update({ where: { id: item.id }, data: { restocked: true } });
    restoredCost += qty * unitCost;
  }
  if (restoredCost > 0) {
    try {
      const { postJournal } = await import("@/lib/accounting-service");
      await postJournal(tx, "ReturnRestock", returnId, `Partial return restock - Order #${orderId.slice(-8)}`, [
        { accountCode: GL.INVENTORY_ASSET, debit: round2(restoredCost), credit: 0, description: "Partial return - inventory restoration" },
        { accountCode: GL.COGS, debit: 0, credit: round2(restoredCost), description: "Partial return - COGS reversal" },
      ]);
    } catch (err) {
      console.error("[GL_RETURN_RESTOCK]", err);
    }
  }
}

/**
 * Money back. Wallet refunds are credited at once; cash and original-payment refunds are recorded
 * here and paid by the club. Accounting: a partial return reverses its revenue to the refund account;
 * a whole-order return was already reversed to the original payment account, so a wallet refund only
 * moves it into the wallet liability.
 */
export async function refundReturn(id: string, userId: string | null, input: { method: "wallet" | "cash" | "original" | "none"; amount?: number; shippingRefund?: number }) {
  const row = await loadReturn(id);
  if (row.status !== "received") throw new ReturnError("استلم المرتجع الأول قبل الاسترداد", 409);
  const itemsTotal = round2(row.items.reduce((s: number, i: { quantity: number; unitPrice: unknown }) => s + i.quantity * toNumber(i.unitPrice as never), 0));
  const shippingRefund = round2(Math.max(0, Number(input.shippingRefund ?? 0)));
  const amount = round2(input.amount === undefined ? itemsTotal + shippingRefund : Number(input.amount));
  if (input.method !== "none" && !(amount > 0)) throw new ReturnError("اكتب مبلغ الاسترداد");
  if (amount > round2(Math.min(itemsTotal + shippingRefund, row.order.total + 0.001))) throw new ReturnError("المبلغ أكبر من قيمة المرتجع");
  if (input.method === "wallet" && !row.userId) throw new ReturnError("الطلب ده لضيفة من غير حساب، اختار كاش");
  const wholeOrder = row.order.status === "returned";
  // Cash on delivery has no card to go back to: "same way she paid" means cash.
  const method: "wallet" | "cash" | "original" | "none" = input.method === "original" && row.order.paymentMethod === "cod" ? "cash" : input.method;

  // Claim it before any money moves, so two clicks never pay twice.
  const locked = await db.returnRequest.updateMany({ where: { id, status: "received" }, data: { status: "refunding" } });
  if (locked.count !== 1) throw new ReturnError("طلب الإرجاع اتغيّر من شوية", 409);

  let reference: string | null = null;
  try {
    if (method === "original") {
      // Online payment: the money goes back to her card / mobile wallet through Paymob.
      const { paidForOrder, refundedOnline } = await import("@/lib/store-cycle/order-cancel");
      const paid = await paidForOrder(row.orderId);
      const left = round2(paid.paymob - (await refundedOnline(row.orderId)));
      if (paid.paymob <= 0) throw new ReturnError("الطلب ده مااتدفعش بـ Paymob. اختار المحفظة أو كاش.");
      if (amount > left + 0.001) throw new ReturnError(`المتبقي على Paymob ${left} ج بس. رجّع الباقي على المحفظة.`);
      const { refundPaymobTransaction } = await import("@/lib/payments/providers/paymob");
      let remaining = amount;
      const refs: string[] = [];
      for (const tx of paid.online) {
        if (remaining <= 0) break;
        if (!tx.externalReference) throw new ReturnError("رقم عملية Paymob مش متسجل. استرد من لوحة Paymob واختار «كاش».");
        const part = round2(Math.min(remaining, Number(tx.amount)));
        const result = await refundPaymobTransaction({ transactionId: tx.externalReference, amountCents: Math.round(part * 100) });
        if (!result.ok) throw new ReturnError(result.error);
        refs.push(result.refundTransactionId || tx.externalReference);
        remaining = round2(remaining - part);
      }
      reference = refs.join(",") || null;
    }
  } catch (error) {
    await db.returnRequest.updateMany({ where: { id, status: "refunding" }, data: { status: "received" } });
    throw error;
  }

  try {
    await db.$transaction(async (tx: Tx) => {
      const claimed = await tx.returnRequest.updateMany({
        where: { id, status: "refunding" },
        data: { status: "refunded", refundedAt: new Date(), refundMethod: method, refundAmount: method === "none" ? 0 : amount, shippingRefund, handledById: userId, refundReference: reference },
      });
      if (claimed.count !== 1) throw new ReturnError("طلب الإرجاع اتغيّر من شوية", 409);
      if (method === "none" || amount <= 0) return;

      if (method === "wallet") {
        const wallet = await tx.wallet.upsert({ where: { userId: row.userId! }, update: {}, create: { userId: row.userId!, balance: 0, referralBalance: 0 } });
        await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: amount } } });
        await tx.walletTransaction.create({
          data: { walletId: wallet.id, amount, type: "credit", source: "return_refund", description: `استرداد مرتجع ${row.number}` },
        });
      }

      try {
        const { postJournal } = await import("@/lib/accounting-service");
        const refundAccount = method === "wallet" ? GL.WALLET_LIABILITY : method === "cash" ? GL.CASH : paymentAccount(row.order.paymentMethod);
        if (wholeOrder) {
          if (method === "wallet") {
            await postJournal(tx, "ReturnRefund", id, `Return refund to wallet - ${row.number}`, [
              { accountCode: paymentAccount(row.order.paymentMethod), debit: amount, credit: 0, description: "Return refund moved to wallet" },
              { accountCode: GL.WALLET_LIABILITY, debit: 0, credit: amount, description: "Customer wallet credit" },
            ]);
          }
        } else {
          await postJournal(tx, "ReturnRefund", id, `Partial return refund - ${row.number}`, [
            { accountCode: GL.SALES_REVENUE, debit: amount, credit: 0, description: "Partial return - revenue reversal" },
            { accountCode: refundAccount, debit: 0, credit: amount, description: `Refund (${method})` },
          ]);
        }
      } catch (err) {
        console.error("[GL_RETURN_REFUND]", err);
      }
    }, { timeout: 20000 });
  } catch (error) {
    if (reference) {
      // Paymob already sent the money: never leave it looking unpaid.
      console.error("[RETURN_REFUND_AFTER_PAYMOB]", error);
      await db.returnRequest.update({ where: { id }, data: { status: "refunded", refundedAt: new Date(), refundMethod: method, refundAmount: amount, shippingRefund, handledById: userId, refundReference: reference } });
    } else {
      await db.returnRequest.updateMany({ where: { id, status: "refunding" }, data: { status: "received" } });
      throw error;
    }
  }
  if (method !== "none") {
    const how = method === "wallet" ? "على محفظتك في الموقع" : method === "original" ? "لنفس الكارت/المحفظة اللي دفعتي بيها (ممكن ياخد كام يوم يظهر)" : "كاش";
    await notifyCustomer(id, "فلوس المرتجع رجعت", (n) => `اتسترد ${amount} ج للمرتجع ${n} ${how}.`, "success");
  }
  const { resolveStaffAlerts } = await import("@/lib/store-cycle/staff-alerts");
  await resolveStaffAlerts({ returnId: id }, userId);
}

export async function closeReturn(id: string, userId: string | null) {
  const updated = await db.returnRequest.updateMany({ where: { id, status: "refunded" }, data: { status: "closed", handledById: userId } });
  if (updated.count !== 1) throw new ReturnError("طلب الإرجاع لازم يكون متسترد قبل القفل", 409);
}
