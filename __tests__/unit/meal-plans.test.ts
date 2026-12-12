import { describe, expect, it } from "vitest";
import { parseHours } from "@/lib/restaurants/hours";
import { buildDeliveryDates, deliveryInterval, mealsPerDeliveryOptions, planFinalPrice, rotateMeals, validatePlanInput, normalizeDeliveryItems, canEditDelivery } from "@/lib/restaurants/meal-plans";
import { cairoClock } from "@/lib/restaurants/hours";

const open = (d: number[]) => parseHours(Object.fromEntries(d.map((x) => [String(x), [["10:00", "21:00"]]])));

describe("meal plans", () => {
  it("price after discount", () => {
    expect(planFinalPrice(1000, 10)).toBe(900);
    expect(planFinalPrice(1000, 0)).toBe(1000);
  });
  it("meals per delivery options", () => {
    expect(mealsPerDeliveryOptions(7, "weekly")).toEqual([1, 7].filter((m) => m <= 6));
    expect(mealsPerDeliveryOptions(30, "monthly")).toEqual([1, 2, 3, 5, 6]);
    expect(mealsPerDeliveryOptions(14, "weekly")).toEqual([2]);
    expect(deliveryInterval(30, 3, "monthly")).toBe(3);
    expect(deliveryInterval(7, 1, "weekly")).toBe(1);
  });
  it("validates input", () => {
    expect(validatePlanInput({ name: "x" }).ok).toBe(false);
    expect(validatePlanInput({ name: "باقة", period: "weekly", totalMeals: 13, price: 100 }).ok).toBe(false);
    const ok = validatePlanInput({ name: "باقة", period: "weekly", totalMeals: 7, price: 700, discountPercent: 5 });
    expect(ok.ok).toBe(true);
  });
  it("schedule skips closed days", () => {
    // 2026-12-13 is a Sunday; closed Friday (5)
    const dates = buildDeliveryDates({ hours: open([0, 1, 2, 3, 4, 6]), startDateKey: "2026-12-13", minutes: 13 * 60, deliveries: 7, intervalDays: 1 })!;
    const keys = dates.map((d) => cairoClock(d).dateKey);
    expect(keys).toEqual(["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-19", "2026-12-20"]);
    expect(cairoClock(dates[0]).minutes).toBe(13 * 60);
    expect(buildDeliveryDates({ hours: open([]), startDateKey: "2026-12-13", minutes: 600, deliveries: 2, intervalDays: 1 })).toBeNull();
  });
  it("rotates meals and checks picks", () => {
    expect(rotateMeals(["a", "b"], 3, 2)).toEqual([[{ productId: "a", qty: 2 }, { productId: "b", qty: 1 }], [{ productId: "b", qty: 2 }, { productId: "a", qty: 1 }]]);
    const allowed = new Set(["a", "b"]);
    expect(normalizeDeliveryItems([{ productId: "a", qty: 2 }], 2, allowed)).toEqual([{ productId: "a", qty: 2 }]);
    expect(normalizeDeliveryItems([{ productId: "c", qty: 2 }], 2, allowed)).toBeNull();
    expect(normalizeDeliveryItems([{ productId: "a", qty: 1 }], 2, allowed)).toBeNull();
    const now = new Date("2026-12-12T10:00:00Z");
    expect(canEditDelivery(new Date("2026-12-12T13:30:00Z"), now)).toBe(true);
    expect(canEditDelivery(new Date("2026-12-12T12:30:00Z"), now)).toBe(false);
  });
});
