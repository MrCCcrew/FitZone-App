import { addCairoCalendarDays, cairoCalendarDateKey, cairoDateStartInstant, cairoWeekday } from "@/lib/fitzone-time";
import { cairoClock, cairoInstant, minutesToLabel, SLOT_STEP_MINUTES, type WeekHours } from "@/lib/restaurants/hours";

/**
 * Meal subscriptions of healthy restaurants — pure rules (no database), shared by the API and the pages.
 *
 * A package (MealPlan) = a period (weekly 7 days / monthly 30 days) + a number of meals + a fixed price
 * (+ the restaurant's own discount). The customer picks how many meals come in each delivery, the first
 * day and one delivery time; the deliveries are spread evenly over the period, and a day the restaurant
 * is closed at that time moves to the next day it is open.
 */

export const PLAN_PERIODS = { weekly: 7, monthly: 30 } as const;
export type PlanPeriod = keyof typeof PLAN_PERIODS;
export const PLAN_PERIOD_AR: Record<PlanPeriod, string> = { weekly: "أسبوعي", monthly: "شهري" };
export const MAX_MEALS_PER_DELIVERY = 6;
export const MAX_PLAN_MEALS = 90;
/** The customer can change or postpone a delivery until this many hours before it. */
export const EDIT_CUTOFF_HOURS = 3;
/** The first delivery is at least this many days after subscribing (the restaurant needs to plan). */
export const START_MIN_DAYS = 1;
export const START_MAX_DAYS = 10;

export function isPlanPeriod(value: unknown): value is PlanPeriod {
  return value === "weekly" || value === "monthly";
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** What the customer pays for the package itself (delivery not included). */
export function planFinalPrice(price: number, discountPercent: number): number {
  const d = Math.min(90, Math.max(0, Number(discountPercent) || 0));
  return round2(Math.max(0, Number(price) || 0) * (1 - d / 100));
}

/** Checks a package the restaurant typed. Returns clean values or an Arabic error. */
export function validatePlanInput(raw: Record<string, unknown>):
  | { ok: true; value: { name: string; description: string | null; period: PlanPeriod; totalMeals: number; price: number; discountPercent: number } }
  | { ok: false; error: string } {
  const name = String(raw.name ?? "").trim().slice(0, 80);
  if (name.length < 2) return { ok: false, error: "اكتب اسم الباقة" };
  const period = raw.period;
  if (!isPlanPeriod(period)) return { ok: false, error: "اختار مدة الباقة: أسبوعي أو شهري" };
  const totalMeals = Math.round(Number(raw.totalMeals));
  if (!Number.isFinite(totalMeals) || totalMeals < 2 || totalMeals > MAX_PLAN_MEALS) return { ok: false, error: `عدد الوجبات لازم يكون من 2 لـ ${MAX_PLAN_MEALS}` };
  if (mealsPerDeliveryOptions(totalMeals, period).length === 0) return { ok: false, error: "عدد الوجبات ده مينفعش يتقسم على أيام المدة. جرّب عدد تاني" };
  const price = round2(Number(raw.price));
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: "اكتب سعر الباقة" };
  const discountPercent = round2(Number(raw.discountPercent ?? 0) || 0);
  if (discountPercent < 0 || discountPercent > 90) return { ok: false, error: "الخصم لازم يكون من 0 لـ 90%" };
  const description = String(raw.description ?? "").trim().slice(0, 600) || null;
  return { ok: true, value: { name, description, period, totalMeals, price, discountPercent } };
}

/** How many meals may come in one delivery: divides the package evenly, at most one delivery a day. */
export function mealsPerDeliveryOptions(totalMeals: number, period: PlanPeriod): number[] {
  const days = PLAN_PERIODS[period];
  const out: number[] = [];
  for (let m = 1; m <= Math.min(MAX_MEALS_PER_DELIVERY, totalMeals); m += 1) {
    if (totalMeals % m !== 0) continue;
    if (totalMeals / m > days) continue;
    out.push(m);
  }
  return out;
}

/** Days between deliveries: the deliveries spread evenly over the period. */
export function deliveryInterval(totalMeals: number, mealsPerDelivery: number, period: PlanPeriod): number {
  const deliveries = Math.max(1, Math.round(totalMeals / mealsPerDelivery));
  return Math.max(1, Math.floor(PLAN_PERIODS[period] / deliveries));
}

function addDays(dateKey: string, days: number): string {
  return cairoCalendarDateKey(addCairoCalendarDays(cairoDateStartInstant(dateKey), days));
}

function weekdayOf(dateKey: string): number {
  return cairoWeekday(cairoInstant(dateKey, 12 * 60));
}

/** The restaurant delivers at this time of day (minutes) on that weekday. */
export function deliversAt(hours: WeekHours, weekday: number, minutes: number): boolean {
  return (hours[weekday] ?? []).some(([o, c]) => minutes > o && minutes <= c);
}

