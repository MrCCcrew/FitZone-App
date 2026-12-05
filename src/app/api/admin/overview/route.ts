import { NextResponse } from "next/server";
import { verifiedMembershipRevenue } from "@/lib/accounting/verified-membership-revenue";
import { readOfferBoxCollection } from "@/lib/offer-box/collection-read-model";
import { requireAdminFeature } from "@/lib/admin-guard";
import { db } from "@/lib/db";
import { localMonthUtcRange } from "@/lib/analytics/admin-filters";
import { collectionChannel, splitByChannel } from "@/lib/accounting/collection-channel";

async function checkAdmin() {
  const guard = await requireAdminFeature("overview");
  return "error" in guard ? guard.error : null;
}

const MONTHS_AR = [
  "يناير","فبراير","مارس","إبريل","مايو","يونيو",
  "يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر",
];

type RevenuePeriod = {
  from: Date;
  to: Date;
};

async function getVerifiedOfferBoxPeriod(period: RevenuePeriod) {
  const journals = await db.journal.findMany({
    where: {
      referenceType: "OfferBoxPurchase",
      status: "posted",
      createdAt: { gte: period.from, lt: period.to },
    },
    select: { id: true, referenceId: true },
  });

  const paidTransactions = await db.paymentTransaction.findMany({
    where: {
      purpose: "offer_box",
      status: "paid",
      paidAt: { gte: period.from, lt: period.to },
    },
    select: { id: true },
  });

  const purchases = await db.offerBoxPurchase.findMany({
    where: {
      redeemedUserMembershipId: null,
      OR: [
        { id: { in: journals.map((j) => j.referenceId) } },
        {
          paymentTransactionId: {
            in: paidTransactions.map((p) => p.id),
          },
        },
      ],
    },
    select: {
      id: true,
      userId: true,
      offerId: true,
      status: true,
      priceSnapshot: true,
      currency: true,
      offerSnapshot: true,
      paymentTransactionId: true,
      redeemedUserMembershipId: true,
      paidAt: true,
      createdAt: true,
    },
  });

  const paymentIds = purchases.flatMap((purchase) =>
    purchase.paymentTransactionId
      ? [purchase.paymentTransactionId]
      : [],
  );

  const payments = paymentIds.length
    ? await db.paymentTransaction.findMany({
        where: { id: { in: paymentIds } },
        select: {
          id: true,
          userId: true,
          purpose: true,
          provider: true,
          status: true,
          amount: true,
          currency: true,
          paidAt: true,
          membershipId: true,
          offerId: true,
          metadata: true,
        },
      })
    : [];

  const paymentMap = new Map(payments.map((p) => [p.id, p]));

  const collections = new Map(
    purchases.map((purchase) => {
      const payment = purchase.paymentTransactionId
        ? paymentMap.get(purchase.paymentTransactionId) ?? null
        : null;

      return [
        purchase.id,
        readOfferBoxCollection(
          purchase,
          payment?.userId != null && payment.userId === purchase.userId ? { ...payment, userId: payment.userId } : null,
        ),
      ] as const;
    }),
  );

  let collected = 0;

  for (const row of collections.values()) {
    if (!row.paidAt || row.confirmedPaidAmount <= 0) continue;
    const paidAt = new Date(row.paidAt);
    if (paidAt >= period.from && paidAt < period.to) {
      collected += row.confirmedPaidAmount;
    }
  }

  const journalIds = journals.map((journal) => journal.id);

  const entries = journalIds.length
    ? await db.journalEntry.findMany({
        where: {
          journalId: { in: journalIds },
          account: { code: "4020" },
        },
        select: {
          journalId: true,
          debit: true,
          credit: true,
        },
      })
    : [];

  const journalsByPurchase = new Map<string, string[]>();

  for (const journal of journals) {
    const existing = journalsByPurchase.get(journal.referenceId) ?? [];
    existing.push(journal.id);
    journalsByPurchase.set(journal.referenceId, existing);
  }

  let revenue = 0;

  for (const [purchaseId, ids] of journalsByPurchase) {
    // Multiple posted activation journals require review,
    // not duplicate revenue.
    if (ids.length !== 1) continue;

    const purchase = collections.get(purchaseId);

    if (
      !purchase ||
      purchase.status !== "redeemed" ||
      purchase.confirmedPaidAmount <= 0
    ) continue;

    const amount = entries
      .filter((entry) => entry.journalId === ids[0])
      .reduce(
        (sum, entry) =>
          sum + Number(entry.credit) - Number(entry.debit),
        0,
      );

    if (
      amount > 0 &&
      Math.round(amount * 100) ===
        Math.round(purchase.confirmedPaidAmount * 100)
    ) {
      revenue += amount;
    }
  }

  return {
    collected: Math.round(collected * 100) / 100,
    revenue: Math.round(revenue * 100) / 100,
  };
}

