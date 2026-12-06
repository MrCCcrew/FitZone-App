/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  buildMembershipCommissionSnapshotTx,
  isStaffReferralSetupError,
} from "@/lib/commissions/membership-commission-snapshot-builder";
import { parseMembershipCommissionSnapshot } from "@/lib/commissions/membership-commission-contract";
import { commissionCapScale } from "@/lib/commissions/membership-commission-accrual";
import { reverseMembershipCommissionsTx } from "@/lib/commissions/membership-commission-reversal";
import { monthInsidePeriod } from "@/lib/accounting/club-costs";
import { parseDateStart, parseDateEnd } from "@/lib/accounting-report-service";

function baseTx(over: Record<string, unknown> = {}) {
  const none = { findUnique: vi.fn().mockResolvedValue(null), findFirst: vi.fn().mockResolvedValue(null) };
  return {
    partner: none, partnerCode: none, partnerAffiliateLink: none, user: none, salesAgent: none,
    contractsManager: none, staffReferralLink: none, trainerReferralLink: none, nutritionReferralLink: none,
    siteContent: { findUnique: vi.fn().mockResolvedValue(null) },
    ...over,
  } as any;
}

const staffLink = {
  findUnique: vi.fn().mockResolvedValue({
    id: "link-1", token: "STAFF-1", userId: "staff-1",
    createdAt: new Date("2026-06-01T00:00:00Z"),
    user: { commissionRate: 10, commissionType: "percentage" },
  }),
};

describe("staff link with a broken setup does not block the subscription", () => {
  it.each([
    ["STAFF_REFERRAL_EMPLOYEE_NOT_ACTIVE", true],
    ["STAFF_REFERRAL_EMPLOYEE_PROFILE_MISSING", true],
    ["STAFF_REFERRAL_POSITION_RATE_MISSING", true],
    ["STAFF_REFERRAL_POLICY_MISSING", true],
    ["INVALID_SHORT_TERM_BPS", true],
    ["STAFF_REFERRAL_POLICY_INPUT_INCOMPLETE", false],
    ["Some DB error", false],
  ])("%s → %s", (code, want) => {
    expect(isStaffReferralSetupError(code)).toBe(want);
  });

  it("records the referral at 0 (policy_unavailable) when the employee is not active", async () => {
    const tx = baseTx({
      staffReferralLink: staffLink,
      referralCommissionPolicy: {
        findFirst: vi.fn().mockResolvedValue({ effectiveFrom: new Date("2026-01-01T00:00:00Z") }),
      },
      employeeProfile: {
        findUnique: vi.fn().mockResolvedValue({ id: "e1", employmentStatus: "terminated", positionId: "p1", position: { id: "p1", code: "X", name: "X" } }),
      },
    });
    const raw = await buildMembershipCommissionSnapshotTx(tx, {
      staffReferralLinkId: "link-1",
      customerUserId: "cust-1",
      staffReferralAsOfDate: new Date("2026-12-01T00:00:00Z"),
      partnerCommissionBase: 1000,
      customerPaidAmount: 1000,
    } as any);
    const snap = parseMembershipCommissionSnapshot(raw);
    expect(snap.staff?.terms.rate).toBe(0);
    expect(snap.staff?.policy?.classification).toBe("policy_unavailable");
    expect(snap.staff?.policy?.unavailableReason).toBe("STAFF_REFERRAL_EMPLOYEE_NOT_ACTIVE");
  });
});

