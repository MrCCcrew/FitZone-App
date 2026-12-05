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

  it("shows the box once, as the money paid", () => {
    expect(ui).toContain("بوكس العروض: ");
    expect(ui).toContain(
      "data.revenueBreakdown.offerBoxCollected ?? 0",
    );
  });

  it("counts the box on payment, never again on activation (paid = revenue)", () => {
    expect(api).toContain(
      "monthlyRevenue: currentRevenue.totalRevenue",
    );
    expect(api).toContain(
      "membershipRevenue + bookingRevenue + offerBox.collected",
    );
    expect(api).not.toContain(
      "membershipRevenue + bookingRevenue + offerBox.revenue",
    );
  });
});