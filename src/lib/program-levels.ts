/**
 * Programs with ordered levels (e.g. برنامج الطاووس: levels 1, 2, 3).
 *
 * Each choice the customer can buy is a package that covers a range of levels
 * (programLevelFrom..programLevelTo), e.g. 1, 1–2, 1–3, 2, 2–3, 3 — each with its own price.
 *
 * Rule: a customer can only buy the range that starts at the level right after the highest level
 * she has already paid for (paid = membership active or expired). So: nothing yet → 1, 1–2, 1–3;
 * paid level 1 → 2 or 2–3; paid level 2 → 3.
 *
 * A level bought while the previous one is still running starts right away (sessions add up) and
 * its end date moves to after the previous one ends, so no days are lost.
 */

export type ProgramPackage = {
  programKey?: string | null;
  programLevelFrom?: number | null;
  programLevelTo?: number | null;
};

export type ProgramProgress = {
  /** Highest level already paid for in this program (0 = none). */
  highestPaidLevel: number;
  /** Latest end date among her active memberships of this program (null = none running). */
  runningUntil: Date | null;
};

/** Membership statuses that mean "paid for". */
export const PROGRAM_PAID_STATUSES = ["active", "expired"] as const;

export function normalizeProgramKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim().replace(/\s+/g, " ").slice(0, 60);
  return key || null;
}

export function programRange(plan: ProgramPackage): { key: string; from: number; to: number } | null {
  const key = normalizeProgramKey(plan.programKey);
  const from = Math.floor(Number(plan.programLevelFrom));
  const to = Math.floor(Number(plan.programLevelTo ?? plan.programLevelFrom));
  if (!key || !Number.isFinite(from) || !Number.isFinite(to) || from < 1 || to < from || to > 50) return null;
  return { key, from, to };
}

export function programRangeLabel(from: number, to: number) {
  return from === to ? `المستوى ${from}` : `المستويات ${from}–${to}`;
}

export type ProgramPurchaseCheck =
  | { ok: true; extraDays: number }
  | { ok: false; nextLevel: number; message: string };

/**
 * Can this customer buy this package now, and how many days to add so it ends after the
 * level she is still in. Non-program packages always pass with 0 extra days.
 */
export function checkProgramPurchase(
  plan: ProgramPackage,
  progress: ProgramProgress,
  now = new Date(),
): ProgramPurchaseCheck {
  const range = programRange(plan);
  if (!range) return { ok: true, extraDays: 0 };
  const nextLevel = progress.highestPaidLevel + 1;
  if (range.from !== nextLevel) {
    const message =
      range.from > nextLevel
        ? `لازم تشتركي في المستوى ${nextLevel} الأول قبل ${programRangeLabel(range.from, range.to)}.`
        : `إنتِ اشتركتي في ${programRangeLabel(range.from, Math.min(range.to, progress.highestPaidLevel))} قبل كده. اختاري من المستوى ${nextLevel}.`;
    return { ok: false, nextLevel, message };
  }
  const extraDays =
    progress.runningUntil && progress.runningUntil.getTime() > now.getTime()
      ? Math.ceil((progress.runningUntil.getTime() - now.getTime()) / 86_400_000)
      : 0;
  return { ok: true, extraDays };
}

type ProgressDb = {
  userMembership: {
    findMany(args: {
      where: Record<string, unknown>;
      select: Record<string, unknown>;
    }): Promise<Array<{ status: string; endDate: Date; membership: { programLevelTo: number | null } }>>;
  };
};

/** Her progress in one program, from her paid memberships. */
export async function readProgramProgress(db: ProgressDb, userId: string, programKey: string): Promise<ProgramProgress> {
  const rows = await db.userMembership.findMany({
    where: {
      userId,
      status: { in: [...PROGRAM_PAID_STATUSES] },
      membership: { programKey },
    },
    select: { status: true, endDate: true, membership: { select: { programLevelTo: true } } },
  });
  let highestPaidLevel = 0;
  let runningUntil: Date | null = null;
  for (const row of rows) {
    highestPaidLevel = Math.max(highestPaidLevel, Number(row.membership.programLevelTo ?? 0) || 0);
    if (row.status === "active" && (!runningUntil || row.endDate > runningUntil)) runningUntil = row.endDate;
  }
  return { highestPaidLevel, runningUntil };
}
