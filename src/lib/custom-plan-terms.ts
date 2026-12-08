/**
 * Terms of a "custom" (عرض تخصيص) plan for the months a customer picks.
 *
 * Two optional extras (admin-editable, all old plans unchanged):
 *  - fixed choices (`customTiers`): the customer picks one of the listed months only, and each
 *    choice has its own sessions per month (e.g. 3×9, 6×10, 9×11);
 *  - birth-year price (`priceMode = "birth_year"`): price per month = birth year ÷ divisor,
 *    rounded to the nearest pound (1990 ÷ 12 = 165.83 → 166). The birth year is read from the
 *    customer's Egyptian national ID, which is never stored.
 *
 * Pure: used by the server (the price that is charged) and by the customer screen (display).
 */

export type CustomTier = { months: number; sessionsPerMonth: number };

export type CustomPlanInput = {
  price: number;
  sessionsCount?: number | null;
  minMonths?: number | null;
  maxMonths?: number | null;
  discountPct?: number | null;
  customTiers?: string | CustomTier[] | null;
  priceMode?: string | null;
  birthYearDivisor?: number | null;
};

export type CustomPlanTerms =
  | {
      ok: true;
      months: number;
      monthlyPrice: number;
      price: number;
      durationDays: number;
      sessionsCount: number | null;
    }
  | { ok: false; code: "MONTHS_INVALID" | "BIRTH_YEAR_REQUIRED" | "PLAN_INVALID"; message: string };

export const DEFAULT_BIRTH_YEAR_DIVISOR = 12;

export function parseCustomTiers(value: CustomPlanInput["customTiers"]): CustomTier[] {
  let raw: unknown = value;
  if (typeof value === "string") {
    try {
      raw = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const tiers: CustomTier[] = [];
  for (const item of raw) {
    const months = Math.floor(Number((item as CustomTier)?.months));
    const perMonth = Math.floor(Number((item as CustomTier)?.sessionsPerMonth));
    if (!Number.isFinite(months) || months < 1 || months > 36) continue;
    if (!Number.isFinite(perMonth) || perMonth < 0 || perMonth > 100) continue;
    if (seen.has(months)) continue;
    seen.add(months);
    tiers.push({ months, sessionsPerMonth: perMonth });
  }
  return tiers.sort((a, b) => a.months - b.months);
}

export function isBirthYearPlan(plan: Pick<CustomPlanInput, "priceMode">) {
  return plan.priceMode === "birth_year";
}

export function birthYearDivisorOf(plan: Pick<CustomPlanInput, "birthYearDivisor">) {
  const d = Math.floor(Number(plan.birthYearDivisor ?? DEFAULT_BIRTH_YEAR_DIVISOR));
  return Number.isFinite(d) && d >= 1 && d <= 1000 ? d : DEFAULT_BIRTH_YEAR_DIVISOR;
}

/** Price per month for a birth year: year ÷ divisor, rounded to the nearest pound. */
export function birthYearMonthlyPrice(birthYear: number, divisor: number) {
  return Math.round(birthYear / divisor);
}

/** The months a customer may pick, in order. */
export function customPlanMonthChoices(plan: CustomPlanInput): number[] {
  const tiers = parseCustomTiers(plan.customTiers);
  if (tiers.length) return tiers.map((t) => t.months);
  const min = plan.minMonths ?? 3;
  const max = plan.maxMonths ?? 6;
  if (max < min) return [];
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}

/** Months, days and sessions only (no price): for previews that don't charge anything. */
export function resolveCustomPlanLength(plan: CustomPlanInput, selectedMonths: unknown) {
  const terms = resolveCustomPlanTerms({ ...plan, price: 0, priceMode: "fixed" }, { selectedMonths });
  return terms.ok ? { months: terms.months, durationDays: terms.durationDays, sessionsCount: terms.sessionsCount } : null;
}

export function resolveCustomPlanTerms(
  plan: CustomPlanInput,
  input: { selectedMonths: unknown; birthYear?: number | null },
): CustomPlanTerms {
  const months = Math.floor(Number(input.selectedMonths ?? 0));
  const tiers = parseCustomTiers(plan.customTiers);
  const tier = tiers.find((t) => t.months === months) ?? null;

  if (tiers.length) {
    if (!tier) {
      return {
        ok: false,
        code: "MONTHS_INVALID",
        message: `يرجى اختيار مدة من المدد المتاحة (${tiers.map((t) => t.months).join(" أو ")} شهور).`,
      };
    }
  } else {
    const min = plan.minMonths;
    const max = plan.maxMonths;
    if (!months || (min && months < min) || (max && months > max)) {
      return {
        ok: false,
        code: "MONTHS_INVALID",
        message: `يرجى اختيار عدد شهور صالح (${min ?? 1} - ${max ?? 12} شهور).`,
      };
    }
  }

  let monthlyPrice = Number(plan.price);
  if (isBirthYearPlan(plan)) {
    const year = Math.floor(Number(input.birthYear ?? 0));
    if (!year || year < 1900 || year > 2100) {
      return {
        ok: false,
        code: "BIRTH_YEAR_REQUIRED",
        message: "للاشتراك في العرض ده، اكتبي الرقم القومي عشان نحسب السعر من سنة ميلادك.",
      };
    }
    monthlyPrice = birthYearMonthlyPrice(year, birthYearDivisorOf(plan));
  }
  if (!Number.isFinite(monthlyPrice) || monthlyPrice < 0) {
    return { ok: false, code: "PLAN_INVALID", message: "إعدادات العرض غير صحيحة. يرجى التواصل مع الإدارة." };
  }

  const pct = plan.discountPct ?? 0;
  const price = Math.round(monthlyPrice * months * (1 - pct / 100) * 100) / 100;

  let sessionsCount: number | null = plan.sessionsCount ?? null;
  if (tier) {
    sessionsCount = tier.sessionsPerMonth * months;
  } else if (sessionsCount && plan.maxMonths) {
    sessionsCount = Math.round((sessionsCount / plan.maxMonths) * months);
  }

  return { ok: true, months, monthlyPrice, price, durationDays: months * 30, sessionsCount };
}
