import { db } from "@/lib/db";

/**
 * Our own couriers (cash on delivery inside the governorate).
 *
 * Each courier is a Courier row tied 1:1 to a DeliveryCompany of type "internal_courier", so the existing
 * pieces keep working unchanged: an order is "assigned" by setting its deliveryCompanyId, delivery marks the
 * cash as collected by that company, and a courier statement (CourierRemittance) marks it handed over.
 */

export const COURIER_SETTINGS_SECTION = "courier_settings";
export const INTERNAL_COURIER_TYPE = "internal_courier";
export const COURIER_STATUSES = ["pending", "active", "suspended"] as const;
export const COURIER_VEHICLES = ["motorcycle", "bicycle", "car", "on_foot"] as const;

export type CourierSettings = {
  /** What the courier earns per delivered order (EGP), kept out of the cash he hands over. */
  feePerDelivery: number;
  /** Cash limit given to a new courier (EGP). */
  defaultCashLimit: number;
  /** The number the courier app's "call the office" button dials ("" = button hidden). */
  adminPhone: string;
  /**
   * What he earns in a given delivery area (the area of the order's delivery option, e.g. «شرق النيل»).
   * An area not listed here pays feePerDelivery.
   */
  areaFees: Array<{ area: string; fee: number }>;
};

const DEFAULT_SETTINGS: CourierSettings = { feePerDelivery: 25, defaultCashLimit: 2000, adminPhone: "", areaFees: [] };

const areaKey = (area: string) => area.trim().replace(/\s+/g, " ");

function parseAreaFees(value: unknown, fallback: CourierSettings["areaFees"]): CourierSettings["areaFees"] {
  if (!Array.isArray(value)) return fallback;
  const seen = new Set<string>();
  const out: CourierSettings["areaFees"] = [];
  for (const raw of value.slice(0, 50)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as { area?: unknown; fee?: unknown };
    const area = typeof r.area === "string" ? areaKey(r.area).slice(0, 100) : "";
    const fee = Number(r.fee);
    if (!area || seen.has(area) || !Number.isFinite(fee) || fee < 0 || fee > 1_000_000) continue;
    seen.add(area);
    out.push({ area, fee: Math.round(fee * 100) / 100 });
  }
  return out;
}

/** His fee for an order delivered to this area (the order's delivery option area). */
export function courierFeeForArea(settings: CourierSettings, area: string | null | undefined): number {
  const key = area ? areaKey(area) : "";
  const hit = key ? settings.areaFees.find((a) => a.area === key) : undefined;
  return hit ? hit.fee : settings.feePerDelivery;
}

/** His fee for one order, from the area of the delivery option the customer chose. */
export async function courierFeeForOrder(orderId: string, settings?: CourierSettings): Promise<number> {
  const s = settings ?? (await getCourierSettings());
  const order = await db.order.findUnique({ where: { id: orderId }, select: { deliveryOption: { select: { area: true } } } }).catch(() => null);
  return courierFeeForArea(s, order?.deliveryOption?.area ?? null);
}

/** A phone number to dial: digits with an optional leading +, 8 to 15 digits; "" when empty or invalid. */
export function normalizeDialPhone(input: unknown): string {
  if (typeof input !== "string") return "";
  const t = input.trim().replace(/[\s\-()]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  return /^\+?\d{8,15}$/.test(t) ? t : "";
}

const money = (value: unknown, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? Math.round(n * 100) / 100 : fallback;
};

export async function getCourierSettings(): Promise<CourierSettings> {
  const row = await db.siteContent.findUnique({ where: { section: COURIER_SETTINGS_SECTION }, select: { content: true } }).catch(() => null);
  let parsed: Partial<CourierSettings> = {};
  try {
    parsed = row?.content ? (JSON.parse(row.content) as Partial<CourierSettings>) : {};
  } catch {
    parsed = {};
  }
  return {
    feePerDelivery: money(parsed.feePerDelivery, DEFAULT_SETTINGS.feePerDelivery),
    defaultCashLimit: money(parsed.defaultCashLimit, DEFAULT_SETTINGS.defaultCashLimit),
    adminPhone: normalizeDialPhone(parsed.adminPhone),
    areaFees: parseAreaFees(parsed.areaFees, DEFAULT_SETTINGS.areaFees),
  };
}

export async function saveCourierSettings(input: Partial<CourierSettings>): Promise<CourierSettings> {
  const current = await getCourierSettings();
  const next: CourierSettings = {
    feePerDelivery: money(input.feePerDelivery, current.feePerDelivery),
    defaultCashLimit: money(input.defaultCashLimit, current.defaultCashLimit),
    adminPhone: input.adminPhone === undefined ? current.adminPhone : normalizeDialPhone(input.adminPhone),
    areaFees: input.areaFees === undefined ? current.areaFees : parseAreaFees(input.areaFees, current.areaFees),
  };
  const content = JSON.stringify(next);
  await db.siteContent.upsert({
    where: { section: COURIER_SETTINGS_SECTION },
    create: { section: COURIER_SETTINGS_SECTION, content },
    update: { content },
  });
  return next;
}

/** Egyptian mobile in local form (01xxxxxxxxx), or null. */
export function normalizeCourierPhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/[\s()-]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const local = digits.startsWith("+20") ? `0${digits.slice(3)}` : digits.startsWith("20") && digits.length === 12 ? `0${digits.slice(2)}` : digits;
  return /^01[0125]\d{8}$/.test(local) ? local : null;
}

/** 14-digit Egyptian national ID, or null. */
export function normalizeNationalId(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/\s/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  return /^[23]\d{13}$/.test(digits) ? digits : null;
}