async function getVerifiedMembershipPeriod(period: RevenuePeriod) {
  const memberships = await db.userMembership.findMany({
    where: {
      status: { in: ["active", "expired"] },
      startDate: {
        gte: period.from,
        lt: period.to,
      },
    },
    select: {
      id: true,
      userId: true,
      paymentAmount: true,
      status: true,
    },
  });

  if (memberships.length === 0) return 0;

  const payments = await db.paymentTransaction.findMany({
    where: {
      membershipId: { in: memberships.map((membership) => membership.id) },
      purpose: "membership",
      status: "paid",
      paidAt: {
        not: null,
        lt: period.to,
      },
    },
    select: {
      membershipId: true,
      userId: true,
      purpose: true,
      status: true,
      amount: true,
      paidAt: true,
    },
  });

  // The reporting period is determined by the membership sale/start date.
  // A payment is evidence only if settled before that period ends.
  // Duplicate or conflicting payments are excluded pending review.
  return verifiedMembershipRevenue(memberships, payments).revenue;
}
/**
 * Friend-offer shares where each friend pays herself (independent groups).
 * They have no UserMembership, so the membership revenue above never sees them.
 * Counted only once the group settled (posted FriendOfferPayment journal), by payment date.
 */
async function getVerifiedFriendOfferPeriod(period: RevenuePeriod) {
  const payments = await db.paymentTransaction.findMany({
    where: {
      purpose: "membership",
      status: "paid",
      membershipId: null,
      paidAt: { gte: period.from, lt: period.to },
      independentFriendEntitlement: { isNot: null },
    },
    select: { id: true, amount: true },
  });
  if (payments.length === 0) return 0;
  const journals = await db.journal.findMany({
    where: {
      referenceType: "FriendOfferPayment",
      status: "posted",
      referenceId: { in: payments.map((p) => p.id) },
    },
    select: { referenceId: true },
  });
  const settled = new Set(journals.map((j) => j.referenceId));
  const total = payments.filter((p) => settled.has(p.id)).reduce((sum, p) => sum + p.amount, 0);
  return Math.round(total * 100) / 100;
}

async function getOperationalRevenue(period: RevenuePeriod) {
  const [
    storeSales,
    storeReturns,
    bookings,
  ] = await Promise.all([
    db.order.aggregate({
      where: {
        businessUnit: "store",
        confirmedAt: {
          not: null,
          gte: period.from,
          lt: period.to,
        },
        inventoryDeducted: true,
        // Every completed sale still standing: confirmed through delivered,
        // including ready_to_ship / shipped_to_courier / in_transit.
        status: {
          notIn: ["pending", "cancelled", "returned"],
        },
      },
      _sum: { total: true },
    }),

    db.order.aggregate({
      where: {
        businessUnit: "store",
        // Display only: sales of this period that were later cancelled or returned.
        // They are already left out of the gross above (cancel/return clears
        // inventoryDeducted), so they must not be subtracted a second time.
        status: { in: ["cancelled", "returned"] },
        confirmedAt: {
          not: null,
          gte: period.from,
          lt: period.to,
        },
      },
      _sum: { total: true },
    }),


    db.booking.aggregate({
      where: {
        status: { in: ["confirmed", "attended"] },
        // Entitlement-backed bookings must not create a second sale.
        userMembershipId: null,
        offerBoxEntitlementId: null,
        friendOfferEntitlementId: null,
        isMakeup: false,
        createdAt: {
          gte: period.from,
          lt: period.to,
        },
      },
      _sum: { paidAmount: true },
    }),
  ]);

  const storeGrossRevenue = storeSales._sum.total ?? 0;
  const storeReturnsTotal = storeReturns._sum.total ?? 0;
  const storeRevenue = storeGrossRevenue;

  const bookingRevenue =
    bookings._sum.paidAmount ?? 0;

  const offerBox = await getVerifiedOfferBoxPeriod(period);
  const membershipRevenue = await getVerifiedMembershipPeriod(period);
  const friendOfferRevenue = await getVerifiedFriendOfferPeriod(period);

  const clubRevenue =
    membershipRevenue + bookingRevenue + offerBox.revenue + friendOfferRevenue;

  return {
    storeRevenue,
    storeCancelledOrReturned: storeReturnsTotal,
    membershipRevenue,
    bookingRevenue,
    offerBoxRevenue: offerBox.revenue,
    offerBoxCollected: offerBox.collected,
    friendOfferRevenue,
    clubRevenue,
    totalRevenue: storeRevenue + clubRevenue,
  };
}

