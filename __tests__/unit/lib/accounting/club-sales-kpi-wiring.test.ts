import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const api = readFileSync(
  "src/app/api/admin/accounting/route.ts",
  "utf8",
);

const ui = readFileSync(
  "src/app/admin/sections/Accounting.tsx",
  "utf8",
);

const helper = readFileSync(
  "src/lib/accounting/club-sales-collection-summary.ts",
  "utf8",
);

describe("R19 independent Offer Box KPI wiring", () => {
  it("uses the actual confirmed Offer Box collection", () => {
    expect(api).toContain(
      "calculateClubSalesAndOfferCollections({",
    );
    expect(api).toMatch(
      /calculateClubSalesAndOfferCollections\(\{\s*membershipRevenue,\s*bookingRevenue,\s*offerBoxCollected,/,
    );
  });

  it("exposes the KPI in the accounting API", () => {
    expect(api).toMatch(
      /summary:\s*\{[\s\S]*?clubSalesAndOfferCollections,/,
    );
  });

  it("counts the box and friend offers on payment (paid = revenue)", () => {
    expect(api).toMatch(
      /const clubRevenue = round2\(\s*membershipRevenue \+\s*bookingRevenue \+\s*offerBoxCollected \+\s*friendOfferRevenue/,
    );
    expect(helper).not.toContain("offerBoxRevenue");
  });

  it("renders the operational KPI without replacing GL revenue", () => {
    expect(ui).toContain(
      'label="إجمالي مبيعات النادي وتحصيلات بوكس العروض"',
    );
    expect(ui).toContain(
      "fmt(s.clubSalesAndOfferCollections ?? 0)",
    );
    expect(ui).toContain("fmt(s.totalRevenue)");
  });

  it("does not include wallet topups in the new KPI", () => {
    expect(helper).not.toContain("walletTopupCollected");
    expect(helper).toContain("offerBoxCollected");
  });
});