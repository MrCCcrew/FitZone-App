import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
import { isPlanBoxCarrier, normalizePlanBoxDiscount, planBoxOfferId } from "@/lib/offer-box/plan-box";
import { appTargetFor } from "@/lib/share-links";

describe("custom plan Offer Box carrier", () => {
  it("is the hidden offer of exactly its own plan", () => {
    expect(planBoxOfferId("abc")).toBe("planbox_abc");
    expect(isPlanBoxCarrier({ id: "planbox_abc", membershipId: "abc" })).toBe(true);
    expect(isPlanBoxCarrier({ id: "planbox_abc", membershipId: "other" })).toBe(false);
    expect(isPlanBoxCarrier({ id: "abc", membershipId: "abc" })).toBe(false);
    expect(isPlanBoxCarrier({ id: "planbox_abc", membershipId: null })).toBe(false);
  });
  it("accepts an extra discount from 0 to 90%", () => {
    expect(normalizePlanBoxDiscount(10)).toBe(10);
    expect(normalizePlanBoxDiscount("")).toBe(0);
    expect(normalizePlanBoxDiscount(95)).toBeNull();
    expect(normalizePlanBoxDiscount(-1)).toBeNull();
  });
});

describe("program share link", () => {
  it("opens the program's levels on the offers page", () => {
    expect(appTargetFor("membership", "lvl1", "package", "الطاووس")).toBe(`/?page=offers&program=${encodeURIComponent("الطاووس")}`);
    expect(appTargetFor("membership", "p1", "package")).toBe("/?page=offers&plan=p1");
  });
});
