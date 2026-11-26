import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ui = readFileSync(
  resolve(process.cwd(), "src/app/admin/sections/Accounting.tsx"),
  "utf8",
);

describe("R19 premium accounting tab icons", () => {
  it("uses 8 Lucide SVG components", () => {
    for (const name of [
      "ShoppingBag", "Dumbbell", "Settings2", "Handshake",
      "UsersRound", "ChartNoAxesCombined", "ClipboardList",
      "RefreshCw",
    ]) {
      expect(ui).toContain(`<${name} size={19}`);
    }
  });

  it("replaces emoji icon declarations", () => {
    for (const emoji of [
      "🛒", "🏋️", "⚙️", "🤝", "👥", "📊", "📋", "🔄",
    ]) {
      expect(ui).not.toContain(`icon: "${emoji}"`);
    }
  });

  it("preserves navigation and existing financial fields", () => {
    expect(ui).toContain("onClick={() => setTab(t.id)}");
    expect(ui).toContain("offerBoxCollected");
    expect(ui).toContain("offerBoxRevenue");
    expect(ui).toContain("totalOfferBoxPaid");
    expect(ui).toContain("إجمالي المدفوعات (كل الأنواع)");
  });
});