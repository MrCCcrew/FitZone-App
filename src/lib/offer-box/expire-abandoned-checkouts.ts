import { db } from "@/lib/db";

/**
 * Offer-box checkouts (save an offer in the box via Paymob) hold one seat until the payment ends.
 * When the customer leaves the Paymob page and never comes back, nothing ever closed the payment,
 * so the seat stayed reserved forever and the offer showed "sold out" while the card said seats were left.
 *
 * This closes such abandoned checkouts safely:
 *  1. only plain offer_box purchases still pending_payment, whose payment window ended at least GRACE_MS ago;
 *  2. Paymob is asked first; a real payment is recorded as paid (the seat stays and the customer gets her offer);
 *  3. only when Paymob shows no payment is the payment marked expired, which releases the seat.
 * A late Paymob payment on an expired checkout is still caught by the Paymob auto-recovery job.
 */
const GRACE_MS = 10 * 60 * 1000;
const BATCH = 10;

export async function expireAbandonedOfferBoxCheckouts(now: Date = new Date()) {
  const cutoff = new Date(now.getTime() - GRACE_MS);
  const candidates = await db.offerBoxPurchase.findMany({
    where: {
      commercialKind: "offer_box",
      status: "pending_payment",
      paymentTransactionId: { not: null },
      paymentTransaction: {
        purpose: "offer_box",
        status: { in: ["pending", "requires_action"] },
        expiresAt: { lte: cutoff },
      },
    },
    select: { id: true, paymentTransactionId: true },
    orderBy: { createdAt: "asc" },
    take: BATCH,
  });

  const result = { found: candidates.length, released: 0, paid: 0, stillOpen: 0, failed: 0 };
  if (candidates.length === 0) return result;

  const { verifyPaymentTransaction, updatePaymentTransactionStatus } = await import("@/lib/payments/service");

  for (const candidate of candidates) {
    const transactionId = candidate.paymentTransactionId as string;
    try {
      const verified = await verifyPaymentTransaction(transactionId);
      if (verified.status === "paid") {
        result.paid += 1;
        continue;
      }
      if (verified.status !== "pending" && verified.status !== "requires_action") {
        // Paymob already reported a final failure; that path releases the seat itself.
        result.released += 1;
        continue;
      }
      await updatePaymentTransactionStatus(transactionId, "expired", "offer_box_checkout_abandoned");
      const after = await db.offerBoxPurchase.findUnique({ where: { id: candidate.id }, select: { status: true } });
      if (after?.status === "cancelled") result.released += 1;
      else result.stillOpen += 1;
    } catch (error) {
      result.failed += 1;
      console.error("[OFFER_BOX_ABANDONED_CHECKOUT]", candidate.id, error instanceof Error ? error.message : "unknown");
    }
  }
  return result;
}
