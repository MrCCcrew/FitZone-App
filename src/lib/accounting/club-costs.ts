import { db } from "@/lib/db";
import { parseDateStart } from "@/lib/accounting-report-service";

/**
 * Every cost of the gym that comes from people and not from expenses:
 * all referral / sales commissions and the approved payroll.
 *
 * Rules (h66):
 * - A commission belongs to the period of the subscription it came from
 *   (subscription start date, same as the subscription revenue). Rows with no
 *   subscription (nutrition sessions, offer box, friend offers, managers) use
 *   the date they were earned.
 * - Cancelled and not-payable (0) rows are never a cost.
 * - Payroll: only APPROVED (finalized) monthly runs whose whole month is inside
 *   the period. A calculated-but-not-approved month is never subtracted.
 *   Referral commissions and the coach share of subscriptions are taken from
 *   their own tables above, so they are NOT taken again from payroll; loan
 *   installments are not a cost (the loan itself is money lent, not spent).
 */

type Period = { from: Date | null; to: Date | null };

export type ClubCostLine = {
  key: string;
  label: string;
  open: number; // earned, not paid yet
  paid: number;
  total: number;
  count: number;
};

export type ClubPayrollCost = {
  months: string[];
  skippedMonths: string[];
  salaries: number; // fixed salary
  classEarnings: number; // fixed classes, trainee classes, private sessions
  adjustments: number; // bonuses (+) and manual deductions (-)
  attendanceDeductions: number; // shown positive, subtracted
  total: number;
};

