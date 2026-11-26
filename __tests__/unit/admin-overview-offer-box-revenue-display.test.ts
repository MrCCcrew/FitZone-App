import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ui = readFileSync(
  resolve(process.cwd(), "src/app/admin/sections/Overview.tsx"),
  "utf8",
);

const api = readFileSync(
  resolve(process.cwd(), "src/app/api/admin/overview/route.ts"),
  "utf8",
);

describe("R19 overview Offer Box financial presentation", () => {
  it("keeps collected and recognized revenue separate at API", () => {
    expect(api).toContain(
      "offerBoxRevenue: currentRevenue.offerBoxRevenue",
    );
    expect(api).toContain(
      "offerBoxCollected: currentRevenue.offerBoxCollected",
    );
  });

  it("displays both financial categories in the overview", () => {
    expect(ui).toContain("بوكس العروض (تحصيل مؤكد)");
    expect(ui).toContain("بوكس العروض (إيراد معترف به)");
    expect(ui).toContain(
      "data.revenueBreakdown.offerBoxCollected ?? 0",
    );
    expect(ui).toContain(
      "data.revenueBreakdown.offerBoxRevenue ?? 0",
    );
  });

  it("does not add collection again to operating revenue", () => {
    expect(api).toContain(
      "monthlyRevenue: currentRevenue.totalRevenue",
    );
    expect(api).toContain(
      "membershipRevenue + bookingRevenue + offerBox.revenue",
    );
    expect(api).not.toContain(
      "membershipRevenue + bookingRevenue + offerBox.collected",
    );
  });
});