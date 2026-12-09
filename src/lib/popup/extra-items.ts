import { db } from "@/lib/db";
import { validImageUrl } from "@/lib/popup/parse-offers";

/**
 * Popup cards that are not offers: a subscription / package / custom plan (membership),
 * a whole program, or a store product. Offers keep their own PopupOffer rows; these live in
 * SiteContent so the popup needs no schema change.
 */
export const POPUP_ITEMS_SECTION = "popup_items";
export type PopupExtraType = "membership" | "program" | "product";
const TYPES: PopupExtraType[] = ["membership", "program", "product"];

export type PopupExtraItem = {
  type: PopupExtraType;
  refId: string;
  imageUrl: string | null;
  badge: string | null;
  sortOrder: number;
  isActive: boolean;
};

export function parseExtraItems(value: unknown): { items: PopupExtraItem[] } | { error: string } {
  if (value === undefined || value === null) return { items: [] };
  if (!Array.isArray(value) || value.length > 3) return { error: "Invalid popup items" };
  const items: PopupExtraItem[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "Invalid popup item" };
    const r = raw as Record<string, unknown>;
    if (!TYPES.includes(r.type as PopupExtraType)) return { error: "Invalid popup item type" };
    if (typeof r.refId !== "string" || !r.refId || r.refId.length > 191) return { error: "Invalid popup item" };
    const key = `${r.type}:${r.refId}`;
    if (seen.has(key)) return { error: "Duplicate popup item" };
    seen.add(key);
    if (r.imageUrl != null && (typeof r.imageUrl !== "string" || !validImageUrl(r.imageUrl))) return { error: "Invalid popup image URL" };
    if (r.badge != null && (typeof r.badge !== "string" || r.badge.length > 100)) return { error: "Invalid popup badge" };
    if (r.isActive !== undefined && typeof r.isActive !== "boolean") return { error: "Invalid isActive value" };
    const sortOrder = Number.isInteger(r.sortOrder) && (r.sortOrder as number) >= 0 && (r.sortOrder as number) <= 100 ? (r.sortOrder as number) : items.length + 1;
    items.push({
      type: r.type as PopupExtraType,
      refId: r.refId,
      imageUrl: (r.imageUrl as string | null | undefined) ?? null,
      badge: (r.badge as string | null | undefined) || null,
      sortOrder,
      isActive: (r.isActive as boolean | undefined) ?? true,
    });
  }
  return { items };
}

export async function readExtraItems(): Promise<PopupExtraItem[]> {
  const row = await db.siteContent.findUnique({ where: { section: POPUP_ITEMS_SECTION }, select: { content: true } });
  if (!row) return [];
  try {
    const parsed = parseExtraItems(JSON.parse(row.content));
    return "items" in parsed ? parsed.items : [];
  } catch {
    return [];
  }
}

/** Where a popup card takes the customer. */
export function popupHref(type: PopupExtraType | "offer", m: { id: string; kind?: string | null }): string {
  if (type === "product") return `/?page=productDetail&product=${encodeURIComponent(m.id)}`;
  if (type === "offer") return `/?page=offers&offer=${encodeURIComponent(m.id)}`;
  if (m.kind === "subscription") return `/?page=memberships&plan=${encodeURIComponent(m.id)}`;
  return `/?page=offers&plan=${encodeURIComponent(m.id)}`;
}

function firstImage(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const list: unknown = JSON.parse(raw);
    if (Array.isArray(list)) {
      const hit = list.find((x): x is string => typeof x === "string" && x.length > 0);
      return hit ?? null;
    }
  } catch {
    // plain URL
  }
  return /^(https?:)?\//.test(raw) ? raw : null;
}

const programTitle = (name: string) => name.split(" — ")[0]?.trim() || name;

export type PopupCard = {
  id: string;
  offerId: string;
  membershipId: string | null;
  title: string;
  titleEn: string | null;
  imageUrl: string | null;
  badge: string | null;
  sortOrder: number;
  kind: "plan_item" | "product_item";
  href: string;
  pricingSource: {
    specialPrice: number | null;
    finalPrice: number | null;
    priceBefore: number | null;
    membershipPrice: number | null;
    membershipPriceAfter: number | null;
    membershipPriceBefore: number | null;
  };
  priceFrom: boolean;
  durationDays: number | null;
  sessionsCount: number | null;
  features: string | null;
  featuresEn: string | null;
};

