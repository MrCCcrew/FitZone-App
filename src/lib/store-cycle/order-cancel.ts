import { db } from "@/lib/db";
import { round2 } from "@/lib/store-cycle/money";
import { orderRef, raiseStaffAlert, resolveStaffAlerts } from "@/lib/store-cycle/staff-alerts";

/**
 * What has to happen around an order once the office cancels it:
 *  - offers waiting in couriers' apps are withdrawn;
 *  - the courier who had it is told (and, if the goods are already with him, told to bring them back);
 *  - points she paid with come back automatically;
 *  - money she already paid (online and/or from her site wallet) is marked "to refund" for the finance team;
 *  - she gets a notification on her account.
 * Never throws: the cancellation itself already happened.
 */
export async function afterOrderCancelled(orderId: string, userId: string | null) {
  try {
    const order = await db.order.findUnique({
      where: { id: orderId },
      select: {
        id: true, userId: true, status: true, total: true, paymentMethod: true, deliveryCompanyId: true,
        courierPickedUpAt: true, goodsBackAt: true, refundStatus: true,
        supplierFulfillments: { select: { mode: true, supplier: { select: { name: true } } } },
      },
    });
    if (!order || order.status !== "cancelled") return;
    const ref = orderRef(order.id);

    await db.courierOffer.updateMany({ where: { orderId: order.id, status: "offered" }, data: { status: "cancelled" } });

    // The courier who had it.
    if (order.deliveryCompanyId) {
      const courier = await db.courier.findUnique({ where: { deliveryCompanyId: order.deliveryCompanyId }, select: { id: true, name: true } });
      if (courier) {
        const { notifyCourier, orderPickups } = await import("@/lib/store-cycle/courier-dispatch");
        if (!order.courierPickedUpAt) {
          // No trip was made: no fee for this order.
          await db.order.update({ where: { id: order.id }, data: { courierShippingCost: null } });
          void notifyCourier(courier.id, "❌ الطلب اتلغى", `${ref} اتلغى من الإدارة — ماتروحش تستلمه.`, { type: "cancelled", orderId: order.id });
        } else if (!order.goodsBackAt) {
          const full = await db.order.findUnique({
            where: { id: order.id },
            select: {
              items: { select: { id: true, product: { select: { supplierId: true } } } },
              supplierFulfillments: { select: { mode: true, supplierId: true, lines: { select: { orderItemId: true } }, supplier: { select: { name: true, phone: true, pickupAddress: true, address: true, pickupLat: true, pickupLng: true } } } },
            },
          });
          const backTo = full ? orderPickups(full).map((p) => p.name).join(" و ") : "الجيم";
          void notifyCourier(courier.id, "❌ الطلب اتلغى — رجّع البضاعة", `${ref}: رجّع البضاعة لـ ${backTo} ودوس «رجّعت البضاعة» في التطبيق.`, { type: "cancelled", orderId: order.id }, { channelId: "calls" });
          await raiseStaffAlert({
            kind: "cancel_with_courier",
            features: ["orders"],
            severity: "urgent",
            title: `📦 ${ref} اتلغى والبضاعة مع ${courier.name}`,
            body: `اتأكّد إنه رجّعها لـ ${backTo}. التطبيق هيقولك لما يدوس «رجّعت البضاعة».`,
            orderId: order.id,
            dedupeKey: `cancel_with_courier:${order.id}`,
          });
        }
      }
    }

    // Points she used come back by themselves (nothing to decide).
    if (order.userId) await restoreOrderPoints(order.id, order.userId);

    // Money already paid: online and/or from her site wallet.
    const paid = await paidForOrder(order.id);
    if (paid.total > 0 && !order.refundStatus) {
      await db.order.update({ where: { id: order.id }, data: { refundStatus: "needed", refundAmount: paid.total } });
      await raiseStaffAlert({
        kind: "refund_needed",
        features: ["store-ops-finance", "store-ops-returns"],
        severity: "urgent",
        title: `💳 ${ref} اتلغى وكان مدفوع ${paid.total} ج — محتاج استرداد`,
        body: [paid.paymob > 0 ? `أونلاين Paymob: ${paid.paymob} ج` : "", paid.wallet > 0 ? `من محفظة الموقع: ${paid.wallet} ج` : ""].filter(Boolean).join(" · "),
        orderId: order.id,
        dedupeKey: `refund_needed:${order.id}`,
        url: "/admin?section=store-ops&tab=refunds",
      });
    }

    if (order.userId) {
      await db.notification
        .create({
          data: {
            userId: order.userId,
            title: "طلبك اتلغى",
            body: paid.total > 0
              ? `طلبك ${ref} اتلغى. فلوسك (${paid.total} ج) هترجعلك وهنبلغك أول ما تتسترد.`
              : `طلبك ${ref} اتلغى. لو محتاجة أي مساعدة كلّمينا.`,
            type: "warning",
          },
        })
        .catch(() => null);
    }

    await resolveStaffAlerts({ orderId: order.id, kinds: ["confirm_late", "shop_late", "shop_rejected", "shop_missing", "no_courier", "courier_stalled", "courier_late", "courier_problem"] }, userId);
  } catch (error) {
    console.error("[ORDER_CANCEL_FOLLOWUP]", error instanceof Error ? error.message : "unknown");
  }
}

