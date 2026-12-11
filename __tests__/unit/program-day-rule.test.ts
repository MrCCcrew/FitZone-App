import { describe, expect, it } from "vitest";
import { checkProgramDays, programDayRule, programDaysWithAllTypes } from "@/lib/class-session-limits";

const split = [
  { classType: "سيلف ديفنس", classTypeId: "sd", sessions: 6 },
  { classType: "كيك بوكس", classTypeId: "kb", sessions: 6 },
];
const KB = { id: "c1", classTypeId: "kb", type: "كيك بوكس" };
const SD = { id: "c2", classTypeId: "sd", type: "سيلف ديفنس" };

describe("program day rule (الطاووس)", () => {
  const rule = programDayRule(split)!;
  it("applies only to packages split between 2+ types", () => {
    expect(rule).toHaveLength(2);
    expect(programDayRule([{ classTypeId: "kb", sessions: 12 }])).toBeNull();
  });
  it("accepts two days with one of each type", () => {
    expect(checkProgramDays(rule, [{ day: "الاثنين", gymClass: KB }, { day: "الاثنين", gymClass: SD }, { day: "الخميس", gymClass: KB }, { day: "الخميس", gymClass: SD }])).toEqual({ ok: true });
  });
  it("refuses kickboxing alone on a day", () => {
    const r = checkProgramDays(rule, [{ day: "الاثنين", gymClass: KB }, { day: "الخميس", gymClass: KB }, { day: "الخميس", gymClass: SD }]);
    expect(r.ok).toBe(false);
  });
  it("refuses two of the same type on one day, and the wrong number of days", () => {
    expect(checkProgramDays(rule, [{ day: "الاثنين", gymClass: SD }, { day: "الاثنين", gymClass: { ...SD, id: "c3" } }]).ok).toBe(false);
    expect(checkProgramDays(rule, [{ day: "الاثنين", gymClass: KB }, { day: "الاثنين", gymClass: SD }]).ok).toBe(false);
  });
  it("shows only days that have every type", () => {
    const days = programDaysWithAllTypes(rule, [
      { day: "الاثنين", ...KB }, { day: "الاثنين", ...SD }, { day: "السبت", ...SD }, { day: "الخميس", ...KB },
    ]);
    expect([...days]).toEqual(["الاثنين"]);
  });
});
