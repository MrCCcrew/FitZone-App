import { describe, expect, it } from "vitest";
import { resolveRecordedDurationMs } from "@/lib/ai-coach/voice/recording-duration";

describe("B130 accurate recording duration", () => {
  it("uses valid browser metadata", () => {
    expect(resolveRecordedDurationMs(2.5, 1000, 3000)).toBe(2500);
  });

  it("falls back to recording stop time, not inspection completion", () => {
    const stoppedAt = 3500;
    expect(resolveRecordedDurationMs(null, 1000, stoppedAt)).toBe(2500);
  });

  it("handles Infinity without inflating elapsed time", () => {
    expect(resolveRecordedDurationMs(Infinity, 1000, 2000)).toBe(1000);
  });

  it("rejects reversed or invalid timestamps", () => {
    expect(resolveRecordedDurationMs(null, 2000, 1000)).toBe(0);
    expect(resolveRecordedDurationMs(null, NaN, 3000)).toBe(0);
  });
});