/** Delivery times (every 30 minutes) the restaurant is open for on at least one day of the week. */
export function subscriptionTimeOptions(hours: WeekHours): Array<{ minutes: number; label: string; days: number }> {
  const out: Array<{ minutes: number; label: string; days: number }> = [];
  for (let m = SLOT_STEP_MINUTES; m <= 24 * 60; m += SLOT_STEP_MINUTES) {
    let days = 0;
    for (let d = 0; d < 7; d += 1) if (deliversAt(hours, d, m)) days += 1;
    if (days > 0) out.push({ minutes: m, label: minutesToLabel(m % (24 * 60)), days });
  }
  return out;
}

/** First days the customer may choose. */
export function startDateOptions(now: Date): string[] {
  const today = cairoClock(now).dateKey;
  const out: string[] = [];
  for (let i = START_MIN_DAYS; i <= START_MAX_DAYS; i += 1) out.push(addDays(today, i));
  return out;
}

/**
 * The delivery instants. Each delivery is `intervalDays` after the previous planned day; a day the
 * restaurant doesn't deliver at that time moves forward (up to a week). Null when impossible.
 */
export function buildDeliveryDates(opts: {
  hours: WeekHours;
  startDateKey: string;
  minutes: number;
  deliveries: number;
  intervalDays: number;
}): Date[] | null {
  const { hours, minutes, deliveries, intervalDays } = opts;
  if (deliveries < 1 || deliveries > MAX_PLAN_MEALS) return null;
  const out: Date[] = [];
  let planned = opts.startDateKey;
  let lastUsed: string | null = null;
  for (let i = 0; i < deliveries; i += 1) {
    let day = planned;
    if (lastUsed && day <= lastUsed) day = addDays(lastUsed, 1);
    let tries = 0;
    while (!deliversAt(hours, weekdayOf(day), minutes)) {
      day = addDays(day, 1);
      tries += 1;
      if (tries > 7) return null;
    }
    out.push(cairoInstant(day, minutes));
    lastUsed = day;
    planned = addDays(planned, intervalDays);
  }
  return out;
}

/** The next day after `after` the restaurant delivers at that time (for a postponed delivery). */
export function nextDeliveryDayAfter(hours: WeekHours, after: Date, minutes: number): Date | null {
  let day = addDays(cairoClock(after).dateKey, 1);
  for (let i = 0; i < 8; i += 1) {
    if (deliversAt(hours, weekdayOf(day), minutes)) return cairoInstant(day, minutes);
    day = addDays(day, 1);
  }
  return null;
}

export type DeliveryItem = { productId: string; qty: number };

/** Meals of each delivery: the customer's chosen meals in turn. */
export function rotateMeals(mealIds: string[], mealsPerDelivery: number, deliveries: number): DeliveryItem[][] {
  const ids = mealIds.length > 0 ? mealIds : [];
  const out: DeliveryItem[][] = [];
  let k = 0;
  for (let d = 0; d < deliveries; d += 1) {
    const counts = new Map<string, number>();
    for (let i = 0; i < mealsPerDelivery; i += 1) {
      const id = ids[k % ids.length];
      k += 1;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    out.push([...counts.entries()].map(([productId, qty]) => ({ productId, qty })));
  }
  return out;
}

export function parseDeliveryItems(raw: string | null | undefined): DeliveryItem[] {
  try {
    const data = JSON.parse(raw ?? "[]");
    if (!Array.isArray(data)) return [];
    return data
      .map((x) => ({ productId: String(x?.productId ?? ""), qty: Math.max(1, Math.round(Number(x?.qty) || 1)) }))
      .filter((x) => x.productId);
  } catch {
    return [];
  }
}

/** Meals a customer picked for one delivery; must add up to the delivery size. */
export function normalizeDeliveryItems(raw: unknown, mealsPerDelivery: number, allowed: Set<string>): DeliveryItem[] | null {
  if (!Array.isArray(raw)) return null;
  const counts = new Map<string, number>();
  for (const x of raw) {
    const id = String((x as { productId?: unknown })?.productId ?? "");
    const qty = Math.round(Number((x as { qty?: unknown })?.qty) || 0);
    if (!allowed.has(id) || qty < 1) return null;
    counts.set(id, (counts.get(id) ?? 0) + qty);
  }
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  if (total !== mealsPerDelivery) return null;
  return [...counts.entries()].map(([productId, qty]) => ({ productId, qty }));
}

/** A delivery can still be changed by the customer. */
export function canEditDelivery(deliverAt: Date, now: Date): boolean {
  return deliverAt.getTime() - now.getTime() > EDIT_CUTOFF_HOURS * 3600_000;
}

/** Each meal's share of the package price (what the restaurant's commission is worked out on). */
export function perMealShare(packagePaid: number, totalMeals: number): number {
  return round2(packagePaid / Math.max(1, totalMeals));
}
