import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/app-session", () => ({ getCurrentAppUser: async () => null }));
import { formatScheduleLines } from "@/lib/ai-coach/engine";
import { extractCatalogSearchQuery } from "@/lib/catalog-query";

const cls = (name: string, trainer: string, schedules: Array<[string, string, number]>) => ({
  id: name, name, description: "", trainer, trainerSpecialty: "", category: null, type: "", subType: null, duration: "",
  schedules: schedules.map(([date, time, availableSpots]) => ({ date, time, availableSpots })),
}) as never;

describe("AI Coach schedule answers", () => {
  it("lists classes from all classes in date and time order, in 12-hour time", () => {
    const text = formatScheduleLines([
      cls("زومبا", "سارة", [["2026-12-03T00:00:00.000Z", "18:00", 5]]),
      cls("التخسيس", "منى", [["2026-12-02T00:00:00.000Z", "09:00", 0], ["2026-12-04T00:00:00.000Z", "09:00", 3]]),
    ], "ar", 8);
    const lines = text.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("التخسيس");
    expect(lines[0]).toContain("(مكتمل)");
    expect(lines[1]).toContain("زومبا");
    expect(lines[1]).toContain("م");
    expect(text).not.toMatch(/18:00/);
  });

  it("does not turn chat filler into a class name", () => {
    for (const q of ["رشحي لي كلاس مناسب", "مواعيد السيدات امته", "ما مواعيد اليوم"]) {
      expect(extractCatalogSearchQuery("class", q).isListAll).toBe(true);
    }
    expect(extractCatalogSearchQuery("class", "مواعيد اليوجا").searchTerm).toBe("اليوجا");
    expect(extractCatalogSearchQuery("membership", "رشحي لي باقة مناسبة").isListAll).toBe(true);
    expect(extractCatalogSearchQuery("membership", "وايه الاشتراكات").isListAll).toBe(true);
    expect(extractCatalogSearchQuery("membership", "عايزة أعرف أسعار الاشتراكات").isListAll).toBe(true);
    expect(extractCatalogSearchQuery("class", "طيب الجدول").isListAll).toBe(true);
    expect(extractCatalogSearchQuery("class", "ايه افضل كلاس للنحافة").searchTerm).toBe("تخسيس");
    expect(extractCatalogSearchQuery("product", "في منتجات عندكم تفيدني").isListAll).toBe(true);
    expect(extractCatalogSearchQuery("product", "ملابس بنات").searchTerm).toBe("ملابس بنات");
  });
});
