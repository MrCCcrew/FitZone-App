import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/admin/sections/TranslateButton", () => ({ TranslateButton: () => null }));

import { bundlePrice, defaultBundle, type LevelDraft } from "@/app/admin/sections/ProgramEditor";

const level = (price: number): LevelDraft => ({ price, priceBefore: null, duration: 30, classSessions: [], features: [], featuresEn: [] });
const levels = [level(490), level(650), level(800)];

describe("program together-choice pricing (on prices after discount)", () => {
  it("defaults: two levels 20% off, all three = level 1 × 3", () => {
    expect(defaultBundle(1, 2, 3)).toMatchObject({ mode: "percent", pct: 20 });
    expect(defaultBundle(2, 3, 3)).toMatchObject({ mode: "percent", pct: 20 });
    expect(defaultBundle(1, 3, 3)).toMatchObject({ mode: "level1x" });
  });

  it("levels 1–2: (490 + 650) × 0.8 = 912", () => {
    expect(bundlePrice(levels, { ...defaultBundle(1, 2, 3) })).toBe(912);
  });

  it("levels 2–3: (650 + 800) × 0.8 = 1160", () => {
    expect(bundlePrice(levels, { ...defaultBundle(2, 3, 3) })).toBe(1160);
  });

  it("all three: 490 × 3 = 1470", () => {
    expect(bundlePrice(levels, { ...defaultBundle(1, 3, 3) })).toBe(1470);
  });

  it("fixed price and another percentage", () => {
    expect(bundlePrice(levels, { from: 1, to: 2, mode: "fixed", pct: 0, price: 1000 })).toBe(1000);
    expect(bundlePrice(levels, { from: 1, to: 2, mode: "percent", pct: 10, price: 0 })).toBe(1026);
  });
});
