import { describe, expect, it } from "vitest";
import {
  cairoInstant,
  closingAt,
  isOpenAt,
  nextOpening,
  normalizeHoursInput,
  parseHours,
  scheduleSlots,
  scheduledTimeProblem,
} from "@/lib/restaurants/hours";

// Every day 10:00–21:00 except Friday (5) closed.
const RAW = JSON.stringify({ 0: [["10:00", "21:00"]], 1: [["10:00", "21:00"]], 2: [["10:00", "21:00"]], 3: [["10:00", "21:00"]], 4: [["10:00", "21:00"]], 5: [], 6: [["10:00", "21:00"]] });
const H = parseHours(RAW);
// 2026-12-10 is a Thursday (weekday 4); 2026-12-11 Friday; 2026-12-12 Saturday.
const thu = (hm: string) => cairoInstant("2026-12-10", Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)));

describe("restaurant hours", () => {
  it("open / closed by the Cairo clock", () => {
    expect(isOpenAt(H, thu("09:59"))).toBe(false);
    expect(isOpenAt(H, thu("10:00"))).toBe(true);
    expect(isOpenAt(H, thu("20:59"))).toBe(true);
    expect(isOpenAt(H, thu("21:00"))).toBe(false); // after 9 pm meals show as unavailable
  });

  it("next opening skips the closed Friday", () => {
    const next = nextOpening(H, thu("22:00"));
    expect(next?.toISOString()).toBe(cairoInstant("2026-12-12", 600).toISOString());
    expect(nextOpening(H, thu("12:00"))?.toISOString()).toBe(thu("12:00").toISOString());
    expect(closingAt(H, thu("12:00"))?.toISOString()).toBe(thu("21:00").toISOString());
  });

  it("pre-order slots start after the preparation time and stay inside the hours", () => {
    const days = scheduleSlots(H, thu("19:40"), { leadMinutes: 45, daysAhead: 2 });
    expect(days[0].dateKey).toBe("2026-12-10");
    expect(days[0].times.map((t) => t.minutes)).toEqual([21 * 60 - 30, 21 * 60]); // 20:30 and 21:00
    expect(days.some((d) => d.dateKey === "2026-12-11")).toBe(false); // Friday closed
    expect(days[1].dateKey).toBe("2026-12-12");
    expect(days[1].times[0].minutes).toBe(10 * 60 + 30);
  });

  it("server check of a pre-order time", () => {
    const now = thu("12:00");
    expect(scheduledTimeProblem(H, thu("12:30"), now, { leadMinutes: 45 })).toMatch(/45/);
    expect(scheduledTimeProblem(H, thu("13:00"), now, { leadMinutes: 45 })).toBeNull();
    expect(scheduledTimeProblem(H, cairoInstant("2026-12-11", 13 * 60), now)).toMatch(/برا مواعيد/);
    expect(scheduledTimeProblem(H, thu("22:00"), now)).toMatch(/برا مواعيد/);
  });

  it("form input is cleaned and checked", () => {
    expect(normalizeHoursInput({ 0: [["10:00", "09:00"]] }).ok).toBe(false);
    expect(normalizeHoursInput({}).ok).toBe(false);
    const ok = normalizeHoursInput({ 2: [["9:00", "00:00"]] });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(parseHours(ok.value)[2]).toEqual([[540, 1440]]);
  });
});
