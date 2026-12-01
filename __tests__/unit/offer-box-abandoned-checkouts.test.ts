import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  verify: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: { offerBoxPurchase: { findMany: m.findMany, findUnique: m.findUnique } } }));
vi.mock("@/lib/payments/service", () => ({ verifyPaymentTransaction: m.verify, updatePaymentTransactionStatus: m.update }));

import { expireAbandonedOfferBoxCheckouts } from "@/lib/offer-box/expire-abandoned-checkouts";

describe("abandoned offer-box checkouts release their seat", () => {
  beforeEach(() => { Object.values(m).forEach((f) => f.mockReset()); });

  it("asks Paymob first and only expires unpaid checkouts", async () => {
    m.findMany.mockResolvedValue([
      { id: "p-paid", paymentTransactionId: "t-paid" },
      { id: "p-open", paymentTransactionId: "t-open" },
    ]);
    m.verify.mockImplementation(async (id: string) => ({ status: id === "t-paid" ? "paid" : "pending" }));
    m.findUnique.mockResolvedValue({ status: "cancelled" });

    const now = new Date("2026-12-01T20:00:00Z");
    const result = await expireAbandonedOfferBoxCheckouts(now);

    expect(m.update).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledWith("t-open", "expired", "offer_box_checkout_abandoned");
    expect(result).toMatchObject({ found: 2, paid: 1, released: 1, failed: 0 });

    const where = m.findMany.mock.calls[0][0].where;
    expect(where.commercialKind).toBe("offer_box");
    expect(where.paymentTransaction.expiresAt.lte.getTime()).toBe(now.getTime() - 10 * 60 * 1000);
  });

  it("a Paymob error never expires the checkout", async () => {
    m.findMany.mockResolvedValue([{ id: "p1", paymentTransactionId: "t1" }]);
    m.verify.mockRejectedValue(new Error("network"));
    const result = await expireAbandonedOfferBoxCheckouts();
    expect(m.update).not.toHaveBeenCalled();
    expect(result.failed).toBe(1);
  });
});
