import { describe, expect, it } from "vitest";
import { verifiedMembershipRevenue } from "@/lib/accounting/verified-membership-revenue";

const membership = {
  id: "m1",
  userId: "u1",
  paymentAmount: 444,
  status: "active",
};

const payment = {
  membershipId: "m1",
  userId: "u1",
  purpose: "membership",
  status: "paid",
  amount: 444,
  paidAt: new Date("2026-11-22T10:00:00Z"),
};

describe("verified membership revenue", () => {
  it("recognizes one confirmed matching payment", () => {
    expect(verifiedMembershipRevenue([membership], [payment])).toEqual({
      revenue: 444,
      acceptedIds: ["m1"],
      reviewIds: [],
    });
  });

  it("rejects pending payment", () => {
    const result = verifiedMembershipRevenue(
      [membership], [{ ...payment, status: "pending" }],
    );
    expect(result.revenue).toBe(0);
    expect(result.reviewIds).toContain("m1");
  });

  it("rejects an incorrect amount", () => {
    expect(
      verifiedMembershipRevenue([membership], [{ ...payment, amount: 400 }]).revenue,
    ).toBe(0);
  });

  it("isolates duplicate paid records", () => {
    const result = verifiedMembershipRevenue(
      [membership], [payment, { ...payment }],
    );
    expect(result.revenue).toBe(0);
    expect(result.reviewIds).toEqual(["m1"]);
  });

  it("accepts verified manual payments without special provider assumptions", () => {
    expect(verifiedMembershipRevenue([membership], [payment]).revenue).toBe(444);
  });

  it("rejects payment belonging to a different customer", () => {
    expect(
      verifiedMembershipRevenue(
        [membership], [{ ...payment, userId: "other" }],
      ).revenue,
    ).toBe(0);
  });

  it("does not recognize pending memberships", () => {
    expect(
      verifiedMembershipRevenue(
        [{ ...membership, status: "pending_payment" }], [payment],
      ).revenue,
    ).toBe(0);
  });

  it("requires a recorded paidAt timestamp", () => {
    expect(
      verifiedMembershipRevenue(
        [membership], [{ ...payment, paidAt: null }],
      ).revenue,
    ).toBe(0);
  });

  it("rejects a conflicting additional paid amount", () => {
    expect(
      verifiedMembershipRevenue(
        [membership], [payment, { ...payment, amount: 400 }],
      ).revenue,
    ).toBe(0);
  });
});