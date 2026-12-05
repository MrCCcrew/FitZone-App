import { describe, expect, it } from "vitest";
import { DEFAULT_PARTNER_CATEGORIES, makeCategoryKey, cleanName } from "@/lib/partner-categories";
import { readFileSync } from "node:fs";

describe("partner categories", () => {
  it("keeps the 15 keys existing partners use", () => {
    expect(DEFAULT_PARTNER_CATEGORIES.map((c) => c.key)).toEqual([
      "beauty_center", "salon", "pharmacy", "clinic", "physiotherapy", "nutrition", "nursery",
      "education", "clothing", "spa", "restaurant", "sports", "supplement", "services", "other",
    ]);
  });
  it("the migration seeds the same keys", () => {
    const sql = readFileSync("prisma/migrations/20261205200000_partner_categories/migration.sql", "utf8");
    for (const c of DEFAULT_PARTNER_CATEGORIES) expect(sql).toContain(`'${c.key}', '${c.nameAr}'`);
  });
  it("makes a key from the English name and never reuses one", () => {
    expect(makeCategoryKey("Dental Clinic", new Set())).toBe("dental_clinic");
    expect(makeCategoryKey("Dental Clinic", new Set(["dental_clinic"]))).toBe("dental_clinic_2");
    expect(makeCategoryKey("", new Set())).toMatch(/^cat_[a-z0-9]+$/);
    expect(makeCategoryKey("  ", new Set())).toMatch(/^cat_/);
  });
  it("cleans names", () => {
    expect(cleanName("  عيادة   أسنان ")).toBe("عيادة أسنان");
  });
});
