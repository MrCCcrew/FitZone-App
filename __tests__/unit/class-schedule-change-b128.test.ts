import { describe, expect, it } from "vitest";
import { shouldRegenerateClassSchedule } from "@/lib/class-schedule-change";

describe("B128 class schedule mutation guard", () => {
  const before = { day: "Sunday", time: "18:00" };

  it("does not regenerate for unchanged day and time", () => {
    expect(shouldRegenerateClassSchedule(before, before)).toBe(false);
  });

  it("regenerates when the day changes", () => {
    expect(
      shouldRegenerateClassSchedule(before, {
        day: "Monday",
        time: "18:00",
      }),
    ).toBe(true);
  });

  it("regenerates when the time changes", () => {
    expect(
      shouldRegenerateClassSchedule(before, {
        day: "Sunday",
        time: "19:00",
      }),
    ).toBe(true);
  });

  it("retains the previous behavior if the original class is unavailable", () => {
    expect(shouldRegenerateClassSchedule(null, before)).toBe(true);
  });
});
