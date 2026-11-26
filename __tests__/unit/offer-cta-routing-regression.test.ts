import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const app = readFileSync(
  resolve(process.cwd(), "src/app/FitzoneApp.tsx"),
  "utf8",
);

describe("R19 offer CTA routing separation", () => {
  const start = app.indexOf("{/* CTA */}");
  const section = app.slice(start, start + 4200);

  it("retains the primary subscription action", () => {
    expect(start).toBeGreaterThan(-1);
    const main = section.slice(0, section.indexOf("</button>"));
    expect(main).toContain("startMembershipFlow(");
    expect(main).not.toContain("purchaseOfferBox(offer)");
    expect(main).toContain('disabled={cd.expired}');
  });

  it("retains an independent Offer Box purchase button", () => {
    const boxStart = section.indexOf(
      'data-offer-box-id={offer.id}',
    );
    expect(boxStart).toBeGreaterThan(0);
    const box = section.slice(boxStart, boxStart + 450);
    expect(box).toContain(
      "onClick={() => void purchaseOfferBox(offer)}",
    );
    expect(box).not.toContain("startMembershipFlow(");
  });

  it("preserves the existing friend-offer route", () => {
    const main = section.slice(0, section.indexOf("</button>"));
    expect(main).toContain("offer.friendOfferEnabled");
    expect(main).toContain('navigate("offers")');
  });
});