import { calculateClubSalesAndOfferCollections } from "@/lib/accounting/club-sales-collection-summary";
import { storeCollectionsForPeriod } from "@/lib/accounting/store-collections";
import { collectionChannel, splitByChannel } from "@/lib/accounting/collection-channel";
import { readOfferBoxCollection } from "@/lib/offer-box/collection-read-model";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import {
  parseDateStart,
  parseDateEnd,
  createDateRangeFilter,
  calculateStoreAccounting,
} from "@/lib/accounting-report-service";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dbx = db as any;

type BusinessUnit = "store" | "club";
type FeeRuleCategory = "platform" | "external_service" | "other";

type ClubSaleType =
  | "membership"
  | "offer"
  | "package"
  | "direct_offer"
  | "offer_box"
  | "friend_offer"
  | "student_friend_offer"
  | "booking"
  | "free"
  | "wallet_topup";

const CLUB_SALE_LABEL: Record<ClubSaleType, string> = {
  membership: "اشتراك عادي",
  offer: "اشتراك بعرض",
  package: "باقة",
  direct_offer: "عرض مباشر",
  offer_box: "بوكس العروض",
  friend_offer: "عرض الصحاب",
  student_friend_offer: "عرض صحاب الطلبة",
  booking: "حجز حصة",
  free: "مجاني / هدية",
  wallet_topup: "شحن محفظة",
};

const CLUB_SALE_PREFIX: Record<ClubSaleType, string> = {
  membership: "MS",
  offer: "OF",
  package: "PK",
  direct_offer: "DO",
  offer_box: "BX",
  friend_offer: "FR",
  student_friend_offer: "ST",
  booking: "BK",
  free: "GF",
  wallet_topup: "WL",
};

function isoOf(value: Date | null | undefined) {
  return value instanceof Date && Number.isFinite(value.getTime()) ? value.toISOString() : new Date(0).toISOString();
}

function invoiceNo(type: ClubSaleType, id: string) {
  return `${CLUB_SALE_PREFIX[type]}-${id.slice(-6).toUpperCase()}`;
}