const pricing = (price: number | null, before: number | null) => ({
  specialPrice: price,
  finalPrice: price,
  priceBefore: before != null && price != null && before > price ? before : null,
  membershipPrice: null,
  membershipPriceAfter: null,
  membershipPriceBefore: null,
});

/** Builds the customer cards for the given items, skipping anything no longer on sale. */
export async function buildExtraCards(items: PopupExtraItem[]): Promise<PopupCard[]> {
  const active = items.filter((i) => i.isActive);
  if (active.length === 0) return [];
  const membershipIds = active.filter((i) => i.type === "membership").map((i) => i.refId);
  const programKeys = active.filter((i) => i.type === "program").map((i) => i.refId);
  const productIds = active.filter((i) => i.type === "product").map((i) => i.refId);
  const [memberships, programRows, products] = await Promise.all([
    membershipIds.length
      ? db.membership.findMany({ where: { id: { in: membershipIds }, isActive: true, programHidden: false } })
      : Promise.resolve([]),
    programKeys.length
      ? db.membership.findMany({
          where: { programKey: { in: programKeys }, isActive: true, programHidden: false },
          orderBy: [{ programLevelFrom: "asc" }, { programLevelTo: "asc" }],
        })
      : Promise.resolve([]),
    productIds.length
      ? db.product.findMany({ where: { id: { in: productIds }, isActive: true, deletedAt: null } })
      : Promise.resolve([]),
  ]);

  const cards: PopupCard[] = [];
  for (const item of active) {
    const base = { id: `item:${item.type}:${item.refId}`, offerId: `item:${item.type}:${item.refId}`, badge: item.badge, sortOrder: item.sortOrder };
    if (item.type === "membership") {
      const m = memberships.find((x) => x.id === item.refId);
      if (!m || m.programKey) continue;
      const custom = m.kind === "custom";
      const price = custom ? null : (m.priceAfter ?? m.price);
      cards.push({
        ...base,
        membershipId: m.id,
        title: m.name,
        titleEn: m.nameEn,
        imageUrl: item.imageUrl ?? m.image,
        kind: "plan_item",
        href: popupHref("membership", m),
        pricingSource: pricing(price, m.priceBefore),
        priceFrom: false,
        durationDays: custom ? null : m.duration,
        sessionsCount: custom ? null : m.sessionsCount,
        features: m.features,
        featuresEn: m.featuresEn,
      });
    } else if (item.type === "program") {
      const levels = programRows.filter((x) => x.programKey === item.refId);
      const first = levels.find((x) => x.programLevelFrom === 1 && x.programLevelTo === 1) ?? levels[0];
      if (!first) continue;
      const price = first.priceAfter ?? first.price;
      cards.push({
        ...base,
        membershipId: first.id,
        title: programTitle(first.name),
        titleEn: first.nameEn ? programTitle(first.nameEn) : null,
        imageUrl: item.imageUrl ?? levels.find((x) => x.image)?.image ?? null,
        kind: "plan_item",
        href: popupHref("program", first),
        pricingSource: pricing(price, first.priceBefore),
        priceFrom: levels.length > 1,
        durationDays: null,
        sessionsCount: null,
        features: first.features,
        featuresEn: first.featuresEn,
      });
    } else {
      const p = products.find((x) => x.id === item.refId);
      if (!p) continue;
      cards.push({
        ...base,
        membershipId: null,
        title: p.name,
        titleEn: p.nameEn,
        imageUrl: item.imageUrl ?? firstImage(p.images),
        kind: "product_item",
        href: popupHref("product", p),
        pricingSource: pricing(p.price, p.oldPrice),
        priceFrom: false,
        durationDays: null,
        sessionsCount: null,
        features: null,
        featuresEn: null,
      });
    }
  }
  return cards;
}
