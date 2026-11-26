import { describe, expect, it } from "vitest";
import { selectObsoleteUnbookedScheduleIds } from "@/lib/class-weekly-schedule-cleanup";

const slots = [
  { id: "old-sunday", date: new Date("2030-01-06T00:00:00Z"), time: "18:00" },
  { id: "new-tuesday", date: new Date("2030-01-08T00:00:00Z"), time: "19:00" },
  { id: "wrong-hour", date: new Date("2030-01-08T00:00:00Z"), time: "18:00" },
];

describe("B148 safe weekly schedule replacement", () => {
  it("preserves existing occurrences matching the new pattern", () => {
    expect(selectObsoleteUnbookedScheduleIds(
      slots, "\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621", "19:00",
    )).toEqual(["old-sunday", "wrong-hour"]);
  });

  it("does not delete matching rows on an unchanged schedule", () => {
    expect(selectObsoleteUnbookedScheduleIds(
      [slots[1]], "\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621", "19:00",
    )).toEqual([]);
  });

  it("rejects unknown weekdays instead of guessing", () => {
    expect(() => selectObsoleteUnbookedScheduleIds(
      slots, "INVALID", "19:00",
    )).toThrow("INVALID_WEEKLY_DAY");
  });

  it("does not mutate the supplied inventory", () => {
    const before = slots.map((slot) => ({ ...slot }));
    selectObsoleteUnbookedScheduleIds(
      slots, "\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621", "19:00",
    );
    expect(slots).toEqual(before);
  });
});
