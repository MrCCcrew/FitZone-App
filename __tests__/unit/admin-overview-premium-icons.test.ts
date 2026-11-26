import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const overview = readFileSync(
  resolve(process.cwd(), "src/app/admin/sections/Overview.tsx"),
  "utf8",
);

describe("FitZone premium admin overview icons", () => {
  it("renders four vector icons instead of emoji", () => {
    for (const icon of [
      "UsersRound",
      "WalletCards",
      "ClipboardCheck",
      "MessageSquareWarning",
    ]) {
      expect(overview).toContain(`<${icon} size={23}`);
    }

    for (const emoji of ["👥", "💰", "📦", "📝"]) {
      expect(overview).not.toContain(`icon: "${emoji}"`);
    }
  });

  it("uses distinct premium colors", () => {
    for (const color of [
      "text-pink-400",
      "text-emerald-400",
      "text-amber-400",
      "text-violet-400",
    ]) {
      expect(overview).toContain(color);
    }
  });

  it("keeps existing overview data sources", () => {
    expect(overview).toContain('fetch("/api/admin/overview"');
    expect(overview).toContain('fetch("/api/admin/action-center"');
    expect(overview).toContain("data.monthlyRevenue");
  });
});