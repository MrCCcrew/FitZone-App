import { describe, expect, it } from "vitest";
import { collectionChannel, splitByChannel } from "@/lib/accounting/collection-channel";
import { calculateClubSalesAndOfferCollections } from "@/lib/accounting/club-sales-collection-summary";

describe("collectionChannel", () => {
  it("treats Paymob as online whatever the method label", () => {
    expect(collectionChannel("offer", "paymob")).toBe("online");
    expect(collectionChannel("wallet", "paymob")).toBe("online");
    expect(collectionChannel("paymob")).toBe("online");
  });
  it("treats cash, COD and manual as cash", () => {
    for (const m of ["cash", "cod", "instapay", "admin_manual", ""]) expect(collectionChannel(m)).toBe("cash");
  });
  it("treats free / points / site wallet as no new money", () => {
    for (const m of ["free", "points", "wallet", "offer_box"]) expect(collectionChannel(m)).toBe("none");
  });
  it("splits a store month: 160 COD in cash", () => {
    const r = splitByChannel(
      [{ t: 160, m: "cod" }, { t: 300, m: "paymob" }, { t: 50, m: "wallet" }],
      (x) => x.t,
      (x) => collectionChannel(x.m),
    );
    expect(r).toEqual({ cash: 160, online: 300, total: 460 });
  });
});

describe("club sales KPI includes friend offers", () => {
  it("adds friend-offer collections", () => {
    expect(
      calculateClubSalesAndOfferCollections({ membershipRevenue: 3435, bookingRevenue: 0, offerBoxCollected: 1665, friendOfferCollected: 585 }),
    ).toBe(5685);
  });
});
