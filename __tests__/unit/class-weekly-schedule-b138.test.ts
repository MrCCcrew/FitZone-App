import { describe, expect, it } from "vitest";
import { resolveClassWeeklySchedule } from "@/lib/class-weekly-schedule";

describe("B138 canonical weekly schedule", () => {
  const historical = {
    date: new Date("2030-01-06T00:00:00.000Z"),
    time: "18:00",
  };

  it("uses canonical schedule instead of old booked time", () => {
    expect(resolveClassWeeklySchedule({
      weeklyDay: "\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621",
      weeklyTime: "19:00",
    }, historical)).toEqual({
      day: "\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621",
      time: "19:00",
    });
  });

  it("preserves legacy fallback", () => {
    expect(resolveClassWeeklySchedule({
      weeklyDay: null,
      weeklyTime: null,
    }, historical)).toEqual({
      day: "\u0627\u0644\u0623\u062d\u062f",
      time: "18:00",
    });
  });

  it("handles no future schedule", () => {
    expect(resolveClassWeeklySchedule({}, null)).toEqual({
      day: "\u0627\u0644\u0623\u062d\u062f",
      time: "06:00",
    });
  });

  it("does not mutate booked history", () => {
    const previous = { ...historical };
    resolveClassWeeklySchedule({
      weeklyDay: "\u0627\u0644\u0627\u062b\u0646\u064a\u0646",
      weeklyTime: "20:00",
    }, historical);
    expect(historical).toEqual(previous);
  });
});