const STORE_PURPOSES = ["order", "store_guest_checkout"];

/**
 * Money actually taken this month, split by drawer, for the gym and for the store.
 *  - Gym online  = every successful Paymob payment that isn't a store order (matches the Paymob dashboard).
 *  - Gym cash    = subscriptions / paid classes taken by hand (cash, InstaPay, manual).
 *  - Store       = standing store sales of the month by their payment method (COD = cash).
 */
async function getCollections(period: RevenuePeriod) {
  const [gymOnline, manualMemberships, cashBookings, storeOrders] = await Promise.all([
    db.paymentTransaction.aggregate({
      where: {
        status: "paid",
        provider: "paymob",
        purpose: { notIn: [...STORE_PURPOSES, "wallet_topup"] },
        paidAt: { gte: period.from, lt: period.to },
      },
      _sum: { amount: true },
    }),
    db.userMembership.findMany({
      where: {
        status: { in: ["active", "expired"] },
        startDate: { gte: period.from, lt: period.to },
        paymentAmount: { gt: 0 },
      },
      select: { paymentAmount: true, paymentMethod: true },
    }),
    db.booking.findMany({
      where: {
        status: { in: ["confirmed", "attended"] },
        paidAmount: { gt: 0 },
        userMembershipId: null,
        offerBoxEntitlementId: null,
        friendOfferEntitlementId: null,
        isMakeup: false,
        createdAt: { gte: period.from, lt: period.to },
      },
      select: { paidAmount: true, paymentMethod: true },
    }),
    db.order.findMany({
      where: {
        businessUnit: "store",
        confirmedAt: { not: null, gte: period.from, lt: period.to },
        inventoryDeducted: true,
        status: { notIn: ["pending", "cancelled", "returned"] },
      },
      select: { total: true, paymentMethod: true, paymentTransactions: { where: { status: "paid" }, take: 1, select: { provider: true } } },
    }),
  ]);

  const gymCash =
    splitByChannel(manualMemberships, (m) => Number(m.paymentAmount ?? 0), (m) => collectionChannel(m.paymentMethod)).cash +
    splitByChannel(cashBookings, (b) => b.paidAmount, (b) => collectionChannel(b.paymentMethod)).cash;
  const store = splitByChannel(
    storeOrders,
    (o) => o.total,
    (o) => collectionChannel(o.paymentMethod, o.paymentTransactions[0]?.provider),
  );
  const r = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const gymOnlineTotal = r(gymOnline._sum.amount ?? 0);
  return {
    gym: { cash: r(gymCash), online: gymOnlineTotal, total: r(gymCash + gymOnlineTotal) },
    store,
  };
}

/** An extra count must never take the whole dashboard down. */
async function countOrZero(read: () => Promise<number>) {
  try {
    return await read();
  } catch {
    return 0;
  }
}