export type ClubPeopleCosts = {
  commissions: ClubCostLine[];
  commissionsTotal: number;
  commissionsOpen: number;
  payroll: ClubPayrollCost;
  total: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

function range(period: Period) {
  if (!period.from && !period.to) return undefined;
  return { ...(period.from ? { gte: period.from } : {}), ...(period.to ? { lt: period.to } : {}) };
}

const DEAD = ["cancelled", "ineligible"];

function line(
  key: string,
  label: string,
  rows: { amount: unknown; status: string }[],
  openStatuses: string[],
  paidStatuses: string[],
): ClubCostLine {
  let open = 0;
  let paid = 0;
  let count = 0;
  for (const row of rows) {
    const amount = Number(row.amount ?? 0);
    if (!(amount > 0) || DEAD.includes(row.status)) continue;
    if (paidStatuses.includes(row.status)) paid += amount;
    else if (openStatuses.includes(row.status)) open += amount;
    else continue;
    count += 1;
  }
  return { key, label, open: r2(open), paid: r2(paid), total: r2(open + paid), count };
}

function nextMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** True when the whole month (Cairo calendar) is inside the period. */
export function monthInsidePeriod(monthKey: string, period: Period): boolean {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return false;
  const start = parseDateStart(`${monthKey}-01`);
  const end = parseDateStart(`${nextMonthKey(monthKey)}-01`);
  if (!start || !end) return false;
  if (period.from && start < period.from) return false;
  if (period.to && end > period.to) return false;
  return true;
}

export async function clubPeopleCostsForPeriod(period: Period): Promise<ClubPeopleCosts> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dbx = db as any;
  const when = range(period);
  // Linked to a subscription → its start date; otherwise the given date field.
  const byMembership = (fallback: string) =>
    when
      ? { OR: [{ userMembership: { startDate: when } }, { userMembershipId: null, [fallback]: when }] }
      : {};
  const byDate = (field: string) => (when ? { [field]: when } : {});
  const sel = { amount: true, status: true };

  const [
    partner,
    managerPartner,
    legacyAgent,
    salesAgent,
    manager,
    staffLinked,
    staffUnlinked,
    trainer,
    nutrition,
    marketing,
    friendOffer,
    coach,
    runs,
  ] = await Promise.all([
    dbx.partnerCommission.findMany({ where: when ? { userMembership: { startDate: when } } : {}, select: sel }),
    dbx.managerPartnerCommission.findMany({ where: byDate("createdAt"), select: sel }),
    dbx.agentCommission.findMany({ where: when ? { userMembership: { startDate: when } } : {}, select: sel }),
    dbx.salesAgentCommission.findMany({ where: when ? { userMembership: { startDate: when } } : {}, select: sel }),
    dbx.managerCommission.findMany({ where: byDate("createdAt"), select: sel }),
    dbx.staffCommission.findMany({
      where: { userMembershipId: { not: null }, ...(when ? { userMembership: { startDate: when } } : {}) },
      select: sel,
    }),
    dbx.staffCommission.findMany({
      where: {
        userMembershipId: null,
        ...(when ? { OR: [{ earnedAt: when }, { earnedAt: null, createdAt: when }] } : {}),
      },
      select: sel,
    }),
    dbx.trainerCommission.findMany({ where: byMembership("createdAt"), select: sel }),
    dbx.nutritionCommission.findMany({ where: byMembership("createdAt"), select: sel }),
    dbx.marketingCommission.findMany({ where: when ? { userMembership: { startDate: when } } : {}, select: sel }),
    dbx.friendOfferCommission.findMany({ where: byDate("createdAt"), select: sel }),
    dbx.coachMembershipEarning.findMany({
      where: byDate("calculatedAt"),
      select: { commissionAmountMinor: true, status: true },
    }),
    // Owner's rule (h68): salaries count only after the month's payroll is approved
    // (finalized). A month that was not approved is not subtracted at all.
    dbx.payrollRun.findMany({
      where: { status: "finalized" },
      select: { id: true, monthKey: true, status: true },
    }),
  ]);

  const commissions: ClubCostLine[] = [
    line("partner", "عمولات الشركاء", partner, ["pending"], ["withdrawn"]),
    line("manager_partner", "عمولات مديري الشركاء", managerPartner, ["earned"], ["settled"]),
    line("sales_agent", "عمولات مناديب التعاقدات", salesAgent, ["earned"], ["settled"]),
    line("manager", "عمولات مديري التعاقدات", manager, ["earned"], ["settled"]),
    line("agent_user", "عمولات أكواد الخصم (موظف/مدرب)", legacyAgent, ["earned"], ["settled"]),
    line("staff", "عمولات لينكات الموظفين", [...staffLinked, ...staffUnlinked], ["earned"], ["settled"]),
    line("trainer", "عمولات لينكات المدربين", trainer, ["earned"], ["settled"]),
    line("nutrition", "عمولات أخصائي التغذية", nutrition, ["earned"], ["settled"]),
    line("marketing", "عمولات التسويق والمتابعة", marketing, ["earned"], ["settled"]),
    line("friend_offer", "عمولات عروض الصحاب", friendOffer, ["earned"], ["settled"]),
    line(
      "coach_membership",
      "نصيب المدرب من الاشتراكات",
      coach.map((c: { commissionAmountMinor: number; status: string }) => ({
        amount: Number(c.commissionAmountMinor ?? 0) / 100,
        status: c.status,
      })),
      ["calculated"],
      ["finalized"],
    ),
  ];

  // ── Payroll (whole months inside the period only) ──
  const inRuns = runs.filter((run: { monthKey: string }) => monthInsidePeriod(run.monthKey, period));
  const skippedMonths = runs
    .filter((run: { monthKey: string }) => !monthInsidePeriod(run.monthKey, period))
    .map((run: { monthKey: string }) => run.monthKey);

  const payroll: ClubPayrollCost = {
    months: inRuns.map((run: { monthKey: string }) => run.monthKey).sort(),
    skippedMonths: [],
    salaries: 0,
    classEarnings: 0,
    adjustments: 0,
    attendanceDeductions: 0,
    total: 0,
  };
  // Months that touch the period but are not fully inside it (so the owner knows).
  if (period.from || period.to) {
    payroll.skippedMonths = skippedMonths.filter((key: string) => {
      const start = parseDateStart(`${key}-01`);
      const end = parseDateStart(`${nextMonthKey(key)}-01`);
      if (!start || !end) return false;
      return (!period.to || start < period.to) && (!period.from || end > period.from);
    });
  }

  if (inRuns.length) {
    const items: { sourceType: string; direction: string; amountMinor: number }[] =
      await dbx.payrollRunItem.findMany({
        where: {
          payrollRunEmployee: { payrollRunId: { in: inRuns.map((run: { id: string }) => run.id) } },
          sourceType: { notIn: ["staff_referral", "coach_membership", "loan_installment"] },
        },
        select: { sourceType: true, direction: true, amountMinor: true },
      });
    for (const item of items) {
      const amount = Number(item.amountMinor ?? 0) / 100;
      const signed = item.direction === "deduction" ? -amount : amount;
      if (item.sourceType === "fixed_salary") payroll.salaries += signed;
      else if (["fixed_class", "trainee_class", "private_session"].includes(item.sourceType)) payroll.classEarnings += signed;
      else if (["attendance_deduction", "head_coach_hours_deduction"].includes(item.sourceType)) payroll.attendanceDeductions += -signed;
      else payroll.adjustments += signed;
    }
  }
  payroll.salaries = r2(payroll.salaries);
  payroll.classEarnings = r2(payroll.classEarnings);
  payroll.adjustments = r2(payroll.adjustments);
  payroll.attendanceDeductions = r2(payroll.attendanceDeductions);
  payroll.total = r2(payroll.salaries + payroll.classEarnings + payroll.adjustments - payroll.attendanceDeductions);

  const commissionsTotal = r2(commissions.reduce((sum, c) => sum + c.total, 0));
  const commissionsOpen = r2(commissions.reduce((sum, c) => sum + c.open, 0));
  return {
    commissions,
    commissionsTotal,
    commissionsOpen,
    payroll,
    total: r2(commissionsTotal + payroll.total),
  };
}
