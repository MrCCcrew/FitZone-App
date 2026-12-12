import type { Prisma } from "@prisma/client";
import { closingAt, DEFAULT_INSTANT_MINUTES, DEFAULT_SCHEDULE_DAYS, isOpenAt, nextOpening, parseHours, type WeekHours } from "@/lib/restaurants/hours";

/** A supplier of this kind is a healthy restaurant: its products are meals sold on its own page. */
export const RESTAURANT_KIND = "restaurant";

/** Restaurants a customer may see and order from. */
export const publicRestaurantWhere = (): Prisma.SupplierWhereInput => ({
  kind: RESTAURANT_KIND,
  isActive: true,
  deletedAt: null,
  portalEnabled: true,
  publishedAt: { not: null },
});

/** With the preview link: also restaurants that are set up but not published yet. */
export const previewRestaurantWhere = (): Prisma.SupplierWhereInput => ({
  kind: RESTAURANT_KIND,
  isActive: true,
  deletedAt: null,
  portalEnabled: true,
});

/** Meals a customer may see: approved, on, of a published restaurant (or any restaurant in preview). */
export const visibleMealWhere = (restaurantId?: string, preview = false): Prisma.ProductWhereInput => ({
  isActive: true,
  deletedAt: null,
  approvalStatus: "approved",
  ...(restaurantId ? { supplierId: restaurantId } : {}),
  supplier: { is: preview ? previewRestaurantWhere() : publicRestaurantWhere() },
});

export type RestaurantTimingFields = {
  openHours: string | null;
  isPaused: boolean;
  acceptsInstant: boolean;
  acceptsScheduled: boolean;
  instantMinutes: number;
  scheduleDaysAhead: number;
};

export type RestaurantState = {
  openNow: boolean;
  paused: boolean;
  /** An instant order can be placed right now. */
  instantNow: boolean;
  /** Pre-orders are taken (even while closed). */
  scheduled: boolean;
  instantMinutes: number;
  scheduleDaysAhead: number;
  nextOpenAt: string | null;
  closesAt: string | null;
};

export function restaurantHours(r: Pick<RestaurantTimingFields, "openHours">): WeekHours {
  return parseHours(r.openHours);
}

export function restaurantState(r: RestaurantTimingFields, now = new Date()): RestaurantState {
  const hours = restaurantHours(r);
  const openNow = !r.isPaused && isOpenAt(hours, now);
  const instantMinutes = r.instantMinutes > 0 ? r.instantMinutes : DEFAULT_INSTANT_MINUTES;
  const scheduleDaysAhead = r.scheduleDaysAhead > 0 ? r.scheduleDaysAhead : DEFAULT_SCHEDULE_DAYS;
  const next = r.isPaused ? null : nextOpening(hours, now);
  return {
    openNow,
    paused: r.isPaused,
    instantNow: openNow && r.acceptsInstant,
    scheduled: !r.isPaused && r.acceptsScheduled,
    instantMinutes,
    scheduleDaysAhead,
    nextOpenAt: openNow ? null : next ? next.toISOString() : null,
    closesAt: openNow ? closingAt(hours, now)?.toISOString() ?? null : null,
  };
}

export function parseImages(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return raw.startsWith("http") || raw.startsWith("/") ? [raw] : [];
  }
}

/** A URL-safe handle from the restaurant name (Arabic kept), unique enough with the id tail. */
export function makeSlug(name: string, id: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "restaurant"}-${id.slice(-5)}`;
}

/** Fields the restaurant may change on its page; they wait for the admin's approval. */
export const PROFILE_FIELDS = ["publicName", "publicNameEn", "logo", "cover", "publicDescription", "openHours", "instantMinutes", "acceptsInstant", "acceptsScheduled", "scheduleDaysAhead"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type ProfileChange = Partial<Record<ProfileField, string | number | boolean | null>>;

export function parseProfileChange(raw: string | null): ProfileChange | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return null;
    const out: ProfileChange = {};
    for (const key of PROFILE_FIELDS) if (key in data) out[key] = data[key];
    return out;
  } catch {
    return null;
  }
}