export async function GET() {
  const err = await checkAdmin();
  if (err) return err;

  const now = new Date();

  const dashboardTimezone = "Africa/Cairo";

  const currentLocalParts = new Intl.DateTimeFormat("en-US", {
    timeZone: dashboardTimezone,
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);

  const currentYear = Number(
    currentLocalParts.find((part) => part.type === "year")?.value,
  );

  const currentMonth = Number(
    currentLocalParts.find((part) => part.type === "month")?.value,
  );

  if (!currentYear || !currentMonth) {
    throw new Error("invalid_dashboard_local_date");
  }

  const currentPeriod = localMonthUtcRange(
    currentYear,
    currentMonth,
    dashboardTimezone,
  );

  const [
    totalMembers,
    activeSubscriptions,
    pendingOrders,
    totalClasses,
    totalProducts,
    openComplaints,
    currentRevenue,
    recentOrders,
    recentUsers,
    recentComplaints,
  ] = await Promise.all([
    db.user.count({
      where: { role: "member" },
    }),

    db.userMembership.count({
      where: {
        status: "active",
        endDate: { gt: now },
      },
    }),

    db.order.count({
      where: { status: "pending" },
    }),

    db.class.count(),

    db.product.count({
      where: { isActive: true },
    }),

    db.complaint.count({
      where: {
        status: { in: ["open", "in-progress"] },
      },
    }),

    getOperationalRevenue(currentPeriod),

    db.order.findMany({
      orderBy: { createdAt: "desc" },
      take: 3,
      include: {
        user: { select: { name: true } },
      },
    }),

    db.user.findMany({
      where: { role: "member" },
      orderBy: { createdAt: "desc" },
      take: 3,
    }),

    db.complaint.findMany({
      orderBy: { createdAt: "desc" },
      take: 3,
      include: {
        user: { select: { name: true } },
      },
    }),
  ]);

  const collections = await getCollections(currentPeriod).catch(() => null);

  // Last 6 complete/current calendar months.
  const monthlyData: {
    month: string;
    revenue: number;
  }[] = [];

  for (let i = 5; i >= 0; i -= 1) {
    const monthCursor = new Date(
      Date.UTC(currentYear, currentMonth - 1 - i, 1),
    );

    const year = monthCursor.getUTCFullYear();
    const month = monthCursor.getUTCMonth() + 1;

    const period = localMonthUtcRange(
      year,
      month,
      dashboardTimezone,
    );

    const revenue = await getOperationalRevenue(period);

    monthlyData.push({
      month: MONTHS_AR[month - 1],
      revenue: revenue.totalRevenue,
    });
  }

  // Source of truth: live UserMembership rows.
  // Do NOT exclude a live subscription just because the plan itself
  // was later disabled for new sales.
  const activeMembershipRows = await db.userMembership.findMany({
    where: {
      status: "active",
      endDate: { gt: now },
    },
    select: {
      membershipId: true,
      membership: {
        select: { name: true },
      },
    },
  });

  const distributionMap = new Map<string, number>();

  for (const row of activeMembershipRows) {
    const name = row.membership.name;
    distributionMap.set(name, (distributionMap.get(name) ?? 0) + 1);
  }

  const planDistribution = [...distributionMap.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const activity = [
    ...recentUsers.map((user) => ({
      type: "member",
      text: `عضو جديد: ${user.name ?? user.email}`,
      time: user.createdAt,
    })),

    ...recentOrders.map((order) => ({
      type: "order",
      text: `طلب جديد من ${order.user?.name ?? order.recipientName ?? "ضيف المتجر"} (${order.total.toLocaleString("ar-EG")} ج.م)`,
      time: order.createdAt,
    })),

    ...recentComplaints.map((complaint) => ({
      type: "complaint",
      text: `شكوى من ${complaint.user.name ?? "—"}: ${complaint.subject}`,
      time: complaint.createdAt,
    })),
  ]
    .sort((a, b) => b.time.getTime() - a.time.getTime())
    .slice(0, 8);

  return NextResponse.json({
    totalMembers,

    // This is deliberately named as subscriptions, not people.
    // Running rights of every kind: memberships, friends-offer shares, activated offer boxes.
    activeMembers:
      activeSubscriptions +
      (await countOrZero(() => db.friendOfferEntitlement.count({ where: { status: "active", endDate: { gt: now } } }))) +
      (await countOrZero(() => db.offerBoxEntitlement.count({ where: { status: "active", endDate: { gt: now }, purchase: { status: "redeemed", redeemedUserMembershipId: null } } }))),

    pendingOrders,
    totalClasses,
    totalProducts,
    openComplaints,

    monthlyRevenue: currentRevenue.totalRevenue,

    revenueBreakdown: {
      clubRevenue: currentRevenue.clubRevenue,
      membershipRevenue:
        currentRevenue.membershipRevenue,
      bookingRevenue:
        currentRevenue.bookingRevenue,
      storeRevenue:
        currentRevenue.storeRevenue,
      offerBoxRevenue: currentRevenue.offerBoxRevenue,
      offerBoxCollected: currentRevenue.offerBoxCollected,
      friendOfferRevenue: currentRevenue.friendOfferRevenue,
    },

    collections,
    monthlyData,
    planDistribution,

    activity: activity.map((entry) => ({
      ...entry,
      time: entry.time.toISOString(),
    })),
  });
}