function boxKindToSaleType(kind: string | null | undefined): ClubSaleType {
  if (kind === "package") return "package";
  if (kind === "direct_offer") return "direct_offer";
  if (kind === "friend_offer") return "friend_offer";
  return "offer_box";
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

async function getPointValue() {
  const record = await db.siteContent.findUnique({
    where: { section: "reward_settings" },
  });
  if (!record) return 0.1;
  try {
    const parsed = JSON.parse(record.content) as { pointValueEGP?: number };
    return typeof parsed.pointValueEGP === "number"
      ? parsed.pointValueEGP
      : 0.1;
  } catch {
    return 0.1;
  }
}

function normalizeUnit(
  value: unknown,
  fallback: BusinessUnit = "store",
): BusinessUnit {
  return value === "club" ? "club" : fallback;
}

function matchesFeeRule(
  rule: {
    businessUnit: string;
    appliesToPurpose: string;
    provider: string | null;
    paymentMethod: string | null;
  },
  entry: {
    businessUnit: BusinessUnit;
    purpose: string;
    provider?: string | null;
    paymentMethod?: string | null;
  },
) {
  if (!(
    rule.businessUnit === "both" || rule.businessUnit === entry.businessUnit
  ))
    return false;
  if (!(
    rule.appliesToPurpose === "all" || rule.appliesToPurpose === entry.purpose
  ))
    return false;
  if (rule.provider && rule.provider !== (entry.provider ?? null)) return false;
  if (
    rule.paymentMethod &&
    rule.paymentMethod !== (entry.paymentMethod ?? null)
  )
    return false;
  return true;
}

function calcRuleAmount(
  rule: { rateType: string; rateValue: number },
  baseAmount: number,
) {
  if (rule.rateType === "fixed") return round2(rule.rateValue);
  return round2((baseAmount * rule.rateValue) / 100);
}

export async function GET(request: Request) {
  const guard = await requireAdminFeature("accounting");
  if ("error" in guard) return guard.error;

  const { searchParams } = new URL(request.url);
  const from = parseDateStart(searchParams.get("from"));
  const to = parseDateEnd(searchParams.get("to"));

  const [
    feeRules,
    expenses,
    orders,
    cancelledOrders,
    purchaseInvoices,
    orderMovements,
    memberships,
    bookings,
    rewardPoints,
    rewardHistory,
    paymentTransactions,
    pointValueEGP,
    partnerCommissions,
    agentCommissions,
    staffCommissions,
    salesAgentCommissions,
    managerCommissions,
    managerPartnerCommissions,
    contractsManagers,
  ] = await Promise.all([
    db.accountingFeeRule.findMany({
      orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
    }),
    db.accountingExpense.findMany({
      where: createDateRangeFilter("expenseDate", from, to),
      orderBy: { expenseDate: "desc" },
    }),
    // ═══════════════════════════════════════════════════════════════════════
    // SALE ORDERS: Recognize revenue on Order.confirmedAt (completion event)
    // ═══════════════════════════════════════════════════════════════════════
    // Eligible sales must have:
    // - businessUnit = "store"
    // - confirmedAt NOT NULL (atomic sale completion timestamp)
    // - inventoryDeducted = true (physical stock converted)
    // - status in valid completed-sale states
    //
    // Recognition period: Order.confirmedAt in [from, to)
    // ═══════════════════════════════════════════════════════════════════════
    db.order.findMany({
      where: {
        businessUnit: "store",
        confirmedAt: { not: null }, // Must have completion event timestamp
        inventoryDeducted: true, // Must have converted stock
        // A sale later cancelled stays a sale on its own day; the cancellation is counted as a return on its day
        // (same rule as calculateStoreAccounting), so cancelled orders are not left out here.
        status: { notIn: ["pending", "returned"] },
        ...createDateRangeFilter("confirmedAt", from, to), // EVENT-BASED recognition
      },
      include: {
        user: { select: { name: true } },
        items: { include: { product: { select: { name: true } } } },
        paymentTransactions: {
          where: { status: "paid" },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { provider: true, paymentMethod: true, amount: true },
        },
      },
      orderBy: { confirmedAt: "desc" },
    }),
    // ═══════════════════════════════════════════════════════════════════════
    // RETURN ORDERS: Recognize returns on Order.cancelledAt (cancellation event)
    // ═══════════════════════════════════════════════════════════════════════
    // Valid returns must have:
    // - businessUnit = "store"
    // - status = "cancelled"
    // - cancelledAt NOT NULL (cancellation event timestamp)
    // - inventoryDeducted = true (was previously a completed sale)
    //
    // Recognition period: Order.cancelledAt in [from, to)
    //
    // Pre-payment cancellations excluded by inventoryDeducted check
    // ═══════════════════════════════════════════════════════════════════════
    db.order.findMany({
      where: {
        businessUnit: "store",
        status: "cancelled",
        cancelledAt: { not: null }, // Must have cancellation event timestamp
        inventoryDeducted: true, // Must have been a completed sale (excludes pre-payment cancellations)
        ...createDateRangeFilter("cancelledAt", from, to), // EVENT-BASED recognition
      },
      include: {
        user: { select: { name: true } },
        items: { include: { product: { select: { name: true } } } },
      },
      orderBy: { cancelledAt: "desc" },
    }),
    db.purchaseInvoice.findMany({
      where: {
        status: "posted",
        ...createDateRangeFilter("invoiceDate", from, to),
      },
      include: {
        supplier: {
          select: {
            name: true,
          },
        },
        receipts: {
          where: {
            status: "posted",
          },
          include: {
            items: {
              include: {
                product: {
                  select: {
                    name: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
    }),
    // Inventory movements will be fetched AFTER orders to ensure COGS integrity
    // (see COGS calculation below - movements must be reconciled to actual store orders)
    Promise.resolve([]), // Placeholder - replaced with order-reconciled movements below
    db.userMembership.findMany({
      where: {
        status: { in: ["active", "expired"] },
        ...createDateRangeFilter("startDate", from, to),
      },
      include: {
        user: { select: { name: true } },
        membership: {
          select: {
            name: true,
            kind: true,
            walletBonus: true,
            price: true,
            priceAfter: true,
          },
        },
      },
      orderBy: { startDate: "desc" },
    }),
    db.booking.findMany({
      where: {
        status: { in: ["confirmed", "attended"] },
        // Sessions booked from a membership / box / friends right are not a second sale.
        userMembershipId: null,
        offerBoxEntitlementId: null,
        friendOfferEntitlementId: null,
        isMakeup: false,
        ...createDateRangeFilter("createdAt", from, to),
      },
      include: {
        user: { select: { name: true } },
        schedule: {
          include: {
            class: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.rewardPoints.findMany({ select: { points: true } }),
    db.rewardHistory.findMany({
      where: createDateRangeFilter("createdAt", from, to),
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    // Every successful payment of the period, by the moment it was paid.
    db.paymentTransaction.findMany({
      where: {
        status: "paid",
        OR: [
          createDateRangeFilter("paidAt", from, to) ?? { paidAt: { not: null } },
          { paidAt: null, ...(createDateRangeFilter("createdAt", from, to) ?? {}) },
        ],
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        purpose: true,
        provider: true,
        paymentMethod: true,
        amount: true,
        businessUnit: true,
        createdAt: true,
        paidAt: true,
        orderId: true,
        membershipId: true,
        user: { select: { name: true } },
        independentFriendEntitlement: { select: { id: true } },
        offerBoxPurchase: { select: { id: true, status: true, commercialKind: true } },
        order: { select: { status: true } },
      },
    }),
    getPointValue(),
    // Partner commissions earned in period (by subscription startDate)
    db.partnerCommission.findMany({
      where: {
        userMembership: createDateRangeFilter("startDate", from, to),
      },
      select: { amount: true, status: true },
    }),
    // Agent commissions earned in period (by membership startDate)
    db.agentCommission.findMany({
      where: {
        userMembership: createDateRangeFilter("startDate", from, to),
      },
      select: { amount: true, status: true },
    }),
    db.staffCommission.findMany({
      where: createDateRangeFilter("createdAt", from, to),
      select: {
        id: true,
        staffUserId: true,
        amount: true,
        status: true,
        settledAt: true,
        createdAt: true,
        staffUser: {
          select: { id: true, name: true, email: true },
        },
        userMembership: {
          select: {
            user: { select: { name: true, email: true } },
            membership: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    dbx.salesAgentCommission.findMany({
      where: createDateRangeFilter("createdAt", from, to),
      include: {
        agent: {
          select: {
            id: true,
            name: true,
            managerId: true,
            manager: { select: { id: true, name: true } },
          },
        },
        userMembership: {
          include: {
            user: { select: { name: true, email: true } },
            membership: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    dbx.managerCommission.findMany({
      where: createDateRangeFilter("createdAt", from, to),
      include: {
        manager: { select: { id: true, name: true } },
        agentCommission: {
          include: {
            agent: { select: { id: true, name: true } },
            userMembership: {
              include: {
                user: { select: { name: true, email: true } },
                membership: { select: { name: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    dbx.managerPartnerCommission.findMany({
      where: createDateRangeFilter("createdAt", from, to),
      include: {
        manager: { select: { id: true, name: true } },
        partnerCommission: {
          include: {
            partner: { select: { id: true, name: true } },
            userMembership: {
              include: {
                user: { select: { name: true, email: true } },
                membership: { select: { name: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    dbx.contractsManager.findMany({
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        agents: {
          include: {
            user: {
              select: { id: true, name: true, email: true, phone: true },
            },
            commissions: { select: { amount: true, status: true } },
          },
          orderBy: { createdAt: "desc" },
        },
        managedPartners: {
          include: {
            user: {
              select: { id: true, name: true, email: true, phone: true },
            },
            commissions: { select: { amount: true, status: true } },
          },
          orderBy: { createdAt: "desc" },
        },
        commissions: { select: { amount: true, status: true } },
        partnerCommissions: { select: { amount: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const storeExpenses = expenses.filter(
    (expense) => expense.businessUnit === "store",
  );
  const clubExpenses = expenses.filter(
    (expense) => expense.businessUnit === "club",
  );
  const activeFeeRules = feeRules.filter((rule) => rule.isActive);

  const storeOrderRows = orders.map((order) => {
    const payment = order.paymentTransactions[0] ?? null;
    const vatTotal = round2(
      order.items.reduce((sum, item) => sum + (item.vatAmount ?? 0), 0),
    );
    return {
      id: order.id,
      date: order.confirmedAt!.toISOString(), // Sale event timestamp (confirmed! because query filters confirmedAt NOT NULL)
      customerName: order.user?.name ?? order.recipientName ?? "ضيف المتجر",
      items: order.items.map((item) => item.product.name).join("، "),
      paymentMethod: order.paymentMethod,
      provider: payment?.provider ?? null,
      subtotal: order.subtotal,
      shippingFee: order.shippingFee,
      total: order.total,
      vatTotal,
      status: order.status,
    };
  });

  const storeGrossSales = round2(
    storeOrderRows.reduce((sum, order) => sum + order.total, 0),
  );
  const storeVatCollected = round2(
    storeOrderRows.reduce((sum, order) => sum + order.vatTotal, 0),
  );
  const storeShippingRevenue = round2(
    storeOrderRows.reduce((sum, order) => sum + order.shippingFee, 0),
  );
  const storeDiscounts = round2(
    orders.reduce((sum, order) => sum + order.discountTotal, 0),
  );
  const storePurchaseInvoicesTotal = round2(
    purchaseInvoices.reduce(
      (sum, invoice) => sum + Number(invoice.totalAmount),
      0,
    ),
  );
  const storeExpensesTotal = round2(
    storeExpenses.reduce((sum, expense) => sum + expense.amount, 0),
  );

  // Returns: cancelled orders that were previously completed sales
  const storeReturnRows = cancelledOrders.map((order) => ({
    id: order.id,
    date: order.cancelledAt!.toISOString(), // Return event timestamp (confirmed! because query filters cancelledAt NOT NULL)
    customerName: order.user?.name ?? order.recipientName ?? "ضيف المتجر",
    items: order.items.map((item) => item.product.name).join("، "),
    paymentMethod: order.paymentMethod,
    total: order.total,
  }));
  const storeReturnsTotal = round2(
    storeReturnRows.reduce((sum, r) => sum + r.total, 0),
  );

  // Net sales = gross sales - returns
  const storeSalesRevenue = round2(storeGrossSales - storeReturnsTotal);

  // ═════════════════════════════════════════════════════════════════════════════
  // COGS CALCULATION — USES SHARED ACCOUNTING SERVICE
  // ═════════════════════════════════════════════════════════════════════════════
  // Call shared calculateStoreAccounting for COGS (production logic shared with tests)
  // This correctly splits sale and return movements to prevent period mixing
  // ═════════════════════════════════════════════════════════════════════════════
  const accountingMetrics = await calculateStoreAccounting(from, to, db);
  const storeCOGS = accountingMetrics.cogs;

  const storeFeeEntries = storeOrderRows.flatMap((order) =>
    activeFeeRules
      .filter((rule) =>
        matchesFeeRule(rule, {
          businessUnit: "store",
          purpose: "order",
          provider: order.provider,
          paymentMethod: order.paymentMethod,
        }),
      )
      .map((rule) => ({
        ruleId: rule.id,
        label: rule.label,
        category: rule.category as FeeRuleCategory,
        amount: calcRuleAmount(rule, order.total),
      })),
  );
  const storeFeeTotal = round2(
    storeFeeEntries.reduce((sum, item) => sum + item.amount, 0),
  );
  // ── What we owe the shops (marketplace products) ─────────────────────────
  // A shop's share is a cost of the sale, counted on the sale day like stock cost (paying the shop later in a
  // settlement only clears that debt, so it is not counted again). A cancelled order gives it back on its return day.
  // A shop that turned an order down ("rejected") is not owed anything for it.
  const sumShopDue = async (orderIds: string[]) => {
    if (orderIds.length === 0) return 0;
    const agg = await db.supplierFulfillment.aggregate({
      // ...nor a part cancelled on its own while the order went on (that shop got nothing to sell).
      where: {
        orderId: { in: orderIds },
        status: { not: "rejected" },
        NOT: { status: "cancelled", order: { status: { notIn: ["cancelled", "returned"] } } },
      },
      _sum: { supplierTotal: true },
    });
    return Number(agg._sum.supplierTotal ?? 0);
  };
  const storeShopDue = round2(
    (await sumShopDue(orders.map((order) => order.id))) -
      (await sumShopDue(cancelledOrders.map((order) => order.id))),
  );

  // ── Delivery cost: our couriers' fee / the shipping company's charge per order ──
  // Counted on the sale day; it stays even if the order is later cancelled (the trip was paid for).
  // ...plus our couriers' fee for collecting returns from customers (on the day they collected them).
  const returnPickupFees = await db.returnRequest
    .aggregate({ where: { pickupFee: { gt: 0 }, pickedFromCustomerAt: { not: null }, ...createDateRangeFilter("pickedFromCustomerAt", from, to) }, _sum: { pickupFee: true } })
    .then((r) => Number(r._sum.pickupFee ?? 0))
    .catch(() => 0);
  const storeDeliveryCost = round2(
    orders.reduce((sum, order) => sum + Number(order.courierShippingCost ?? 0), 0) + returnPickupFees,
  );

  const storeGrossProfit = round2(storeSalesRevenue - storeCOGS - storeShopDue);
  const storeNetProfit = round2(
    storeGrossProfit - storeExpensesTotal - storeFeeTotal - storeDeliveryCost,
  );

  const paidMembershipEvidence =
    memberships.length > 0
      ? await db.paymentTransaction.findMany({
          where: {
            membershipId: {
              in: memberships.map((membership) => membership.id),
            },
            status: "paid",
            purpose: "membership",
          },
          select: {
            membershipId: true,
            purpose: true,
            amount: true,
            provider: true,
          },
        })
      : [];

  const paidMembershipEvidenceById = new Map<
    string,
    typeof paidMembershipEvidence
  >();

  for (const payment of paidMembershipEvidence) {
    if (!payment.membershipId) continue;

    const evidence =
      paidMembershipEvidenceById.get(payment.membershipId) ?? [];

    evidence.push(payment);
    paidMembershipEvidenceById.set(payment.membershipId, evidence);
  }

  const accountingMemberships = memberships.filter((membership) => {
    const paymentAmount = Number(membership.paymentAmount ?? 0);
    if (paymentAmount <= 0) return true;

    const paymentMethod = String(membership.paymentMethod ?? "")
      .trim()
      .toLowerCase();

    if (paymentMethod !== "paymob" && paymentMethod !== "offer") {
      return true;
    }

    const paidEvidence =
      paidMembershipEvidenceById.get(membership.id) ?? [];

    return paidEvidence.some(
      (payment) =>
        payment.purpose === "membership" &&
        Math.abs(Number(payment.amount) - paymentAmount) < 0.000001,
    );
  });
  // What kind of sale each membership invoice is, so the reviewer sees it at a glance.
  const accountingMembershipIds = accountingMemberships.map((m) => m.id);
  const [friendMembershipLinks, boxMembershipLinks] = accountingMembershipIds.length
    ? await Promise.all([
        db.friendOfferParticipant.findMany({
          where: { userMembershipId: { in: accountingMembershipIds } },
          select: {
            userMembershipId: true,
            group: { select: { config: { select: { offer: { select: { title: true, requiresEgyptianNationalId: true } } } } } },
          },
        }),
        db.offerBoxPurchase.findMany({
          where: { redeemedUserMembershipId: { in: accountingMembershipIds } },
          select: { redeemedUserMembershipId: true, commercialKind: true },
        }),
      ])
    : [[], []];
  const friendLinkByMembership = new Map(friendMembershipLinks.map((l) => [l.userMembershipId!, l]));
  const boxLinkByMembership = new Map(boxMembershipLinks.map((l) => [l.redeemedUserMembershipId!, l]));
  const membershipSaleType = (membership: (typeof accountingMemberships)[number]): ClubSaleType => {
    const friend = friendLinkByMembership.get(membership.id);
    if (friend) return friend.group.config.offer.requiresEgyptianNationalId ? "student_friend_offer" : "friend_offer";
    const box = boxLinkByMembership.get(membership.id);
    if (box) return boxKindToSaleType(box.commercialKind);
    if (Number(membership.paymentAmount ?? 0) <= 0) return "free";
    if (membership.membership.kind === "package") return "package";
    if (membership.offerId || membership.offerTitle) return "offer";
    return "membership";
  };

  const membershipRows = accountingMemberships.map((membership) => {
    const saleType = membershipSaleType(membership);
    return {
      id: membership.id,
      invoiceNo: invoiceNo(saleType, membership.id),
      date: membership.startDate.toISOString(),
      customerName: membership.user.name ?? "مشتركة",
      membershipName: membership.membership.name,
      paymentAmount: membership.paymentAmount,
      // An offer/online subscription shows the real channel it was paid through (Paymob), not «عرض».
      paymentMethod: (paidMembershipEvidenceById.get(membership.id) ?? []).some(
        (p) => p.provider === "paymob" && Math.abs(Number(p.amount) - Number(membership.paymentAmount ?? 0)) < 0.000001,
      )
        ? "paymob"
        : membership.paymentMethod ?? "cash",
      walletBonus: membership.membership.walletBonus ?? 0,
      status: membership.status,
      offerTitle: membership.offerTitle,
      saleType,
      saleTypeLabel: CLUB_SALE_LABEL[saleType],
    };
  });
  const bookingRows = bookings.map((booking) => ({
    id: booking.id,
    invoiceNo: invoiceNo("booking", booking.id),
    date: booking.createdAt.toISOString(),
    customerName: booking.user.name ?? "مشتركة",
    className: booking.schedule.class.name,
    paymentMethod: booking.paymentMethod,
    paidAmount: booking.paidAmount,
    status: booking.status,
  }));

  const membershipRevenue = round2(
    membershipRows.reduce((sum, row) => sum + row.paymentAmount, 0),
  );
  const bookingRevenue = round2(
    bookingRows.reduce((sum, row) => sum + row.paidAmount, 0),
  );
  // Independent Offer Box financial read model.
  // Collection date and revenue recognition date
  // are deliberately separate events.

  const offerPurchases = await db.offerBoxPurchase.findMany({
    where: {
      redeemedUserMembershipId: null,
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
      commercialKind: true,
      paidAt: true,
      createdAt: true,
      user: {
        select: { name: true },
      },
    },
  });

  const offerPaymentIds = offerPurchases.flatMap(
    (purchase) =>
      purchase.paymentTransactionId
        ? [purchase.paymentTransactionId]
        : [],
  );

  const offerPayments = offerPaymentIds.length
    ? await db.paymentTransaction.findMany({
        where: { id: { in: offerPaymentIds } },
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

  const offerPaymentMap = new Map(
    offerPayments.map((payment) => [payment.id, payment]),
  );

  const independentCollections = offerPurchases.map(
    (purchase) => ({
      ...readOfferBoxCollection(
        purchase,
        (() => {
          const candidate = purchase.paymentTransactionId
            ? offerPaymentMap.get(purchase.paymentTransactionId) ?? null
            : null;
          return candidate?.userId === purchase.userId
            ? { ...candidate, userId: candidate.userId }
            : null;
        })(),
      ),
      customerName: purchase.user.name ?? "—",
    }),
  );

  const inReportPeriod = (value: string | null) => {
    if (!value) return false;

    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) return false;
    if (from && date < from) return false;
    if (to && date >= to) return false; // half-open period, same as every query

    return true;
  };

  const offerCollectionRows = independentCollections.filter(
    (row) =>
      row.confirmedPaidAmount > 0 &&
      inReportPeriod(row.paidAt),
  );

  const offerBoxCollected = round2(
    offerCollectionRows.reduce(
      (sum, row) => sum + row.confirmedPaidAmount,
      0,
    ),
  );

  // Use the existing posted activation journals.
  // Do not treat a paid but unredeemed purchase
  // as recognized service revenue.

  const offerJournalIds = independentCollections
    .filter(
      (row) =>
        row.status === "redeemed" &&
        row.confirmedPaidAmount > 0,
    )
    .map((row) => row.id);

  const offerJournals = offerJournalIds.length
    ? await db.journal.findMany({
        where: {
          referenceType: "OfferBoxPurchase",
          referenceId: { in: offerJournalIds },
          status: "posted",
          ...createDateRangeFilter("createdAt", from, to),
        },
        select: {
          id: true,
          referenceId: true,
          createdAt: true,
        },
      })
    : [];

  const activationJournalIds = offerJournals.map(
    (journal) => journal.id,
  );

  const offerRevenueEntries = activationJournalIds.length
    ? await db.journalEntry.findMany({
        where: {
          journalId: { in: activationJournalIds },
          account: { code: "4020" },
        },
        select: {
          journalId: true,
          debit: true,
          credit: true,
        },
      })
    : [];

  const collectionById = new Map(
    independentCollections.map((row) => [row.id, row]),
  );

  const offerRevenueRows = offerJournals.flatMap(
    (journal) => {
      const purchase = collectionById.get(journal.referenceId);

      if (!purchase) return [];

      const revenue = round2(
        offerRevenueEntries
          .filter((entry) => entry.journalId === journal.id)
          .reduce(
            (sum, entry) =>
              sum + Number(entry.credit) - Number(entry.debit),
            0,
          ),
      );

      if (
        revenue <= 0 ||
        Math.round(revenue * 100) !==
          Math.round(purchase.confirmedPaidAmount * 100)
      ) {
        return [];
      }

      return [{
        ...purchase,
        journalId: journal.id,
        recognizedAt: journal.createdAt.toISOString(),
        revenue,
      }];
    },
  );

  const offerBoxRevenue = round2(
    offerRevenueRows.reduce(
      (sum, row) => sum + row.revenue,
      0,
    ),
  );

  const offerBoxUnverifiedCount = independentCollections.filter(
    (row) =>
      row.needsFinancialReview &&
      inReportPeriod(row.paidAt ?? row.createdAt),
  ).length;

  const offerBoxJournalReviewCount =
    offerJournals.length - offerRevenueRows.length;

  // ── Friends offer shares where each friend paid her own part (independent groups) ──
  // They have no UserMembership, so the membership invoices never showed them.
  // Revenue once the group settled (posted FriendOfferPayment journal); before that it is
  // money collected and waiting for the group.
  const friendPayments = await db.paymentTransaction.findMany({
    where: {
      status: "paid",
      purpose: "membership",
      membershipId: null,
      independentFriendEntitlement: { isNot: null },
      ...createDateRangeFilter("paidAt", from, to),
    },
    select: {
      id: true,
      amount: true,
      paymentMethod: true,
      provider: true,
      paidAt: true,
      createdAt: true,
      user: { select: { name: true } },
      independentFriendEntitlement: {
        select: {
          id: true,
          status: true,
          participant: {
            select: {
              role: true,
              group: { select: { config: { select: { offer: { select: { title: true, requiresEgyptianNationalId: true } } } } } },
            },
          },
        },
      },
    },
    orderBy: { paidAt: "desc" },
  });
  const friendJournals = friendPayments.length
    ? await db.journal.findMany({
        where: { referenceType: "FriendOfferPayment", status: "posted", referenceId: { in: friendPayments.map((p) => p.id) } },
        select: { referenceId: true },
      })
    : [];
  const settledFriendPayments = new Set(friendJournals.map((j) => j.referenceId));
  const friendRows = friendPayments.filter((payment) => payment.independentFriendEntitlement).map((payment) => {
    const offer = payment.independentFriendEntitlement?.participant?.group?.config?.offer;
    const saleType: ClubSaleType = offer?.requiresEgyptianNationalId ? "student_friend_offer" : "friend_offer";
    const settled = settledFriendPayments.has(payment.id);
    return {
      id: payment.id,
      invoiceNo: invoiceNo(saleType, payment.id),
      date: isoOf(payment.paidAt ?? payment.createdAt),
      customerName: payment.user?.name ?? "مشتركة",
      title: offer?.title ?? CLUB_SALE_LABEL[saleType],
      role: payment.independentFriendEntitlement?.participant?.role === "creator" ? "صاحبة المجموعة" : "صاحبة مدعوة",
      paymentMethod: payment.provider === "paymob" ? "paymob" : payment.paymentMethod,
      amount: round2(payment.amount),
      saleType,
      saleTypeLabel: CLUB_SALE_LABEL[saleType],
      settled,
    };
  });
  // Paid = revenue (the owner's rule): a friend's share counts the day she pays,
  // whether or not the group is complete yet. "Pending" is kept only as information.
  const friendOfferCollected = round2(friendRows.reduce((sum, r) => sum + r.amount, 0));
  const friendOfferRevenue = friendOfferCollected;
  const friendOfferPending = round2(friendRows.filter((r) => !r.settled).reduce((sum, r) => sum + r.amount, 0));

  // Same for the offer box: the money is the gym's the day it is paid. Activation only opens
  // her bookings/attendance, so it no longer moves revenue (and a box activated now but paid
  // earlier is not counted a second time).
  const offerBoxActivated = offerBoxRevenue;
  const clubRevenue = round2(
    membershipRevenue +
    bookingRevenue +
    offerBoxCollected +
    friendOfferRevenue,
  );
  const clubSalesAndOfferCollections = calculateClubSalesAndOfferCollections({
    membershipRevenue,
    bookingRevenue,
    offerBoxCollected,
    friendOfferCollected,
  });
  const walletBonusCost = round2(
    membershipRows.reduce((sum, row) => sum + row.walletBonus, 0),
  );

  // Wallet topups: money collected but not yet earned (deferred liability)
  const walletTopupRows = paymentTransactions.filter(
    (tx) => tx.purpose === "wallet_topup",
  );
  const walletTopupCollected = round2(
    walletTopupRows.reduce((sum, tx) => sum + tx.amount, 0),
  );
  // ── One register of every gym sale in the period, each line with its kind ──
  type AccountingState = "revenue" | "deferred" | "pending";
  type ClubLedgerRow = {
    id: string;
    invoiceNo: string;
    date: string;
    customerName: string;
    saleType: ClubSaleType;
    saleTypeLabel: string;
    title: string;
    amount: number;
    paymentMethod: string;
    state: AccountingState;
    note: string;
  };
  const purchaseKindById = new Map(offerPurchases.map((p) => [p.id, p.commercialKind]));
  const recognizedBoxIds = new Set(offerRevenueRows.map((r) => r.id));
  const clubLedger: ClubLedgerRow[] = [
    ...membershipRows.map((row) => ({
      id: `m:${row.id}`,
      invoiceNo: row.invoiceNo,
      date: row.date,
      customerName: row.customerName,
      saleType: row.saleType,
      saleTypeLabel: row.saleTypeLabel,
      title: row.offerTitle ?? row.membershipName,
      amount: round2(row.paymentAmount),
      paymentMethod: row.paymentMethod,
      state: "revenue" as const,
      note: row.saleType === "free" ? "بدون مقابل" : "اتفعّل واتحسب إيراد",
    })),
    ...friendRows.map((row) => ({
      id: `f:${row.id}`,
      invoiceNo: row.invoiceNo,
      date: row.date,
      customerName: row.customerName,
      saleType: row.saleType,
      saleTypeLabel: row.saleTypeLabel,
      title: row.title,
      amount: row.amount,
      paymentMethod: row.paymentMethod,
      state: "revenue" as const,
      note: row.settled ? `${row.role} — مدفوع والمجموعة اكتملت` : `${row.role} — مدفوع واتحسب إيراد (المجموعة لسه ماكملتش)`,
    })),
    ...offerCollectionRows.map((row) => {
      const saleType = boxKindToSaleType(purchaseKindById.get(row.id));
      const recognized = recognizedBoxIds.has(row.id);
      return {
        id: `b:${row.id}`,
        invoiceNo: invoiceNo(saleType, row.id),
        date: row.paidAt ?? row.createdAt,
        customerName: row.customerName,
        saleType,
        saleTypeLabel: CLUB_SALE_LABEL[saleType],
        title: row.offerTitle ?? CLUB_SALE_LABEL[saleType],
        amount: round2(row.confirmedPaidAmount),
        paymentMethod: "paymob",
        state: "revenue" as const,
        note: recognized || row.status === "redeemed"
          ? "مدفوع واتفعّل"
          : "مدفوع واتحسب إيراد — لسه ماتفعّلش (التفعيل للحجز والحضور بس)",
      };
    }),
    ...bookingRows
      .filter((row) => row.paidAmount > 0)
      .map((row) => ({
        id: `k:${row.id}`,
        invoiceNo: row.invoiceNo,
        date: row.date,
        customerName: row.customerName,
        saleType: "booking" as const,
        saleTypeLabel: CLUB_SALE_LABEL.booking,
        title: row.className,
        amount: round2(row.paidAmount),
        paymentMethod: row.paymentMethod,
        state: "revenue" as const,
        note: "حصة مدفوعة لوحدها",
      })),
    ...walletTopupRows.map((tx) => ({
      id: `w:${tx.id}`,
      invoiceNo: invoiceNo("wallet_topup", tx.id),
      date: isoOf(tx.paidAt ?? tx.createdAt),
      customerName: tx.user?.name ?? "عميلة",
      saleType: "wallet_topup" as const,
      saleTypeLabel: CLUB_SALE_LABEL.wallet_topup,
      title: "شحن رصيد",
      amount: round2(tx.amount),
      paymentMethod: tx.paymentMethod,
      state: "deferred" as const,
      note: "رصيد عند العميلة — مش إيراد لحد ما يتصرف",
    })),
  ].sort((a, b) => (a.date < b.date ? 1 : -1));

  // ── Money in, split by drawer: cash at the gym vs online (Paymob) ──
  // Every collection of the period once (boxes activated from an earlier period are skipped);
  // wallet top-ups are left out — they are customer balance, not a sale.
  const clubCollections = splitByChannel(
    clubLedger.filter((r) => r.id[0] !== "r" && r.saleType !== "wallet_topup"),
    (r) => r.amount,
    (r) => collectionChannel(r.paymentMethod),
  );
  // Store money collected in the period — the same cash-basis figure as the admin and store dashboards:
  // cash on delivery counts the day it's collected; confirmed COD sales not collected yet are shown apart.
  const storeCollections = await storeCollectionsForPeriod({ from: from ?? new Date(0), to: to ?? new Date(Date.now() + 86400000) });

  const salesByType = (Object.keys(CLUB_SALE_LABEL) as ClubSaleType[])
    .map((type) => {
      const rows = clubLedger.filter((r) => r.saleType === type);
      return {
        type,
        label: CLUB_SALE_LABEL[type],
        count: rows.length,
        collected: round2(rows.filter((r) => r.id[0] !== "r").reduce((sum, r) => sum + r.amount, 0)),
        revenue: round2(rows.filter((r) => r.state === "revenue").reduce((sum, r) => sum + r.amount, 0)),
        waiting: round2(rows.filter((r) => r.state !== "revenue").reduce((sum, r) => sum + r.amount, 0)),
      };
    })
    .filter((row) => row.count > 0);

  // ── Every successful online / recorded payment of the period, and where it shows ──
  const PURPOSE_LABEL: Record<string, string> = {
    order: "طلب متجر",
    membership: "اشتراك / عرض",
    wallet_topup: "شحن محفظة",
    offer_box: "بوكس العروض",
  };
  const shownMembershipIds = new Set(accountingMemberships.map((m) => m.id));
  const shownBoxIds = new Set(offerCollectionRows.map((r) => r.id));
  const shownOrderIds = new Set(storeOrderRows.map((r) => r.id));
  const paidElsewhereMemberships = await (async () => {
    const ids = paymentTransactions
      .filter((tx) => tx.membershipId && !shownMembershipIds.has(tx.membershipId))
      .map((tx) => tx.membershipId!);
    if (!ids.length) return new Map<string, { status: string; startDate: Date }>();
    const rows = await db.userMembership.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, startDate: true } });
    return new Map(rows.map((r) => [r.id, r]));
  })();
  const ORDER_STATUS_AR: Record<string, string> = {
    pending: "لسه متأكدش",
    cancelled: "اتلغى",
    returned: "اترجع",
  };
  const paymentsAudit = paymentTransactions.map((tx) => {
    let shownIn = "";
    let reason = "";
    if (tx.purpose === "order" || tx.orderId) {
      if (tx.orderId && shownOrderIds.has(tx.orderId)) shownIn = "فواتير المتجر";
      else reason = `طلب المتجر ${ORDER_STATUS_AR[tx.order?.status ?? ""] ?? `حالته ${tx.order?.status ?? "غير معروفة"}`} — بيتحسب لما يتأكد البيع`;
    } else if (tx.purpose === "wallet_topup") {
      shownIn = "شحن المحافظ";
    } else if (tx.independentFriendEntitlement) {
      shownIn = "عرض الصحاب";
    } else if (tx.offerBoxPurchase) {
      if (shownBoxIds.has(tx.offerBoxPurchase.id)) shownIn = CLUB_SALE_LABEL[boxKindToSaleType(tx.offerBoxPurchase.commercialKind)];
      else reason = `بوكس حالته ${tx.offerBoxPurchase.status} — محتاج مراجعة تحصيل`;
    } else if (tx.membershipId) {
      if (shownMembershipIds.has(tx.membershipId)) shownIn = "فواتير الاشتراكات";
      else {
        const m = paidElsewhereMemberships.get(tx.membershipId);
        reason = !m
          ? "الاشتراك مش موجود"
          : !["active", "expired"].includes(m.status)
            ? `الاشتراك حالته ${m.status}`
            : `الاشتراك بدايته ${m.startDate.toISOString().slice(0, 10)} — بيظهر في فترة البداية`;
      }
    } else {
      reason = "دفعة مش مربوطة بطلب أو اشتراك — راجعها";
    }
    return {
      id: tx.id,
      date: isoOf(tx.paidAt ?? tx.createdAt),
      customerName: tx.user?.name ?? "—",
      purpose: PURPOSE_LABEL[tx.purpose] ?? tx.purpose,
      businessUnit: tx.purpose === "order" || tx.orderId ? "store" : "club",
      amount: round2(tx.amount),
      paymentMethod: tx.paymentMethod,
      provider: tx.provider,
      shownIn,
      reason,
    };
  });
  const paymentsAuditSummary = {
    count: paymentsAudit.length,
    total: round2(paymentsAudit.reduce((sum, r) => sum + r.amount, 0)),
    notShownCount: paymentsAudit.filter((r) => !r.shownIn).length,
    notShownTotal: round2(paymentsAudit.filter((r) => !r.shownIn).reduce((sum, r) => sum + r.amount, 0)),
  };

  const pointsLiability = round2(
    rewardPoints.reduce(
      (sum, reward) => sum + reward.points * pointValueEGP,
      0,
    ),
  );
  const redeemedPointsCost = round2(
    rewardHistory.reduce((sum, row) => {
      if (row.points >= 0) return sum;
      return sum + Math.abs(row.points) * pointValueEGP;
    }, 0),
  );
  const clubExpensesTotal = round2(
    clubExpenses.reduce((sum, expense) => sum + expense.amount, 0),
  );

  const clubFeeSourceEntries = [
    ...membershipRows.map((row) => ({
      businessUnit: "club" as const,
      purpose: "membership",
      paymentMethod: row.paymentMethod,
      provider: row.paymentMethod,
      amount: row.paymentAmount,
    })),
    ...friendRows.map((row) => ({
      businessUnit: "club" as const,
      purpose: "membership",
      paymentMethod: row.paymentMethod,
      provider: row.paymentMethod,
      amount: row.amount,
    })),
    ...bookingRows.map((row) => ({
      businessUnit: "club" as const,
      purpose: "booking",
      paymentMethod: row.paymentMethod,
      provider: row.paymentMethod,
      amount: row.paidAmount,
    })),
    ...paymentTransactions
      .filter((tx) => tx.purpose === "wallet_topup")
      .map((tx) => ({
        businessUnit: normalizeUnit(tx.businessUnit, "club"),
        purpose: tx.purpose,
        paymentMethod: tx.paymentMethod,
        provider: tx.provider,
        amount: tx.amount,
      })),
  ];

  const clubFeeEntries = clubFeeSourceEntries.flatMap((entry) =>
    activeFeeRules
      .filter((rule) =>
        matchesFeeRule(rule, {
          businessUnit: "club",
          purpose: entry.purpose,
          provider: entry.provider,
          paymentMethod: entry.paymentMethod,
        }),
      )
      .map((rule) => ({
        ruleId: rule.id,
        label: rule.label,
        category: rule.category as FeeRuleCategory,
        amount: calcRuleAmount(rule, entry.amount),
      })),
  );
  const clubFeeTotal = round2(
    clubFeeEntries.reduce((sum, item) => sum + item.amount, 0),
  );

  // Partner commissions — earned in this period (accrual basis)
  const partnerCommissionsPending = round2(
    partnerCommissions
      .filter((c) => c.status === "pending")
      .reduce((s, c) => s + c.amount, 0),
  );
  const partnerCommissionsWithdrawn = round2(
    partnerCommissions
      .filter((c) => c.status === "withdrawn")
      .reduce((s, c) => s + c.amount, 0),
  );
  const partnerCommissionsTotal = round2(
    partnerCommissionsPending + partnerCommissionsWithdrawn,
  );

  // Agent commissions (staff / trainer) — earned in this period
  const agentCommissionsPending = round2(
    agentCommissions
      .filter((c) => c.status === "earned")
      .reduce((s, c) => s + c.amount, 0),
  );
  const agentCommissionsSettled = round2(
    agentCommissions
      .filter((c) => c.status === "settled")
      .reduce((s, c) => s + c.amount, 0),
  );
  const agentCommissionsTotal = round2(
    agentCommissionsPending + agentCommissionsSettled,
  );

  const staffCommissionsPending = round2(
    staffCommissions
      .filter((c) => c.status === "earned")
      .reduce((s, c) => s + c.amount, 0),
  );

  const staffCommissionsSettled = round2(
    staffCommissions
      .filter((c) => c.status === "settled")
      .reduce((s, c) => s + c.amount, 0),
  );

  const staffCommissionsTotal = round2(
    staffCommissionsPending + staffCommissionsSettled,
  );

  const employeeCommissionsPending = round2(
    agentCommissionsPending + staffCommissionsPending,
  );

  const employeeCommissionsSettled = round2(
    agentCommissionsSettled + staffCommissionsSettled,
  );

  const employeeCommissionsTotal = round2(
    employeeCommissionsPending + employeeCommissionsSettled,
  );

  // Discounts granted on club memberships (memo only — already reflected in paymentAmount)
  const clubDiscountsGranted = round2(
    accountingMemberships.reduce((sum, m) => {
      const originalPrice =
        m.membership.priceAfter && m.membership.priceAfter > 0
          ? m.membership.priceAfter
          : m.membership.price;
      const discount = originalPrice - m.paymentAmount;
      return sum + (discount > 0 ? discount : 0);
    }, 0),
  );

  const clubGrossProfit = round2(
    clubRevenue - walletBonusCost - redeemedPointsCost,
  );
  const clubNetProfit = round2(
    clubGrossProfit -
      clubExpensesTotal -
      clubFeeTotal -
      partnerCommissionsTotal -
      employeeCommissionsTotal,
  );

  const staffCommissionRows = (staffCommissions as any[]).map((c) => ({
    id: c.id,
    staffUserId: c.staffUserId,
    staffName: c.staffUser?.name ?? "",
    staffEmail: c.staffUser?.email ?? "",
    customerName: c.userMembership?.user?.name ?? "",
    customerEmail: c.userMembership?.user?.email ?? "",
    membershipName: c.userMembership?.membership?.name ?? "",
    amount: c.amount,
    status: c.status,
    settledAt: c.settledAt?.toISOString() ?? null,
    createdAt: c.createdAt.toISOString(),
    source: "staffReferral",
  }));

  const salesAgentCommissionRows = (salesAgentCommissions as any[]).map(
    (c) => ({
      id: c.id,
      agentId: c.agentId,
      agentName: c.agent?.name ?? "",
      managerId: c.agent?.managerId ?? null,
      managerName: c.agent?.manager?.name ?? null,
      customerName: c.userMembership?.user?.name ?? "",
      customerEmail: c.userMembership?.user?.email ?? "",
      membershipName: c.userMembership?.membership?.name ?? "",
      amount: c.amount,
      status: c.status,
      settledAt: c.settledAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    }),
  );
  const managerCommissionRows = (managerCommissions as any[]).map((c) => ({
    id: c.id,
    managerId: c.managerId,
    managerName: c.manager?.name ?? "",
    agentName: c.agentCommission?.agent?.name ?? null,
    customerName: c.agentCommission?.userMembership?.user?.name ?? null,
    customerEmail: c.agentCommission?.userMembership?.user?.email ?? null,
    membershipName: c.agentCommission?.userMembership?.membership?.name ?? null,
    amount: c.amount,
    status: c.status,
    settledAt: c.settledAt?.toISOString() ?? null,
    createdAt: c.createdAt.toISOString(),
    source: "agent",
  }));
  const managerPartnerCommissionRows = (managerPartnerCommissions as any[]).map(
    (c) => ({
      id: c.id,
      managerId: c.managerId,
      managerName: c.manager?.name ?? "",
      partnerName: c.partnerCommission?.partner?.name ?? null,
      customerName: c.partnerCommission?.userMembership?.user?.name ?? null,
      customerEmail: c.partnerCommission?.userMembership?.user?.email ?? null,
      membershipName:
        c.partnerCommission?.userMembership?.membership?.name ?? null,
      amount: c.amount,
      status: c.status,
      settledAt: c.settledAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
      source: "partner",
    }),
  );
  const managerRows = (contractsManagers as any[]).map((m) => ({
    id: m.id,
    name: m.name,
    email: m.user?.email ?? "",
    phone: m.user?.phone ?? null,
    agents: (m.agents ?? []).map((a: any) => ({
      id: a.id,
      name: a.name,
      email: a.user?.email ?? "",
      phone: a.user?.phone ?? null,
      totalEarned: round2(
        (a.commissions ?? []).reduce((s: number, c: any) => s + c.amount, 0),
      ),
      pendingCommission: round2(
        (a.commissions ?? [])
          .filter((c: any) => c.status === "earned")
          .reduce((s: number, c: any) => s + c.amount, 0),
      ),
      settledCommission: round2(
        (a.commissions ?? [])
          .filter((c: any) => c.status === "settled")
          .reduce((s: number, c: any) => s + c.amount, 0),
      ),
    })),
    partners: (m.managedPartners ?? []).map((p: any) => ({
      id: p.id,
      name: p.name,
      email: p.user?.email ?? "",
      phone: p.user?.phone ?? p.contactPhone ?? null,
      totalCommissionPending: round2(
        (p.commissions ?? [])
          .filter((c: any) => c.status === "pending")
          .reduce((s: number, c: any) => s + c.amount, 0),
      ),
      totalCommissionPaid: round2(
        (p.commissions ?? [])
          .filter((c: any) => c.status === "withdrawn")
          .reduce((s: number, c: any) => s + c.amount, 0),
      ),
    })),
    pendingCommission: round2(
      (m.commissions ?? [])
        .filter((c: any) => c.status === "earned")
        .reduce((s: number, c: any) => s + c.amount, 0),
    ),
    settledCommission: round2(
      (m.commissions ?? [])
        .filter((c: any) => c.status === "settled")
        .reduce((s: number, c: any) => s + c.amount, 0),
    ),
    pendingPartnerCommission: round2(
      (m.partnerCommissions ?? [])
        .filter((c: any) => c.status === "earned")
        .reduce((s: number, c: any) => s + c.amount, 0),
    ),
    settledPartnerCommission: round2(
      (m.partnerCommissions ?? [])
        .filter((c: any) => c.status === "settled")
        .reduce((s: number, c: any) => s + c.amount, 0),
    ),
  }));

  const payload = {
    range: {
      from: from?.toISOString() ?? null,
      to: to?.toISOString() ?? null,
    },
    feeRules: feeRules.map((rule) => ({
      id: rule.id,
      businessUnit: rule.businessUnit,
      category: rule.category,
      label: rule.label,
      appliesToPurpose: rule.appliesToPurpose,
      provider: rule.provider,
      paymentMethod: rule.paymentMethod,
      rateType: rule.rateType,
      rateValue: rule.rateValue,
      notes: rule.notes,
      isActive: rule.isActive,
      createdAt: rule.createdAt.toISOString(),
      updatedAt: rule.updatedAt.toISOString(),
    })),
    expenses: expenses.map((expense) => ({
      id: expense.id,
      businessUnit: expense.businessUnit,
      category: expense.category,
      label: expense.label,
      description: expense.description,
      amount: expense.amount,
      vendor: expense.vendor,
      referenceNumber: expense.referenceNumber,
      expenseDate: expense.expenseDate.toISOString(),
      createdAt: expense.createdAt.toISOString(),
      updatedAt: expense.updatedAt.toISOString(),
    })),
    paymentsAudit,
    paymentsAuditSummary,
    store: {
      summary: {
        grossSales: storeGrossSales,
        returnsTotal: storeReturnsTotal,
        salesRevenue: storeSalesRevenue,
        vatCollected: storeVatCollected,
        shippingRevenue: storeShippingRevenue,
        discountsGranted: storeDiscounts,
        purchaseInvoicesTotal: storePurchaseInvoicesTotal,
        cogs: storeCOGS,
        shopDue: storeShopDue,
        deliveryCost: storeDeliveryCost,
        collectedCash: storeCollections.cash,
        collectedOnline: storeCollections.online,
        uncollectedCash: storeCollections.uncollectedCash,
        uncollectedOrders: storeCollections.uncollectedOrders,
        expenseTotal: storeExpensesTotal,
        feeTotal: storeFeeTotal,
        grossProfit: storeGrossProfit,
        netProfit: storeNetProfit,
        orderCount: storeOrderRows.length,
        returnCount: storeReturnRows.length,
        purchaseInvoiceCount: purchaseInvoices.length,
        historicalNullConfirmedAtCount:
          accountingMetrics.historicalNullConfirmedAtCount, // Orders excluded from accounting (missing event timestamp)
      },
      sales: storeOrderRows,
      returns: storeReturnRows,
      purchases: purchaseInvoices.map((invoice) => ({
        id: invoice.id,
        date: invoice.invoiceDate.toISOString(),
        referenceNumber: invoice.invoiceNumber,
        supplierName: invoice.supplier.name,
        totalCost: Number(invoice.totalAmount),
        items: invoice.receipts.flatMap((receipt) =>
          receipt.items.map((item) => ({
            productName: item.product.name,
            quantity: item.quantity,
            unitCost: item.unitCost,
            totalCost: item.totalCost,
          })),
        ),
      })),
      expenses: storeExpenses.map((expense) => ({
        id: expense.id,
        category: expense.category,
        label: expense.label,
        amount: expense.amount,
        vendor: expense.vendor,
        expenseDate: expense.expenseDate.toISOString(),
      })),
      feeBreakdown: storeFeeEntries,
    },
    club: {
      summary: {
        membershipRevenue,
        bookingRevenue,
        offerBoxCollected,
        clubSalesAndOfferCollections,
        collectedCash: clubCollections.cash,
        collectedOnline: clubCollections.online,
        // Shown as "boxes activated in the period" (attendance only); the box's revenue is its collection.
        offerBoxRevenue: offerBoxActivated,
        offerBoxCollectionCount: offerCollectionRows.length,
        offerBoxRevenueCount: offerRevenueRows.length,
        offerBoxUnverifiedCount,
        offerBoxJournalReviewCount,
        friendOfferRevenue,
        friendOfferCollected,
        friendOfferPending,
        friendOfferCount: friendRows.length,
        totalRevenue: clubRevenue,
        walletTopupCollected,
        walletBonusCost,
        redeemedPointsCost,
        currentPointsLiability: pointsLiability,
        expenseTotal: clubExpensesTotal,
        feeTotal: clubFeeTotal,
        partnerCommissionsPending,
        partnerCommissionsWithdrawn,
        partnerCommissionsTotal,
        agentCommissionsPending,
        agentCommissionsSettled,
        agentCommissionsTotal,
        staffCommissionsPending,
        staffCommissionsSettled,
        staffCommissionsTotal,
        employeeCommissionsPending,
        employeeCommissionsSettled,
        employeeCommissionsTotal,
        clubDiscountsGranted,
        grossProfit: clubGrossProfit,
        netProfit: clubNetProfit,
        membershipCount: membershipRows.length,
        bookingCount: bookingRows.length,
        walletTopupCount: walletTopupRows.length,
      },
      memberships: membershipRows,
      bookings: bookingRows,
      friendShares: friendRows,
      ledger: clubLedger,
      salesByType,
      offerBoxCollections: offerCollectionRows,
      offerBoxRevenueRows: offerRevenueRows,
      expenses: clubExpenses.map((expense) => ({
        id: expense.id,
        category: expense.category,
        label: expense.label,
        amount: expense.amount,
        vendor: expense.vendor,
        expenseDate: expense.expenseDate.toISOString(),
      })),
      rewards: {
        pointValueEGP,
        currentPointsLiability: pointsLiability,
        redeemedPointsCost,
      },
      feeBreakdown: clubFeeEntries,
      staffCommissions: staffCommissionRows,
    },
    contracts: {
      summary: {
        salesAgentPending: round2(
          salesAgentCommissionRows
            .filter((c) => c.status === "earned")
            .reduce((s, c) => s + c.amount, 0),
        ),
        salesAgentSettled: round2(
          salesAgentCommissionRows
            .filter((c) => c.status === "settled")
            .reduce((s, c) => s + c.amount, 0),
        ),
        managerAgentPending: round2(
          managerCommissionRows
            .filter((c) => c.status === "earned")
            .reduce((s, c) => s + c.amount, 0),
        ),
        managerAgentSettled: round2(
          managerCommissionRows
            .filter((c) => c.status === "settled")
            .reduce((s, c) => s + c.amount, 0),
        ),
        managerPartnerPending: round2(
          managerPartnerCommissionRows
            .filter((c) => c.status === "earned")
            .reduce((s, c) => s + c.amount, 0),
        ),
        managerPartnerSettled: round2(
          managerPartnerCommissionRows
            .filter((c) => c.status === "settled")
            .reduce((s, c) => s + c.amount, 0),
        ),
      },
      salesAgentCommissions: salesAgentCommissionRows,
      managerCommissions: managerCommissionRows,
      managerPartnerCommissions: managerPartnerCommissionRows,
      managers: managerRows,
    },
  };

  return NextResponse.json(payload);
}

export async function POST(request: Request) {
  const guard = await requireAdminFeature("accounting");
  if ("error" in guard) return guard.error;

  const body = (await request.json()) as {
    entityType?: "expense" | "feeRule";
    payload?: Record<string, unknown>;
  };

  if (body.entityType === "expense") {
    const payload = body.payload ?? {};
    const expense = await db.accountingExpense.create({
      data: {
        businessUnit: normalizeUnit(payload.businessUnit),
        category: String(payload.category ?? "general"),
        label: String(payload.label ?? "").trim(),
        description: payload.description ? String(payload.description) : null,
        amount: Number(payload.amount ?? 0),
        vendor: payload.vendor ? String(payload.vendor) : null,
        referenceNumber: payload.referenceNumber
          ? String(payload.referenceNumber)
          : null,
        expenseDate: payload.expenseDate
          ? new Date(String(payload.expenseDate))
          : new Date(),
      },
    });
    return NextResponse.json({ success: true, id: expense.id });
  }

  if (body.entityType === "feeRule") {
    const payload = body.payload ?? {};
    const rule = await db.accountingFeeRule.create({
      data: {
        businessUnit:
          payload.businessUnit === "club" || payload.businessUnit === "both"
            ? String(payload.businessUnit)
            : "store",
        category:
          payload.category === "external_service" ||
          payload.category === "other"
            ? String(payload.category)
            : "platform",
        label: String(payload.label ?? "").trim(),
        appliesToPurpose: String(payload.appliesToPurpose ?? "all"),
        provider: payload.provider ? String(payload.provider) : null,
        paymentMethod: payload.paymentMethod
          ? String(payload.paymentMethod)
          : null,
        rateType: payload.rateType === "fixed" ? "fixed" : "percentage",
        rateValue: Number(payload.rateValue ?? 0),
        notes: payload.notes ? String(payload.notes) : null,
        isActive: payload.isActive !== false,
      },
    });
    return NextResponse.json({ success: true, id: rule.id });
  }

  return NextResponse.json(
    { error: "نوع العملية غير مدعوم." },
    { status: 400 },
  );
}

export async function PATCH(request: Request) {
  const guard = await requireAdminFeature("accounting");
  if ("error" in guard) return guard.error;

  const body = (await request.json()) as {
    entityType?: "expense" | "feeRule";
    id?: string;
    payload?: Record<string, unknown>;
  };

  if (!body.id) {
    return NextResponse.json({ error: "المعرف مطلوب." }, { status: 400 });
  }

  if (body.entityType === "expense") {
    const payload = body.payload ?? {};
    await db.accountingExpense.update({
      where: { id: body.id },
      data: {
        businessUnit: payload.businessUnit
          ? normalizeUnit(payload.businessUnit)
          : undefined,
        category: payload.category ? String(payload.category) : undefined,
        label: payload.label ? String(payload.label).trim() : undefined,
        description:
          payload.description === undefined
            ? undefined
            : payload.description
              ? String(payload.description)
              : null,
        amount:
          payload.amount === undefined ? undefined : Number(payload.amount),
        vendor:
          payload.vendor === undefined
            ? undefined
            : payload.vendor
              ? String(payload.vendor)
              : null,
        referenceNumber:
          payload.referenceNumber === undefined
            ? undefined
            : payload.referenceNumber
              ? String(payload.referenceNumber)
              : null,
        expenseDate: payload.expenseDate
          ? new Date(String(payload.expenseDate))
          : undefined,
      },
    });
    return NextResponse.json({ success: true });
  }

  if (body.entityType === "feeRule") {
    const payload = body.payload ?? {};
    await db.accountingFeeRule.update({
      where: { id: body.id },
      data: {
        businessUnit:
          payload.businessUnit === undefined
            ? undefined
            : payload.businessUnit === "club" || payload.businessUnit === "both"
              ? String(payload.businessUnit)
              : "store",
        category:
          payload.category === undefined
            ? undefined
            : payload.category === "external_service" ||
                payload.category === "other"
              ? String(payload.category)
              : "platform",
        label: payload.label ? String(payload.label).trim() : undefined,
        appliesToPurpose: payload.appliesToPurpose
          ? String(payload.appliesToPurpose)
          : undefined,
        provider:
          payload.provider === undefined
            ? undefined
            : payload.provider
              ? String(payload.provider)
              : null,
        paymentMethod:
          payload.paymentMethod === undefined
            ? undefined
            : payload.paymentMethod
              ? String(payload.paymentMethod)
              : null,
        rateType:
          payload.rateType === undefined
            ? undefined
            : payload.rateType === "fixed"
              ? "fixed"
              : "percentage",
        rateValue:
          payload.rateValue === undefined
            ? undefined
            : Number(payload.rateValue),
        notes:
          payload.notes === undefined
            ? undefined
            : payload.notes
              ? String(payload.notes)
              : null,
        isActive:
          payload.isActive === undefined
            ? undefined
            : Boolean(payload.isActive),
      },
    });
    return NextResponse.json({ success: true });
  }

  return NextResponse.json(
    { error: "نوع العملية غير مدعوم." },
    { status: 400 },
  );
}

export async function DELETE(request: Request) {
  const guard = await requireAdminFeature("accounting");
  if ("error" in guard) return guard.error;
  const body = (await request.json()) as { entityType?: string; id?: string };
  if (!body.id)
    return NextResponse.json({ error: "المعرف مطلوب." }, { status: 400 });
  if (body.entityType === "expense") {
    await db.accountingExpense.delete({ where: { id: body.id } });
    return NextResponse.json({ success: true });
  }
  if (body.entityType === "userMembership") {
    const [
      partnerCommission,
      agentCommission,
      salesAgentCommission,
      staffCommission,
      trainerCommission,
      nutritionCommission,
      managerCommissionCount,
      managerPartnerCommissionCount,
    ] = await Promise.all([
      db.partnerCommission.findUnique({
        where: { userMembershipId: body.id },
        select: { id: true },
      }),
      db.agentCommission.findUnique({
        where: { userMembershipId: body.id },
        select: { id: true },
      }),
      db.salesAgentCommission.findUnique({
        where: { userMembershipId: body.id },
        select: { id: true },
      }),
      db.staffCommission.findUnique({
        where: { userMembershipId: body.id },
        select: { id: true },
      }),
      db.trainerCommission.findUnique({
        where: { userMembershipId: body.id },
        select: { id: true },
      }),
      db.nutritionCommission.findFirst({
        where: { userMembershipId: body.id },
        select: { id: true },
      }),
      (db as any).managerCommission.count({
        where: { userMembershipId: body.id },
      }),
      (db as any).managerPartnerCommission.count({
        where: { userMembershipId: body.id },
      }),
    ]);

    const hasCommissionHistory =
      Boolean(
        partnerCommission ||
        agentCommission ||
        salesAgentCommission ||
        staffCommission ||
        trainerCommission ||
        nutritionCommission,
      ) ||
      managerCommissionCount > 0 ||
      managerPartnerCommissionCount > 0;

    if (hasCommissionHistory) {
      return NextResponse.json(
        {
          error: "لا يمكن حذف هذا الاشتراك لأنه مرتبط بسجل عمولات مالي محفوظ.",
        },
        { status: 409 },
      );
    }

    await db.userMembership.delete({ where: { id: body.id } });
    return NextResponse.json({ success: true });
  }
  return NextResponse.json(
    { error: "نوع العملية غير مدعوم." },
    { status: 400 },
  );
}
