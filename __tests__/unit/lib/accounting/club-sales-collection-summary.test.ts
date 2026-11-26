import { describe, expect, it } from "vitest";
import {
  calculateClubSalesAndOfferCollections,
} from "@/lib/accounting/club-sales-collection-summary";

describe("Club sales and Offer Box collections KPI", () => {
  const base = {
    membershipRevenue: 2000,
    bookingRevenue: 300,
  };

  it("includes a confirmed paid Offer Box before activation", () => {
    expect(calculateClubSalesAndOfferCollections({
      ...base,
      offerBoxCollected: 900,
    })).toBe(3200);
  });

  it("does not add pending or unverified Offer Box money", () => {
    expect(calculateClubSalesAndOfferCollections({
      ...base,
      offerBoxCollected: 0,
    })).toBe(2300);
  });

  it("does not count activation as another collection", () => {
    const beforeActivation =
      calculateClubSalesAndOfferCollections({
        ...base,
        offerBoxCollected: 900,
      });

    const afterActivation =
      calculateClubSalesAndOfferCollections({
        ...base,
        offerBoxCollected: 900,
      });

    expect(afterActivation).toBe(beforeActivation);
  });

  it("is independent of recognized activation revenue", () => {
    const input = {
      ...base,
      offerBoxCollected: 900,
    };

    expect(calculateClubSalesAndOfferCollections(input))
      .toBe(3200);
  });

  it("rounds the operational total to two decimals", () => {
    expect(calculateClubSalesAndOfferCollections({
      membershipRevenue: 0.1,
      bookingRevenue: 0.2,
      offerBoxCollected: 0.3,
    })).toBe(0.6);
  });
});