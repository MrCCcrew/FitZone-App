type Row = Record<string, unknown>;

function record(value: unknown): Row | null {
  return value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
    ? value as Row
    : null;
}

/**
 * Conservative negative-finality gate for a deferred Offer Box purchase.
 * This is NOT a release command. It performs no provider request or DB write.
 *
 * Only a complete, unambiguous Order with terminal unsuccessful
 * attempts can produce a proof.
 */
export function assessStrictOfferBoxUnpaidOrder(input: {
  order: unknown;
  expectedOrderId: string;
  expectedPaymentId: string;
  expectedAmountCents: number;
  expectedCurrency: string;
}): boolean {
  const order = record(input.order);
  const currency = input.expectedCurrency.trim().toUpperCase();

  if (
    !order ||
    !/^[1-9][0-9]*$/.test(input.expectedOrderId) ||
    !input.expectedPaymentId ||
    !Number.isSafeInteger(input.expectedAmountCents) ||
    input.expectedAmountCents <= 0 ||
    !/^[A-Z]{3}$/.test(currency)
  ) return false;

  if (
    String(order.id ?? "") !== input.expectedOrderId ||
    order.merchant_order_id !== input.expectedPaymentId ||
    order.amount_cents !== input.expectedAmountCents ||
    String(order.currency ?? "").toUpperCase() !== currency ||
    order.paid_amount_cents !== 0 ||
    order.is_paid !== false ||
    order.is_refunded === true ||
    order.is_voided === true ||
    order.refunded_amount_cents !== undefined &&
      order.refunded_amount_cents !== 0
  ) return false;

  // Missing, empty or malformed lists are not proof of finality.
  if (!Array.isArray(order.transactions) ||
      order.transactions.length === 0) return false;

  for (const value of order.transactions) {
    const attempt = record(value);
    if (!attempt) return false;

    // Every attempt must be definitively unsuccessful and non-pending.
    if (
      attempt.success !== false ||
      attempt.pending !== false ||
      attempt.is_refunded === true ||
      attempt.is_voided === true ||
      (attempt.refunded_amount_cents !== undefined &&
       attempt.refunded_amount_cents !== 0)
    ) return false;

    const linkedOrder = record(attempt.order);
    if (
      linkedOrder &&
      String(linkedOrder.id ?? "") !== input.expectedOrderId
    ) return false;

    if (
      attempt.amount_cents !== undefined &&
      attempt.amount_cents !== input.expectedAmountCents
    ) return false;

    if (
      attempt.currency !== undefined &&
      String(attempt.currency).toUpperCase() !== currency
    ) return false;
  }

  return true;
}