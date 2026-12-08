import { describe, expect, it } from "vitest";
import {
  customPlanMonthChoices,
  parseCustomTiers,
  resolveCustomPlanLength,
  resolveCustomPlanTerms,
} from "@/lib/custom-plan-terms";
import { parseEgyptianNationalIdBirthDate } from "@/lib/offer-age-eligibility";

const birthYearOffer = {
  price: 0,
  sessionsCount: null,
  minMonths: null,
  maxMonths: null,
  discountPct: 0,
  priceMode: "birth_year",
  birthYearDivisor: 12,
  customTiers: JSON.stringify([
    { months: 3, sessionsPerMonth: 9 },
    { months: 6, sessionsPerMonth: 10 },
    { months: 9, sessionsPerMonth: 11 },
  ]),
};

describe("custom plan terms", () => {
  it("keeps old range plans exactly as before", () => {
    const plan = { price: 500, sessionsCount: 72, minMonths: 3, maxMonths: 6, discountPct: 50 };
    const t = resolveCustomPlanTerms(plan, { selectedMonths: 4 });
    expect(t).toEqual({ ok: true, months: 4, monthlyPrice: 500, price: 1000, durationDays: 120, sessionsCount: 48 });
    expect(resolveCustomPlanTerms(plan, { selectedMonths: 7 }).ok).toBe(false);
    expect(customPlanMonthChoices(plan)).toEqual([3, 4, 5, 6]);
  });

  it("birth year offer: 3/6/9 months with 27/60/99 sessions", () => {
    const year1990 = { selectedMonths: 3, birthYear: 1990 };
    expect(resolveCustomPlanTerms(birthYearOffer, year1990)).toMatchObject({ ok: true, monthlyPrice: 166, price: 498, sessionsCount: 27, durationDays: 90 });
    expect(resolveCustomPlanTerms(birthYearOffer, { selectedMonths: 6, birthYear: 1990 })).toMatchObject({ price: 996, sessionsCount: 60 });
    expect(resolveCustomPlanTerms(birthYearOffer, { selectedMonths: 9, birthYear: 1990 })).toMatchObject({ price: 1494, sessionsCount: 99 });
    expect(customPlanMonthChoices(birthYearOffer)).toEqual([3, 6, 9]);
  });

  it("rounds to the nearest pound", () => {
    // 1980/12 = 165, 1985/12 = 165.42, 1987/12 = 165.58, 2004/12 = 167
    expect(resolveCustomPlanTerms(birthYearOffer, { selectedMonths: 3, birthYear: 1980 })).toMatchObject({ monthlyPrice: 165 });
    expect(resolveCustomPlanTerms(birthYearOffer, { selectedMonths: 3, birthYear: 1985 })).toMatchObject({ monthlyPrice: 165 });
    expect(resolveCustomPlanTerms(birthYearOffer, { selectedMonths: 3, birthYear: 1987 })).toMatchObject({ monthlyPrice: 166 });
    expect(resolveCustomPlanTerms(birthYearOffer, { selectedMonths: 3, birthYear: 2004 })).toMatchObject({ monthlyPrice: 167 });
  });

  it("refuses months outside the fixed choices and a missing birth year", () => {
    expect(resolveCustomPlanTerms(birthYearOffer, { selectedMonths: 4, birthYear: 1990 })).toMatchObject({ ok: false, code: "MONTHS_INVALID" });
    expect(resolveCustomPlanTerms(birthYearOffer, { selectedMonths: 3 })).toMatchObject({ ok: false, code: "BIRTH_YEAR_REQUIRED" });
  });

  it("previews length without a birth year", () => {
    expect(resolveCustomPlanLength(birthYearOffer, 9)).toEqual({ months: 9, durationDays: 270, sessionsCount: 99 });
    expect(resolveCustomPlanLength(birthYearOffer, 5)).toBeNull();
  });

  it("reads the year from the national ID", () => {
    expect(parseEgyptianNationalIdBirthDate("29005150101234")?.getUTCFullYear()).toBe(1990);
    expect(parseEgyptianNationalIdBirthDate("30401010101234")?.getUTCFullYear()).toBe(2004);
  });

  it("ignores bad tier data", () => {
    expect(parseCustomTiers("not json")).toEqual([]);
    expect(parseCustomTiers([{ months: 3, sessionsPerMonth: 9 }, { months: 3, sessionsPerMonth: 4 }, { months: 0, sessionsPerMonth: 1 }])).toEqual([{ months: 3, sessionsPerMonth: 9 }]);
  });
});
