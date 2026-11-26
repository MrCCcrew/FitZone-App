import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  memberships: vi.fn(),
  entitlements: vi.fn(),
  transaction: vi.fn(),
  ensureMembership: vi.fn(),
  ensureOfferBox: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    userMembership: { findMany: mocks.memberships },
    offerBoxEntitlement: { findMany: mocks.entitlements },
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/lib/payments/membership-booking-plan", () => ({
  ensureMembershipBookingsTx: mocks.ensureMembership,
  ensureOfferBoxBookingsTx: mocks.ensureOfferBox,
}));

import {
  reconcileFrozenMembershipsForClass,
  reconcileFrozenOfferBoxEntitlementsForClass,
} from "@/lib/schedule-maintenance";

describe("B65 class schedule entitlement synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async (callback) => callback({}));
  });

  it("reconciles only existing frozen membership rights for the changed class", async () => {
    mocks.memberships.mockResolvedValue([{ id: "membership-a" }]);

    await expect(
      reconcileFrozenMembershipsForClass("class-new-time"),
    ).resolves.toEqual({ reconciled: 1, failures: 0 });

    expect(mocks.memberships).toHaveBeenCalledWith({
      where: expect.objectContaining({
        status: { in: ["active", "expired"] },
        bookingPatternSnapshot: {
          not: null,
          contains: "class-new-time",
        },
      }),
      select: { id: true },
    });
    expect(mocks.ensureMembership).toHaveBeenCalledWith({
      tx: {},
      userMembershipId: "membership-a",
    });
  });

  it("reconciles Offer Box independently, without activating or recreating a right", async () => {
    mocks.entitlements.mockResolvedValue([{ id: "offer-box-a" }]);

    await expect(
      reconcileFrozenOfferBoxEntitlementsForClass("class-new-time"),
    ).resolves.toEqual({ reconciled: 1, failures: 0 });

    expect(mocks.entitlements).toHaveBeenCalledWith({
      where: expect.objectContaining({
        status: "active",
        bookingPatternSnapshot: {
          not: null,
          contains: "class-new-time",
        },
      }),
      select: { id: true },
    });
    expect(mocks.ensureOfferBox).toHaveBeenCalledWith({
      tx: {},
      offerBoxEntitlementId: "offer-box-a",
    });
  });

  it("does not let one failed entitlement create duplicate reconciliation work", async () => {
    mocks.memberships.mockResolvedValue([
      { id: "membership-fails" },
      { id: "membership-ok" },
    ]);
    mocks.ensureMembership
      .mockRejectedValueOnce(new Error("capacity full"))
      .mockResolvedValueOnce({ createdCount: 0 });

    await expect(
      reconcileFrozenMembershipsForClass("class-new-time"),
    ).resolves.toEqual({ reconciled: 1, failures: 1 });

    expect(mocks.ensureMembership).toHaveBeenCalledTimes(2);
    expect(mocks.ensureMembership).toHaveBeenNthCalledWith(1, {
      tx: {},
      userMembershipId: "membership-fails",
    });
    expect(mocks.ensureMembership).toHaveBeenNthCalledWith(2, {
      tx: {},
      userMembershipId: "membership-ok",
    });
  });
});