describe("cap on the total of commissions", () => {
  const snap = (cap?: number) =>
    ({
      version: 1,
      capturedAt: "x",
      ...(cap ? { cap: { percent: cap, baseAmount: 1000 } } : {}),
      partner: { partnerId: "p", source: "partner_code", terms: { type: "percentage", rate: 10, baseAmount: 1000 } },
      staff: { staffUserId: "s", referralLinkId: "l", referralToken: "t", terms: { type: "percentage", rate: 10, baseAmount: 1000 } },
      trainer: { trainerUserId: "t", referralLinkId: "l2", referralToken: "t2", terms: { type: "fixed", rate: 100, baseAmount: 1000 } },
    }) as any;

  it("no cap → 1", () => expect(commissionCapScale(snap())).toBe(1));
  it("under the cap → 1", () => expect(commissionCapScale(snap(40))).toBe(1));
  it("300 of commissions with a 20% cap on 1,000 → scaled to 200", () => {
    expect(commissionCapScale(snap(20))).toBeCloseTo(200 / 300, 10);
  });
  it("cap frozen into the snapshot from the owner setting", async () => {
    const tx = baseTx({
      staffReferralLink: { findUnique: vi.fn().mockResolvedValue({ id: "link-1", token: "S", userId: "u", createdAt: new Date(), user: { commissionRate: 5, commissionType: "percentage" } }) },
      siteContent: { findUnique: vi.fn().mockResolvedValue({ content: JSON.stringify({ maxTotalCommissionPercent: 15 }) }) },
    });
    const raw = await buildMembershipCommissionSnapshotTx(tx, {
      staffReferralLinkId: "link-1",
      partnerCommissionBase: 900,
      customerPaidAmount: 600,
    } as any);
    expect(parseMembershipCommissionSnapshot(raw).cap).toEqual({ percent: 15, baseAmount: 900 });
  });
});

describe("cancel / refund takes back unpaid commissions", () => {
  it("cancels open rows, keeps paid ones and reports them", async () => {
    const mk = (rows: any[]) => ({
      findMany: vi.fn().mockResolvedValue(rows),
      updateMany: vi.fn().mockImplementation(({ where }: any) => Promise.resolve({ count: where.id.in.length })),
    });
    const tx: any = {
      partnerCommission: mk([{ id: "pc", amount: 100, status: "pending" }]),
      agentCommission: mk([]),
      salesAgentCommission: mk([{ id: "sa", amount: 50, status: "settled" }]),
      managerCommission: mk([{ id: "mc", amount: 5, status: "earned" }]),
      managerPartnerCommission: mk([]),
      staffCommission: mk([{ id: "st", amount: 30, status: "earned" }]),
      trainerCommission: mk([{ id: "tr", amount: 20, status: "earned" }]),
      nutritionCommission: mk([]),
      marketingCommission: mk([]),
      commissionPayoutItem: {
        findMany: vi.fn().mockImplementation(({ where }: any) =>
          Promise.resolve(where.commissionType === "trainer" ? [{ commissionId: "tr" }] : []),
        ),
      },
      friendOfferParticipant: { findUnique: vi.fn().mockResolvedValue(null) },
      coachMembershipEarning: {
        findUnique: vi.fn().mockResolvedValue({ id: "c", status: "calculated", commissionAmountMinor: 4000 }),
        update: vi.fn().mockResolvedValue({}),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const r = await reverseMembershipCommissionsTx(tx, { userMembershipId: "m1", reason: "membership_cancelled" });
    expect(r.cancelled).toEqual({ partner: 1, manager: 1, staff: 1, coach_membership: 1 });
    expect(r.alreadyPaid.map((x) => x.id).sort()).toEqual(["sa", "tr"]);
    expect(tx.coachMembershipEarning.update).toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalled();
  });
});

describe("payroll month must be fully inside the period", () => {
  const p = (a: string, b: string) => ({ from: parseDateStart(a), to: parseDateEnd(b) });
  it("full month", () => expect(monthInsidePeriod("2026-11", p("2026-11-01", "2026-11-30"))).toBe(true));
  it("part of the month", () => expect(monthInsidePeriod("2026-11", p("2026-11-05", "2026-11-30"))).toBe(false));
  it("all time", () => expect(monthInsidePeriod("2026-11", { from: null, to: null })).toBe(true));
  it("quarter", () => expect(monthInsidePeriod("2026-11", p("2026-10-01", "2026-12-31"))).toBe(true));
});
