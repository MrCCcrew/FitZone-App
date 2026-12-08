import { describe, expect, it, vi } from "vitest";
import { checkProgramPurchase, programRange, readProgramProgress } from "@/lib/program-levels";

const pkg = (from: number, to = from) => ({ programKey: "الطاووس", programLevelFrom: from, programLevelTo: to });
const now = new Date("2026-12-10T10:00:00Z");
const none = { highestPaidLevel: 0, runningUntil: null };

describe("program levels", () => {
  it("nothing yet: level 1, 1–2 and 1–3 only", () => {
    expect(checkProgramPurchase(pkg(1), none, now).ok).toBe(true);
    expect(checkProgramPurchase(pkg(1, 2), none, now).ok).toBe(true);
    expect(checkProgramPurchase(pkg(1, 3), none, now).ok).toBe(true);
    const l2 = checkProgramPurchase(pkg(2), none, now);
    expect(l2).toMatchObject({ ok: false, nextLevel: 1 });
    expect(checkProgramPurchase(pkg(2, 3), none, now).ok).toBe(false);
    expect(checkProgramPurchase(pkg(3), none, now).ok).toBe(false);
  });

  it("paid level 1: level 2 or 2–3, not 1 again, not 3", () => {
    const p = { highestPaidLevel: 1, runningUntil: null };
    expect(checkProgramPurchase(pkg(2), p, now).ok).toBe(true);
    expect(checkProgramPurchase(pkg(2, 3), p, now).ok).toBe(true);
    expect(checkProgramPurchase(pkg(1), p, now).ok).toBe(false);
    expect(checkProgramPurchase(pkg(1, 3), p, now).ok).toBe(false);
    expect(checkProgramPurchase(pkg(3), p, now)).toMatchObject({ ok: false, nextLevel: 2 });
  });

  it("paid levels 1–2: level 3 only; paid all: nothing", () => {
    expect(checkProgramPurchase(pkg(3), { highestPaidLevel: 2, runningUntil: null }, now).ok).toBe(true);
    expect(checkProgramPurchase(pkg(2, 3), { highestPaidLevel: 2, runningUntil: null }, now).ok).toBe(false);
    expect(checkProgramPurchase(pkg(3), { highestPaidLevel: 3, runningUntil: null }, now).ok).toBe(false);
  });

  it("bought while the previous level runs: ends after it", () => {
    const runningUntil = new Date("2026-12-20T10:00:00Z");
    expect(checkProgramPurchase(pkg(2), { highestPaidLevel: 1, runningUntil }, now)).toEqual({ ok: true, extraDays: 10 });
    expect(checkProgramPurchase(pkg(2), { highestPaidLevel: 1, runningUntil: new Date("2026-12-01") }, now)).toEqual({ ok: true, extraDays: 0 });
  });

  it("ordinary packages are never blocked", () => {
    expect(checkProgramPurchase({ programKey: null }, { highestPaidLevel: 5, runningUntil: null }, now)).toEqual({ ok: true, extraDays: 0 });
    expect(programRange({ programKey: "x", programLevelFrom: 3, programLevelTo: 2 })).toBeNull();
  });

  it("progress counts paid (active/expired) memberships only", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { status: "expired", endDate: new Date("2026-11-01"), membership: { programLevelTo: 1 } },
      { status: "active", endDate: new Date("2026-12-20"), membership: { programLevelTo: 2 } },
    ]);
    const progress = await readProgramProgress({ userMembership: { findMany } }, "u1", "الطاووس");
    expect(progress).toEqual({ highestPaidLevel: 2, runningUntil: new Date("2026-12-20") });
    expect(findMany.mock.calls[0][0].where).toMatchObject({ userId: "u1", status: { in: ["active", "expired"] }, membership: { programKey: "الطاووس" } });
  });
});