/** What she actually paid for the order: Paymob (successful) + her site wallet. */
export async function paidForOrder(orderId: string) {
  const [online, walletRows] = await Promise.all([
    db.paymentTransaction.findMany({
      where: { orderId, status: "paid", provider: { in: ["paymob", "paytabs"] } },
      select: { id: true, amount: true, externalReference: true, provider: true },
      orderBy: { paidAt: "asc" },
    }),
    db.walletTransaction.findMany({
      where: { type: "debit", description: { in: [`سداد طلب رقم ${orderId}`, `إعادة محاولة سداد طلب رقم ${orderId}`] } },
      select: { amount: true, walletId: true, source: true },
    }),
  ]);
  const paymob = round2(online.reduce((s, t) => s + Number(t.amount ?? 0), 0));
  const wallet = round2(walletRows.reduce((s, t) => s + Number(t.amount ?? 0), 0));
  return { paymob, wallet, total: round2(paymob + wallet), online, walletRows };
}

/** Puts back the FitZone points she paid the order with (once). */
export async function restoreOrderPoints(orderId: string, userId: string) {
  const record = await db.rewardPoints.findUnique({ where: { userId }, select: { id: true } });
  if (!record) return;
  const used = await db.rewardHistory.findMany({
    where: { rewardId: record.id, reason: `استخدام فيتزونات لسداد طلب رقم ${orderId}` },
    select: { points: true },
  });
  const points = used.reduce((s, r) => s + Math.abs(r.points), 0);
  if (points <= 0) return;
  const reason = `استرجاع فيتزونات طلب ملغي رقم ${orderId}`;
  await db.$transaction(async (tx) => {
    const already = await tx.rewardHistory.count({ where: { rewardId: record.id, reason } });
    if (already > 0) return;
    await tx.rewardPoints.update({ where: { id: record.id }, data: { points: { increment: points } } });
    await tx.rewardHistory.create({ data: { rewardId: record.id, points, reason } });
  });
}

export class RefundError extends Error {}

/**
 * Pays back a cancelled order.
 *  - "paymob": the Paymob part goes back to her card / mobile wallet through Paymob; any site-wallet part back to her wallet
 *  - "wallet": everything to her site wallet
 *  - "cash":   paid to her in cash (recorded with who did it)
 *  - "none":   nothing to pay back (e.g. she agreed to a replacement)
 */
