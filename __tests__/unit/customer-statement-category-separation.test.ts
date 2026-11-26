import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const api = readFileSync(
  resolve(process.cwd(),
    "src/app/api/admin/accounting/customers-report/route.ts"),
  "utf8",
);

const ui = readFileSync(
  resolve(process.cwd(),
    "src/app/admin/sections/Accounting.tsx"),
  "utf8",
);

describe("R19 customer statement category separation", () => {
  it("preserves distinct confirmed paid categories", () => {
    expect(api).toContain("totalMembershipPaid,");
    expect(api).toContain("totalBookingPaid,");
    expect(api).toContain("totalOfferBoxPaid,");
    expect(api).toContain("offerBoxPurchases,");
  });

  it("labels combined total as all payment categories", () => {
    expect(api).toContain(
      "totalPaid: totalMembershipPaid + totalBookingPaid + totalOfferBoxPaid",
    );
    expect(ui).toContain("إجمالي المدفوعات (كل الأنواع)");
    expect(ui).toContain("row.totalMembershipPaid.toLocaleString");
    expect(ui).toContain("row.totalBookingPaid.toLocaleString");
    expect(ui).toContain("row.totalOfferBoxPaid ?? 0");
  });

  it("keeps paid but unactivated Offer Box visibly not started", () => {
    expect(ui).toContain('purchase.status === "available"');
    expect(ui).toContain('"paid_activation_pending"');
    expect(ui).toContain('"لم تبدأ"');
  });
});