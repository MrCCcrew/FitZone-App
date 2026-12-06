import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

vi.mock("server-only", () => ({}));

const {
  requireAdminFeature,
  userCount,
  membershipCount,
  orderCount,
  classCount,
  productCount,
  complaintCount,
  orderAggregate,
  membershipAggregate,
  bookingAggregate,
  orderFindMany,
  userFindMany,
  complaintFindMany,
  membershipFindMany,
  userMembershipFindMany,
  offerJournalFindMany,
  offerPaymentFindMany,
  offerPurchaseFindMany,
  offerJournalEntryFindMany,
} = vi.hoisted(() => ({
  requireAdminFeature: vi.fn(),
  userCount: vi.fn(),
  membershipCount: vi.fn(),
  orderCount: vi.fn(),
  classCount: vi.fn(),
  productCount: vi.fn(),
  complaintCount: vi.fn(),
  orderAggregate: vi.fn(),
  membershipAggregate: vi.fn(),
  bookingAggregate: vi.fn(),
  orderFindMany: vi.fn(),
  userFindMany: vi.fn(),
  complaintFindMany: vi.fn(),
  membershipFindMany: vi.fn(),
  userMembershipFindMany: vi.fn(),
  offerJournalFindMany: vi.fn(),
  offerPaymentFindMany: vi.fn(),
  offerPurchaseFindMany: vi.fn(),
  offerJournalEntryFindMany: vi.fn(),
}));

vi.mock("@/lib/admin-guard", () => ({
  requireAdminFeature,
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      count: userCount,
      findMany: userFindMany,
    },
    userMembership: {
      count: membershipCount,
      aggregate: membershipAggregate,
      findMany: userMembershipFindMany,
    },
    order: {
      count: orderCount,
      aggregate: orderAggregate,
      findMany: orderFindMany,
    },
    booking: {
      aggregate: bookingAggregate,
    },
    class: {
      count: classCount,
    },
    product: {
      count: productCount,
    },
    complaint: {
      count: complaintCount,
      findMany: complaintFindMany,
    },
    journal: { findMany: offerJournalFindMany },
    paymentTransaction: { findMany: offerPaymentFindMany },
    offerBoxPurchase: { findMany: offerPurchaseFindMany },
    journalEntry: { findMany: offerJournalEntryFindMany },
    membership: {
      findMany: membershipFindMany,
    },
  },
}));

import { GET } from "@/app/api/admin/overview/route";

