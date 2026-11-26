export type MembershipRevenueRow = {
  id: string;
  userId: string;
  paymentAmount: number;
  status: string;
};

export type MembershipPaymentRow = {
  membershipId: string | null;
  userId: string | null;
  purpose: string;
  status: string;
  amount: number;
  paidAt: Date | null;
};

export function verifiedMembershipRevenue(
  memberships: MembershipRevenueRow[],
  payments: MembershipPaymentRow[],
) {
  const byMembership = new Map<string, MembershipPaymentRow[]>();

  for (const payment of payments) {
    if (!payment.membershipId || payment.purpose !== "membership") continue;
    const rows = byMembership.get(payment.membershipId) ?? [];
    rows.push(payment);
    byMembership.set(payment.membershipId, rows);
  }

  let revenue = 0;
  const acceptedIds: string[] = [];
  const reviewIds: string[] = [];
  const seenIds = new Set<string>();

  for (const membership of memberships) {
    if (seenIds.has(membership.id)) {
      reviewIds.push(membership.id);
      continue;
    }
    seenIds.add(membership.id);

    const price = Number(membership.paymentAmount);

    if (!Number.isFinite(price) || price <= 0) continue;

    if (!["active", "expired"].includes(membership.status)) {
      reviewIds.push(membership.id);
      continue;
    }

    const related = byMembership.get(membership.id) ?? [];

    const paid = related.filter(
      (payment) =>
        payment.status === "paid" &&
        payment.paidAt instanceof Date &&
        Number.isFinite(payment.paidAt.getTime()),
    );

    const valid = paid.filter(
      (payment) =>
        payment.userId === membership.userId &&
        Number.isFinite(payment.amount) &&
        Math.abs(payment.amount - price) < 0.000001,
    );

    // Require exactly one matching paid record and no conflicting paid record.
    // Never infer payment from membership activation or quoted amount.
    if (valid.length !== 1 || paid.length !== 1) {
      reviewIds.push(membership.id);
      continue;
    }

    revenue += price;
    acceptedIds.push(membership.id);
  }

  return {
    revenue: Math.round(revenue * 100) / 100,
    acceptedIds,
    reviewIds: [...new Set(reviewIds)],
  };
}