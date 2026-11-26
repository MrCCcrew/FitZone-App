import { matchesOfferSearch } from "@/lib/ai-coach/catalog-tools";
import { describe, expect, it, vi } from "vitest";

const offers = vi.hoisted(() => vi.fn());
const customPlans = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@/lib/db", () => ({ db: { offer: { findMany: offers }, membership: { findMany: customPlans } } }));

import { appendCoachOfferEligibilityNote, formatCoachOfferDetails, searchActiveOffers } from "@/lib/ai-coach/catalog-tools";

describe("AI Coach offer catalog", () => {
  it("returns three active offers for a generic current-offers question", async () => {
    offers.mockResolvedValue([1, 2, 3].map((id) => ({
      id: String(id), title: `Offer ${id}`, titleEn: null, description: null, priceBefore: null,
      membership: null, specialPrice: null, discount: 0, expiresAt: new Date(), durationDays: null,
      sessionsCount: null, allowedClassTypes: [], features: null,
    })));

    const result = await searchActiveOffers("إيه العروض المتاحة حاليًا؟");

    expect(result).toHaveLength(3);
    expect(offers).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ isActive: true, expiresAt: expect.any(Object) }) }));
  });

  it("does not convert a database error to an empty result", async () => {
    offers.mockRejectedValue(new Error("database unavailable"));
    await expect(searchActiveOffers("offers")).rejects.toThrow("database unavailable");
  });

  it("returns an empty result when only expired offers are excluded by the date filter", async () => {
    offers.mockResolvedValue([]);
    await expect(searchActiveOffers("offers")).resolves.toEqual([]);
    expect(offers).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ expiresAt: expect.objectContaining({ gt: expect.any(Date) }) }) }));
  });
});

describe("R19 D126 named offer matching", () => {
  it("matches the actual offer name", () => {
    expect(matchesOfferSearch("عرض انا وبس للطلبة", "انا وبس")).toBe(true);
  });

  it("does not return another offer based on a single shared word", () => {
    expect(matchesOfferSearch("عرض انا والكل", "انا وبس")).toBe(false);
    expect(matchesOfferSearch("عرض سوا للطلبة", "انا وبس")).toBe(false);
  });

  it("preserves generic offer listing", () => {
    expect(matchesOfferSearch("عرض ملكة فيت زون", "العروض")).toBe(true);
  });
});

describe("R19 D128 offer response truth", () => {
  it("shows only verified catalog fields", () => {
    const description = formatCoachOfferDetails(
      { offerType: "standard", finalPrice: 570, durationDays: 90, sessionsCount: 12 }, "ar"
    );
    expect(description).toContain("570");
    expect(description).toContain("90");
    expect(description).toContain("12");
  });

  it("does not invent missing price or duration", () => {
    const description = formatCoachOfferDetails(
      { offerType: "standard", finalPrice: null, durationDays: null, sessionsCount: null }, "ar"
    );
    expect(description).toBe("");
  });

  it("warns about eligibility without declaring approval", () => {
    const answer = appendCoachOfferEligibilityNote("عرض أنا وبس", "not_student", "ar");
    expect(answer).toContain("مش طالبة");
    expect(answer).toContain("شروطه الحالية");
    expect(answer).not.toContain("مؤهلة");
  });

  it("does not append an eligibility warning to unrelated questions", () => {
    expect(appendCoachOfferEligibilityNote("العروض الحالية", undefined, "ar"))
      .toBe("العروض الحالية");
  });
});

// R19 D136 isolated offer routing
import {
  shouldUseCoachOfferReply,
} from "@/lib/ai-coach/offer-intent";

describe("R19 D136 offer intent routing", () => {
  it("routes the named offer without a keyword", () => {
    expect(shouldUseCoachOfferReply("offer_lookup", "انا وبس"))
      .toBe(true);
  });

  it("routes a fresh offer eligibility follow-up", () => {
    expect(shouldUseCoachOfferReply("offer_lookup", "انا مش طالبة"))
      .toBe(true);
  });

  it("preserves explicit offers and discounts", () => {
    expect(shouldUseCoachOfferReply("pricing", "عايزة أعرف العروض"))
      .toBe(true);
  });

  it("does not route unrelated nutrition requests as offers", () => {
    expect(shouldUseCoachOfferReply("nutrition_general", "تقييم وجبتي"))
      .toBe(false);
  });
});
