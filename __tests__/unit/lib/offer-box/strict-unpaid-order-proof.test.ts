import { describe, expect, it } from "vitest";
import {
  assessStrictOfferBoxUnpaidOrder,
} from "@/lib/offer-box/strict-unpaid-order-proof";

const base = () => ({
  id: 123,
  merchant_order_id: "local-payment-1",
  amount_cents: 5000,
  currency: "EGP",
  paid_amount_cents: 0,
  is_paid: false,
  is_refunded: false,
  is_voided: false,
  transactions: [
    { id: 100, success: false, pending: false },
    { id: 101, success: false, pending: false },
  ],
});

function assess(order: unknown) {
  return assessStrictOfferBoxUnpaidOrder({
    order,
    expectedOrderId: "123",
    expectedPaymentId: "local-payment-1",
    expectedAmountCents: 5000,
    expectedCurrency: "EGP",
  });
}

describe("R19 strict Offer Box negative finality", () => {
  it("accepts a complete list of terminal failed attempts", () => {
    expect(assess(base())).toBe(true);
  });

  it("rejects a missing transaction list", () => {
    const order = { ...base(), transactions: undefined };
    expect(assess(order)).toBe(false);
  });

  it("rejects an empty transaction list", () => {
    expect(assess({ ...base(), transactions: [] })).toBe(false);
  });

  it("rejects any pending attempt", () => {
    const order = base();
    order.transactions[1].pending = true;
    expect(assess(order)).toBe(false);
  });

  it("rejects a successful attempt among failures", () => {
    const order = base();
    order.transactions[1].success = true;
    expect(assess(order)).toBe(false);
  });

  it("rejects any collected amount", () => {
    expect(assess({
      ...base(),
      paid_amount_cents: 5000,
    })).toBe(false);
  });

  it("rejects incorrect order ownership", () => {
    expect(assess({
      ...base(),
      merchant_order_id: "another-payment",
    })).toBe(false);
  });

  it("rejects amount or currency mismatch", () => {
    expect(assess({ ...base(), amount_cents: 4000 })).toBe(false);
    expect(assess({ ...base(), currency: "USD" })).toBe(false);
  });

  it("rejects malformed or ambiguous attempts", () => {
    expect(assess({
      ...base(),
      transactions: [{ success: false }],
    })).toBe(false);
    expect(assess({
      ...base(),
      transactions: [null],
    })).toBe(false);
  });

  it("rejects contradictory attempt ownership", () => {
    expect(assess({
      ...base(),
      transactions: [{
        success: false,
        pending: false,
        order: { id: 999 },
      }],
    })).toBe(false);
  });
});