describe("admin overview route", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    requireAdminFeature.mockResolvedValue({
      role: "admin",
      permissions: ["overview"],
    });

    offerJournalFindMany.mockResolvedValue([]);
    offerPaymentFindMany.mockResolvedValue([]);
    offerPurchaseFindMany.mockResolvedValue([]);
    offerJournalEntryFindMany.mockResolvedValue([]);
    userCount.mockResolvedValue(10);

    membershipCount.mockImplementation(
      async (args: {
        where?: { membershipId?: string };
      }) => {
        if (args?.where?.membershipId === "plan-1") return 2;
        if (args?.where?.membershipId === "plan-2") return 1;
        return 3;
      },
    );

    orderCount.mockResolvedValue(4);
    classCount.mockResolvedValue(6);
    productCount.mockResolvedValue(7);
    complaintCount.mockResolvedValue(2);

    /*
     * Store revenue is cash basis (storeCollectionsForPeriod), the same in every period here:
     *  - confirmed sales of the period: 600 paid online + 300 cash on delivery not collected yet
     *  - cash on delivery collected in the period: 400
     * Revenue = 600 + 400 = 1000; the 300 uncollected is shown apart and never counted.
     */
    orderFindMany.mockImplementation(async (args: any) => {
      const where = args?.where ?? {};
      if (where.businessUnit === "store" && where.codStatus?.in) {
        return [{ id: "cod-collected", codCollectedAmount: 400, total: 400 }];
      }
      if (where.businessUnit === "store" && where.inventoryDeducted === true && where.confirmedAt) {
        return [
          { id: "online-1", total: 600, paymentMethod: "paymob", codStatus: null, paymentTransactions: [{ provider: "paymob" }] },
          { id: "cod-open", total: 300, paymentMethod: "cod", codStatus: "pending", paymentTransactions: [] },
        ];
      }
      return [];
    });
    userFindMany.mockResolvedValue([]);
    complaintFindMany.mockResolvedValue([]);

    userMembershipFindMany.mockImplementation(async (args: any) => args?.where?.startDate ? [] : [
      {
        membershipId: "plan-1",
        membership: { name: "Fitness" },
      },
      {
        membershipId: "plan-1",
        membership: { name: "Fitness" },
      },
      {
        membershipId: "plan-2",
        membership: { name: "Karate" },
      },
    ]);

    membershipFindMany.mockResolvedValue([
      { id: "plan-1", name: "Fitness" },
      { id: "plan-2", name: "Karate" },
    ]);

    /*
     * getOperationalRevenue() calls:
     * 1) order.aggregate -> returns (display only)
     * 2) membership.aggregate
     * 3) booking.aggregate
     * Store revenue comes from storeCollectionsForPeriod (order.findMany, mocked above).
     *
     * It runs once for current month + six chart months.
     */
    orderAggregate.mockResolvedValueOnce({ _sum: { total: 100 } });

    membershipAggregate.mockResolvedValueOnce({
      _sum: { paymentAmount: 500 },
    });

    bookingAggregate.mockResolvedValueOnce({
      _sum: { paidAmount: 200 },
    });

    // Six monthly chart periods.
    for (let i = 0; i < 6; i += 1) {
      orderAggregate.mockResolvedValueOnce({
        _sum: { total: 10 },
      });

      membershipAggregate.mockResolvedValueOnce({
        _sum: { paymentAmount: 50 },
      });

      bookingAggregate.mockResolvedValueOnce({
        _sum: { paidAmount: 20 },
      });
    }
  });

  it("returns the server-side guard response", async () => {
    requireAdminFeature.mockResolvedValueOnce({
      error: NextResponse.json(
        { error: "Forbidden" },
        { status: 403 },
      ),
    });

    const response = await GET();

    expect(response.status).toBe(403);
    expect(orderAggregate).not.toHaveBeenCalled();
  });

  it("returns operational revenue split into club and store", async () => {
    const response = await GET();
    expect(response.status).toBe(200);

    const payload = await response.json();

    /*
     * Store = 1000: online 600 + cash on delivery collected 400 (cash basis);
     * the 300 cash-on-delivery sale not collected yet is not revenue, and the
     * cancelled/returned aggregate (100) is shown for information only.
     * Club = 200 (membership without matching payment is not revenue)
     * Total = 1200
     */
    expect(payload.monthlyRevenue).toBe(1200);

    expect(payload.revenueBreakdown).toEqual({
      offerBoxRevenue: 0,
      offerBoxCollected: 0,
      friendOfferRevenue: 0,
      storeRevenue: 1000,
      membershipRevenue: 0,
      bookingRevenue: 200,
      clubRevenue: 200,
    });

    expect(payload.totalMembers).toBe(10);
    expect(payload.activeMembers).toBe(3);
    expect(payload.pendingOrders).toBe(4);
  });

  it("uses the same active-membership definition for plan distribution", async () => {
    const response = await GET();
    const payload = await response.json();

    expect(payload.planDistribution).toEqual([
      { name: "Fitness", count: 2 },
      { name: "Karate", count: 1 },
    ]);

    expect(userMembershipFindMany).toHaveBeenCalledTimes(8);

    const distributionArgs =
      userMembershipFindMany.mock.calls.find(([args]) => args?.select?.membershipId)?.[0];

    expect(distributionArgs).toBeTruthy();
    expect(distributionArgs.where.status).toBe("active");
    expect(distributionArgs.where.endDate?.gt).toBeInstanceOf(Date);

    const activeCountCall = membershipCount.mock.calls.find(
      ([args]) =>
        args?.where?.status === "active" &&
        args?.where?.endDate?.gt instanceof Date,
    );

    expect(activeCountCall).toBeTruthy();

    expect(
      distributionArgs.where.endDate.gt.getTime(),
    ).toBe(
      activeCountCall![0].where.endDate.gt.getTime(),
    );

    expect(distributionArgs.select).toEqual({
      membershipId: true,
      membership: {
        select: { name: true },
      },
    });
  });

  it("uses exclusive month boundaries for all operational revenue queries", async () => {
    await GET();

    const storeRevenueCalls = orderFindMany.mock.calls.filter(
      ([args]) =>
        args?.where?.businessUnit === "store" &&
        args?.where?.inventoryDeducted === true &&
        args?.where?.confirmedAt,
    );

    // current month + six chart months (+ the collections card when its other queries are mocked)
    expect(storeRevenueCalls.length).toBeGreaterThanOrEqual(7);

    const codCollectedCalls = orderFindMany.mock.calls.filter(
      ([args]) => args?.where?.businessUnit === "store" && args?.where?.codStatus?.in,
    );
    expect(codCollectedCalls.length).toBeGreaterThanOrEqual(7);
    for (const [args] of codCollectedCalls) {
      const range = args.where.OR[0].codCollectedAt;
      expect(range.lt.getTime()).toBeGreaterThan(range.gte.getTime());
      expect(range.lte).toBeUndefined();
    }

    for (const [args] of storeRevenueCalls) {
      expect(args.where.confirmedAt.gte).toBeInstanceOf(Date);
      expect(args.where.confirmedAt.lt).toBeInstanceOf(Date);
      expect(args.where.confirmedAt.lte).toBeUndefined();

      expect(
        args.where.confirmedAt.lt.getTime(),
      ).toBeGreaterThan(
        args.where.confirmedAt.gte.getTime(),
      );
    }
  });

  it("uses Cairo-local month boundaries converted to UTC", async () => {
    await GET();

    const currentStoreCall = orderAggregate.mock.calls.find(
      ([args]) =>
        args?.where?.businessUnit === "store" &&
        args?.where?.confirmedAt,
    );

    expect(currentStoreCall).toBeTruthy();

    const range = currentStoreCall![0].where.confirmedAt;

    /*
     * The exact current month depends on the test execution date,
     * but Cairo-local midnight must not be derived from process-local
     * new Date(year, month, 1). The boundary helper returns UTC instants.
     */
    expect(range.gte).toBeInstanceOf(Date);
    expect(range.lt).toBeInstanceOf(Date);

    expect(
      range.lt.getTime() - range.gte.getTime(),
    ).toBeGreaterThan(
      27 * 24 * 60 * 60 * 1000,
    );
  });

  // D260: verified offer box
  it.each([
    { duplicate: false, expectedRevenue: 444 },
    { duplicate: true, expectedRevenue: 0 },
  ])("separates paid collection from journal revenue (duplicate=$duplicate)", async ({ duplicate, expectedRevenue }) => {
    const now = new Date();
    const journal = {
      id: "journal-1",
      referenceId: "purchase-1",
    };
    const purchase = {
      id: "purchase-1",
      userId: "customer-1",
      offerId: "offer-1",
      status: "redeemed",
      priceSnapshot: 444,
      currency: "EGP",
      offerSnapshot: "{}",
      paymentTransactionId: "tx-1",
      redeemedUserMembershipId: null,
      paidAt: now,
      createdAt: now,
    };
    const payment = {
      id: "tx-1",
      userId: "customer-1",
      purpose: "offer_box",
      provider: "paymob",
      status: "paid",
      amount: 444,
      currency: "EGP",
      paidAt: now,
      membershipId: null,
      offerId: "offer-1",
      metadata: JSON.stringify({ offerBoxPurchaseId: "purchase-1" }),
    };

    offerJournalFindMany.mockResolvedValueOnce(
      duplicate ? [journal, { ...journal, id: "journal-2" }] : [journal],
    );
    offerPaymentFindMany
      .mockResolvedValueOnce([{ id: "tx-1" }])
      .mockResolvedValueOnce([payment]);
    offerPurchaseFindMany.mockResolvedValueOnce([purchase]);
    offerJournalEntryFindMany.mockResolvedValueOnce([
      { journalId: "journal-1", debit: 0, credit: 444 },
      ...(duplicate
        ? [{ journalId: "journal-2", debit: 0, credit: 444 }]
        : []),
    ]);

    const response = await GET();
    expect(response.status).toBe(200);
    const payload = await response.json();

    expect(payload.revenueBreakdown.offerBoxCollected).toBe(444);
    expect(payload.revenueBreakdown.offerBoxRevenue).toBe(expectedRevenue);
    // Paid = revenue (owner's rule): the box counts once, on payment, even when its
    // activation journals need review.
    expect(payload.revenueBreakdown.clubRevenue).toBe(200 + 444);
    expect(payload.monthlyRevenue).toBe(1200 + 444);
  });

  // D262: booking revenue isolation
  it("excludes entitlement and makeup bookings from direct booking revenue", async () => {
    const response = await GET();
    expect(response.status).toBe(200);

    expect(bookingAggregate).toHaveBeenCalled();

    for (const call of bookingAggregate.mock.calls) {
      expect(call[0].where).toMatchObject({
        userMembershipId: null,
        offerBoxEntitlementId: null,
        friendOfferEntitlementId: null,
        isMakeup: false,
      });
    }
  });

  // D266B: verified membership integration.
  it("includes a membership only with a matching paid transaction", async () => {
    const now = new Date();

    userMembershipFindMany.mockResolvedValueOnce([
      {
        id: "membership-paid-1",
        userId: "customer-paid-1",
        status: "active",
        paymentAmount: 500,
      },
    ]);

    // The first call belongs to the independent Offer Box reader.
    // The next call fetches membership evidence.
    offerPaymentFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          membershipId: "membership-paid-1",
          userId: "customer-paid-1",
          purpose: "membership",
          status: "paid",
          amount: 500,
          paidAt: now,
        },
      ]);

    const response = await GET();
    expect(response.status).toBe(200);

    const payload = await response.json();

    expect(payload.revenueBreakdown.membershipRevenue).toBe(500);
    expect(payload.revenueBreakdown.bookingRevenue).toBe(200);
    expect(payload.revenueBreakdown.clubRevenue).toBe(700);
    expect(payload.monthlyRevenue).toBe(1700);
  });

  it("does not recognize an unmatched membership payment", async () => {
    userMembershipFindMany.mockResolvedValueOnce([
      {
        id: "membership-unpaid-1",
        userId: "customer-1",
        status: "active",
        paymentAmount: 500,
      },
    ]);

    offerPaymentFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const response = await GET();
    expect(response.status).toBe(200);

    const payload = await response.json();

    expect(payload.revenueBreakdown.membershipRevenue).toBe(0);
    expect(payload.monthlyRevenue).toBe(1200);
  });
});