export async function refundCancelledOrder(orderId: string, method: "paymob" | "wallet" | "cash" | "none", userId: string | null, note?: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, userId: true, status: true, refundStatus: true } });
  if (!order) throw new RefundError("الطلب مش موجود");
  if (order.status !== "cancelled") throw new RefundError("الطلب لازم يكون ملغي");
  if (order.refundStatus !== "needed") throw new RefundError("الطلب ده مش مستني استرداد");
  // Claim it first so two clicks never pay twice.
  const claimed = await db.order.updateMany({ where: { id: order.id, refundStatus: "needed" }, data: { refundStatus: "processing" } });
  if (claimed.count !== 1) throw new RefundError("الاسترداد بيتعمل دلوقتي");
  try {
    const paid = await paidForOrder(order.id);
    let reference: string | null = null;
    if (method === "paymob") {
      if (paid.paymob <= 0) throw new RefundError("مفيش دفع Paymob على الطلب ده. اختار المحفظة أو كاش.");
      const already = await refundedOnline(order.id);
      const left = round2(paid.paymob - already);
      if (left <= 0) throw new RefundError("مبلغ Paymob اتسترد قبل كده.");
      const { refundPaymobTransaction } = await import("@/lib/payments/providers/paymob");
      let remaining = left;
      const refs: string[] = [];
      for (const tx of paid.online) {
        if (remaining <= 0) break;
        if (!tx.externalReference) throw new RefundError("رقم عملية Paymob مش متسجل. استرد من لوحة Paymob واختار «كاش/يدوي».");
        const part = Math.min(remaining, Number(tx.amount));
        const result = await refundPaymobTransaction({ transactionId: tx.externalReference, amountCents: Math.round(part * 100) });
        if (!result.ok) throw new RefundError(result.error);
        refs.push(result.refundTransactionId || tx.externalReference);
        remaining = round2(remaining - part);
      }
      reference = refs.join(",");
    }
    const toWallet = method === "wallet" ? paid.total : method === "paymob" ? paid.wallet : 0;
    if (toWallet > 0) {
      if (!order.userId) throw new RefundError("الطلب لضيفة من غير حساب — مفيش محفظة.");
      await creditWallet(order.userId, toWallet, `استرداد طلب ملغي ${orderRef(order.id)}`);
    }
    const amount = method === "none" ? 0 : paid.total;
    await db.order.update({
      where: { id: order.id },
      data: { refundStatus: method === "none" ? "none" : "done", refundMethod: method, refundAmount: amount, refundedAt: new Date(), refundReference: reference },
    });
    await db.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: "cancelled",
        toStatus: "cancelled",
        notes: method === "none" ? `مفيش استرداد${note ? `: ${note}` : ""}` : `اتسترد ${amount} ج (${METHOD_AR[method]})${reference ? ` — Paymob ${reference}` : ""}${note ? ` — ${note}` : ""}`,
        performedByUserId: userId,
      },
    });
    await postCancelRefundJournal(order.id, method, paid).catch((e) => console.error("[GL_CANCEL_REFUND]", e));
    await resolveStaffAlerts({ orderId: order.id, kinds: ["refund_needed"] }, userId);
    if (order.userId && method !== "none") {
      await db.notification
        .create({ data: { userId: order.userId, title: "فلوسك رجعت", body: `اتسترد ${amount} ج لطلبك الملغي ${orderRef(order.id)} (${METHOD_AR[method]}).`, type: "success" } })
        .catch(() => null);
    }
    return { amount, reference };
  } catch (error) {
    await db.order.updateMany({ where: { id: order.id, refundStatus: "processing" }, data: { refundStatus: "needed" } });
    throw error;
  }
}

export const METHOD_AR: Record<string, string> = {
  paymob: "لنفس الكارت/المحفظة عن طريق Paymob",
  wallet: "على محفظة الموقع",
  cash: "كاش",
  none: "من غير استرداد",
  original: "لنفس طريقة الدفع",
};

/** How much of the order's online payment already went back (returns + cancellation). */
export async function refundedOnline(orderId: string) {
  const [order, returns] = await Promise.all([
    db.order.findUnique({ where: { id: orderId }, select: { refundStatus: true, refundMethod: true, refundAmount: true } }),
    db.returnRequest.findMany({ where: { orderId, refundMethod: "original", status: { in: ["refunded", "closed"] } }, select: { refundAmount: true } }),
  ]);
  const fromReturns = returns.reduce((s, r) => s + Number(r.refundAmount ?? 0), 0);
  const fromCancel = order?.refundStatus === "done" && order.refundMethod === "paymob" ? Number(order.refundAmount ?? 0) : 0;
  return round2(fromReturns + fromCancel);
}

export async function creditWallet(userId: string, amount: number, description: string) {
  await db.$transaction(async (tx) => {
    const wallet = await tx.wallet.upsert({ where: { userId }, update: {}, create: { userId, balance: 0, referralBalance: 0 } });
    await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: amount } } });
    await tx.walletTransaction.create({ data: { walletId: wallet.id, amount, type: "credit", source: "general", description } });
  });
}

/**
 * Accounting: the cancellation already reversed the sale against the payment account; here the money
 * leaves it. Paymob/cash: nothing further to post (the clearing/cash balance went down with the reversal).
 * Wallet: the money stays with the customer as a wallet balance (liability).
 */
async function postCancelRefundJournal(orderId: string, method: string, paid: { paymob: number; wallet: number; total: number }) {
  const toWallet = method === "wallet" ? paid.paymob : 0;
  if (toWallet <= 0) return;
  const { postJournal } = await import("@/lib/accounting-service");
  await db.$transaction(async (tx) => {
    await postJournal(tx, "OrderCancelRefund", orderId, `Cancelled order refund to wallet - ${orderRef(orderId)}`, [
      { accountCode: "1030", debit: toWallet, credit: 0, description: "Online payment kept as wallet credit" },
      { accountCode: "2020", debit: 0, credit: toWallet, description: "Customer wallet credit" },
    ]);
  });
}
