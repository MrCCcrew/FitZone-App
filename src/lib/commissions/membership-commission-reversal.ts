// Any Prisma transaction client (plain or extended).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tx = any;

/**
 * Membership statuses that mean the subscription did not stand
 * (cancelled or its money went back to the customer).
 */
export const REVERSED_MEMBERSHIP_STATUSES = ["cancelled", "refunded"] as const;

export function isReversedMembershipStatus(status: unknown): boolean {
  return (REVERSED_MEMBERSHIP_STATUSES as readonly string[]).includes(String(status ?? ""));
}

export type CommissionReversalResult = {
  /** Unpaid rows moved to "cancelled", per commission type. */
  cancelled: Record<string, number>;
  /** Rows already paid out: they stay as they are and need a manual decision. */
  alreadyPaid: { type: string; id: string; amount: number }[];
};

/**
 * When a subscription is cancelled or refunded, every commission and coach
 * earning that came from it and was not paid yet is cancelled, so it is never
 * paid and never counted as a cost. Paid ones are only reported back.
 *
 * Safe to run more than once.
 */
export async function reverseMembershipCommissionsTx(
  tx: Tx,
  input: { userMembershipId: string; reason: string; actorUserId?: string | null; actorName?: string | null },
): Promise<CommissionReversalResult> {
  const id = input.userMembershipId;
  const result: CommissionReversalResult = { cancelled: {}, alreadyPaid: [] };
  const anyTx = tx;

  // [type, delegate, open statuses, paid statuses]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const plans: [string, any, string[], string[]][] = [
    ["partner", anyTx.partnerCommission, ["pending"], ["withdrawn"]],
    ["agent_user", anyTx.agentCommission, ["earned"], ["settled"]],
    ["sales_agent", anyTx.salesAgentCommission, ["earned"], ["settled"]],
    ["manager", anyTx.managerCommission, ["earned"], ["settled"]],
    ["manager_partner", anyTx.managerPartnerCommission, ["earned"], ["settled"]],
    ["staff", anyTx.staffCommission, ["earned", "ineligible"], ["settled"]],
    ["trainer", anyTx.trainerCommission, ["earned"], ["settled"]],
    ["nutrition", anyTx.nutritionCommission, ["earned"], ["settled"]],
    ["marketing", anyTx.marketingCommission, ["earned"], ["settled"]],
  ];

  for (const [type, delegate, open, paid] of plans) {
    if (!delegate) continue;
    // A row already reserved in a payout that is being processed is left to it.
    const rows: { id: string; amount: unknown; status: string }[] = await delegate.findMany({
      where: { userMembershipId: id },
      select: { id: true, amount: true, status: true },
    });
    if (rows.length === 0) continue;

    const reserved = new Set(
      (
        await anyTx.commissionPayoutItem.findMany({
          where: { commissionType: type, commissionId: { in: rows.map((r) => r.id) } },
          select: { commissionId: true },
        })
      ).map((r: { commissionId: string }) => r.commissionId),
    );

    const toCancel = rows.filter((r) => open.includes(r.status) && !reserved.has(r.id)).map((r) => r.id);
    for (const r of rows) {
      if (paid.includes(r.status) || (open.includes(r.status) && reserved.has(r.id))) {
        result.alreadyPaid.push({ type, id: r.id, amount: Number(r.amount ?? 0) });
      }
    }
    if (toCancel.length) {
      const { count } = await delegate.updateMany({
        where: { id: { in: toCancel }, status: { in: open } },
        data: { status: "cancelled" },
      });
      if (count) result.cancelled[type] = count;
    }
  }

  // Friend-offer commissions hang on the participant that owns this membership.
  const participant = await anyTx.friendOfferParticipant?.findUnique?.({
    where: { userMembershipId: id },
    select: { id: true },
  });
  if (participant) {
    const rows: { id: string; amount: unknown; status: string }[] = await anyTx.friendOfferCommission.findMany({
      where: { participantId: participant.id },
      select: { id: true, amount: true, status: true },
    });
    for (const r of rows) if (r.status === "settled") result.alreadyPaid.push({ type: "friend_offer", id: r.id, amount: Number(r.amount ?? 0) });
    const open = rows.filter((r) => r.status === "earned" || r.status === "ineligible").map((r) => r.id);
    if (open.length) {
      const { count } = await anyTx.friendOfferCommission.updateMany({
        where: { id: { in: open }, status: { in: ["earned", "ineligible"] } },
        data: { status: "cancelled" },
      });
      if (count) result.cancelled.friend_offer = count;
    }
  }

  // The coach's share of this membership, unless payroll already finalized it.
  const coach = await anyTx.coachMembershipEarning.findUnique({
    where: { userMembershipId: id },
    select: { id: true, status: true, commissionAmountMinor: true },
  });
  if (coach) {
    if (coach.status === "calculated") {
      await anyTx.coachMembershipEarning.update({ where: { id: coach.id }, data: { status: "cancelled", blockReason: input.reason } });
      result.cancelled.coach_membership = 1;
    } else if (coach.status === "finalized") {
      result.alreadyPaid.push({ type: "coach_membership", id: coach.id, amount: Number(coach.commissionAmountMinor ?? 0) / 100 });
    }
  }

  if (Object.keys(result.cancelled).length || result.alreadyPaid.length) {
    await tx.auditLog.create({
      data: {
        actorUserId: input.actorUserId ?? null,
        actorName: input.actorName ?? null,
        action: "membership_commissions_reversed",
        targetType: "UserMembership",
        targetId: id,
        details: JSON.stringify({ reason: input.reason, ...result }),
      },
    });
  }

  return result;
}