/** Latitude/longitude pair from two numbers or from a Google Maps link / "lat,lng" text. Egypt only. */
export function parseMapSpot(input: unknown, lngInput?: unknown): { lat: number; lng: number } | null {
  let lat = Number.NaN;
  let lng = Number.NaN;
  if (lngInput !== undefined && lngInput !== null && lngInput !== "") {
    lat = Number(input);
    lng = Number(lngInput);
  } else if (typeof input === "string") {
    const text = decodeURIComponent(input.trim());
    const match =
      text.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) ||
      text.match(/[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) ||
      text.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) ||
      text.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
    if (match) {
      lat = Number(match[1]);
      lng = Number(match[2]);
    }
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < 21 || lat > 32 || lng < 24 || lng > 37) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/** Google Maps directions link (free, opens the app on phones). */
export function mapsDirectionsLink(lat: number | null | undefined, lng: number | null | undefined, fallbackText?: string | null) {
  if (typeof lat === "number" && typeof lng === "number") return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  const text = fallbackText?.trim();
  return text ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}` : null;
}

/**
 * Cash each courier is holding — one function for the admin, the dispatch screen and the store dashboard,
 * computed the same way as the courier's own wallet in his app (/api/courier/state):
 * - cashInHand: cash-on-delivery he collected (delivered) and hasn't handed over yet (codStatus "collected").
 * - feesOnCash: his delivery fees on those same orders; he keeps them, so toHandOver = cashInHand − feesOnCash.
 * - carryingNow: cash of orders he has picked up and not delivered yet (he'll collect it at the door).
 * - carrying: cash of all his open orders, picked up or not — what the cash limit counts before giving him more.
 */
export async function courierCashPositions(deliveryCompanyIds: string[]) {
  type Position = { cashInHand: number; feesOnCash: number; toHandOver: number; carryingNow: number; carrying: number; openOrders: number };
  const result = new Map<string, Position>();
  if (deliveryCompanyIds.length === 0) return result;
  for (const id of deliveryCompanyIds) result.set(id, { cashInHand: 0, feesOnCash: 0, toHandOver: 0, carryingNow: 0, carrying: 0, openOrders: 0 });
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const [collected, open] = await Promise.all([
    db.order.groupBy({
      by: ["deliveryCompanyId"],
      where: { deliveryCompanyId: { in: deliveryCompanyIds }, paymentMethod: "cod", codStatus: "collected" },
      _sum: { codCollectedAmount: true, courierShippingCost: true },
    }),
    db.order.findMany({
      where: {
        deliveryCompanyId: { in: deliveryCompanyIds },
        status: { notIn: ["delivered", "cancelled", "returned"] },
      },
      select: { deliveryCompanyId: true, total: true, paymentMethod: true, courierPickedUpAt: true },
    }),
  ]);
  for (const row of collected) {
    if (!row.deliveryCompanyId) continue;
    const entry = result.get(row.deliveryCompanyId);
    if (!entry) continue;
    entry.cashInHand = r2(Number(row._sum.codCollectedAmount ?? 0));
    entry.feesOnCash = r2(Number(row._sum.courierShippingCost ?? 0));
    entry.toHandOver = r2(entry.cashInHand - entry.feesOnCash);
  }
  for (const row of open) {
    if (!row.deliveryCompanyId) continue;
    const entry = result.get(row.deliveryCompanyId);
    if (!entry) continue;
    entry.openOrders += 1;
    if (row.paymentMethod !== "cod") continue;
    entry.carrying = r2(entry.carrying + Number(row.total ?? 0));
    if (row.courierPickedUpAt) entry.carryingNow = r2(entry.carryingNow + Number(row.total ?? 0));
  }
  return result;
}

/** Why a courier can't take this order right now, or null when he can. */
export function courierAssignBlocker(
  courier: { status: string; declarationSignedAt: Date | null; cashLimit: unknown },
  position: { cashInHand: number; carrying: number } | undefined,
  orderCash: number,
): string | null {
  if (courier.status !== "active") return "المندوب مش مفعّل.";
  if (!courier.declarationSignedAt) return "المندوب لسه ماوقّعش الإقرار.";
  const limit = Number(courier.cashLimit ?? 0);
  const holding = (position?.cashInHand ?? 0) + (position?.carrying ?? 0);
  if (limit > 0 && holding + orderCash > limit) {
    return `الكاش اللي مع المندوب (${holding} ج) + الطلب ده (${orderCash} ج) أكتر من الحد المسموح (${limit} ج). خليه يورّد الأول.`;
  }
  return null;
}

const SHORT_MAP_LINK = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\/[A-Za-z0-9_-]+\/?(\?.*)?$/;

/**
 * Like parseMapSpot, but also follows a Google Maps short link (maps.app.goo.gl/…) to the full link
 * that carries the coordinates. Only Google's own short-link hosts are fetched.
 */
export async function resolveMapSpot(input: string): Promise<{ lat: number; lng: number } | null> {
  const direct = parseMapSpot(input);
  if (direct) return direct;
  let url = input.trim();
  if (!SHORT_MAP_LINK.test(url)) return null;
  for (let hop = 0; hop < 4; hop++) {
    try {
      const res = await fetch(url, { method: "GET", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(6000) });
      const next = res.headers.get("location");
      if (!next) return null;
      const spot = parseMapSpot(next);
      if (spot) return spot;
      const nextUrl = new URL(next, url);
      if (!/(^|\.)google\.[a-z.]+$|(^|\.)goo\.gl$/.test(nextUrl.hostname)) return null;
      url = nextUrl.toString();
    } catch {
      return null;
    }
  }
  return null;
}
