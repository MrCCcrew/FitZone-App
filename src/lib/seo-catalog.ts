import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { visibleMembershipWhere, visibleProductWhere, visibleTrainerWhere } from "@/lib/public-catalog";
import { firstImage } from "@/lib/share-links";

/**
 * Data for the search-engine pages (/memberships, /classes, /shop, /shop/[id], /trainers).
 * Same visibility rules as the app. Cached for 10 minutes so crawlers add almost no load.
 */

export const SITE = "https://fitzoneland.com";
/** The club on Google Maps (Google Business Profile). */
export const GOOGLE_MAPS_URL = "https://maps.google.com/?cid=16418806571356973854";
const TTL = 600;

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function clip(text: string | null | undefined, max = 160) {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export type SeoContact = {
  phone: string; whatsapp: string; email: string; address: string; hours: string;
  facebook: string; instagram: string; mapEmbed: string;
};

export const getSeoContact = unstable_cache(async (): Promise<SeoContact> => {
  const row = await db.siteContent.findUnique({ where: { section: "contact" } }).catch(() => null);
  const c = parseJson<Partial<SeoContact>>(row?.content, {});
  return {
    phone: String(c.phone ?? ""), whatsapp: String(c.whatsapp ?? ""), email: String(c.email ?? ""),
    address: String(c.address ?? ""), hours: String(c.hours ?? ""), facebook: String(c.facebook ?? ""),
    instagram: String(c.instagram ?? ""), mapEmbed: String(c.mapEmbed ?? ""),
  };
}, ["seo-contact"], { revalidate: TTL });

async function storeVisible() {
  const rows = await db.siteContent.findMany({ where: { section: { in: ["store_settings", "gift_only_products"] } } }).catch(() => []);
  const store = parseJson<{ enabled?: boolean }>(rows.find((r) => r.section === "store_settings")?.content, {});
  const giftOnly = parseJson<{ ids?: string[] }>(rows.find((r) => r.section === "gift_only_products")?.content, {});
  return { enabled: store.enabled !== false, giftOnly: new Set(Array.isArray(giftOnly.ids) ? giftOnly.ids : []) };
}

export type SeoMembership = {
  id: string; name: string; kind: string; price: number; priceBefore: number | null; duration: number;
  sessionsCount: number | null; features: string[]; subtitle: string; image: string | null; isFeatured: boolean;
};

export const getSeoMemberships = unstable_cache(async (): Promise<SeoMembership[]> => {
  const rows = await db.membership.findMany({ where: visibleMembershipWhere(), orderBy: [{ sortOrder: "asc" }, { price: "asc" }] });
  return rows
    .filter((m) => m.kind !== "trial")
    .map((m) => {
      const price = m.priceAfter ?? m.price;
      return {
        id: m.id, name: m.name, kind: m.kind, price,
        priceBefore: m.priceBefore && m.priceBefore > price ? m.priceBefore : null,
        duration: m.duration, sessionsCount: m.sessionsCount ?? null,
        features: parseJson<unknown[]>(m.features, []).filter((x): x is string => typeof x === "string").slice(0, 8),
        subtitle: clip(m.subtitle, 200), image: m.image ?? null, isFeatured: m.isFeatured,
      };
    });
}, ["seo-memberships"], { revalidate: TTL });

export type SeoClass = {
  id: string; name: string; description: string; category: string; duration: number; intensity: string;
  image: string | null; trainer: string | null; weekly: string | null;
};

export const getSeoClasses = unstable_cache(async (): Promise<SeoClass[]> => {
  const rows = await db.class.findMany({
    where: { isActive: true },
    include: { trainer: { select: { name: true, isActive: true } } },
    orderBy: [{ category: "asc" }, { name: "asc" }],
    take: 80,
  });
  return rows.map((c) => ({
    id: c.id, name: c.name, description: clip(c.description, 220), category: c.category ?? c.type ?? "",
    duration: c.duration, intensity: c.intensity, image: c.image ?? null,
    trainer: c.showTrainerName && c.trainer?.isActive ? c.trainer.name : null,
    weekly: c.weeklyDay && c.weeklyTime ? `${c.weeklyDay} ${c.weeklyTime}` : null,
  }));
}, ["seo-classes"], { revalidate: TTL });

export type SeoProduct = {
  id: string; name: string; description: string; price: number; oldPrice: number | null; category: string;
  categoryLabel: string; image: string | null; images: string[]; inStock: boolean; updatedAt: string;
  faqs: { q: string; a: string }[]; importantInfo: string;
};

function toProduct(p: {
  id: string; name: string; description: string | null; price: number; oldPrice: number | null; category: string;
  images: string | null; stock: number; reservedStock: number; trackInventory: boolean; updatedAt: Date; faqs: string | null; importantInfo: string | null;
}, labels: Map<string, string>): SeoProduct {
  const images = parseJson<unknown[]>(p.images, []).filter((x): x is string => typeof x === "string" && /^https?:\/\//.test(x)).slice(0, 6);
  return {
    id: p.id, name: p.name, description: (p.description ?? "").trim(), price: p.price,
    oldPrice: p.oldPrice && p.oldPrice > p.price ? p.oldPrice : null,
    category: p.category, categoryLabel: labels.get(p.category) ?? p.category,
    image: images[0] ?? firstImage(p.images), images,
    inStock: !p.trackInventory || p.stock - p.reservedStock > 0,
    updatedAt: p.updatedAt.toISOString(),
    faqs: parseJson<unknown[]>(p.faqs, [])
      .filter((f): f is { q: string; a: string } => !!f && typeof (f as { q?: unknown }).q === "string" && typeof (f as { a?: unknown }).a === "string")
      .slice(0, 8),
    importantInfo: (p.importantInfo ?? "").trim(),
  };
}

const PRODUCT_SELECT = {
  id: true, name: true, description: true, price: true, oldPrice: true, category: true, images: true,
  stock: true, reservedStock: true, trackInventory: true, updatedAt: true, faqs: true, importantInfo: true,
} as const;

async function categoryLabels() {
  const cats = await db.productCategory.findMany({ select: { key: true, label: true } }).catch(() => []);
  return new Map(cats.map((c) => [c.key, c.label]));
}

export const getSeoProducts = unstable_cache(async (): Promise<SeoProduct[]> => {
  const vis = await storeVisible();
  if (!vis.enabled) return [];
  const [rows, labels] = await Promise.all([
    db.product.findMany({ where: visibleProductWhere(), select: PRODUCT_SELECT, orderBy: [{ displayPriority: "desc" }, { createdAt: "desc" }], take: 500 }),
    categoryLabels(),
  ]);
  return rows.filter((p) => !vis.giftOnly.has(p.id)).map((p) => toProduct(p, labels));
}, ["seo-products"], { revalidate: TTL });

export const getSeoProduct = cache(async (id: string): Promise<SeoProduct | null> => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const vis = await storeVisible();
  if (!vis.enabled || vis.giftOnly.has(id)) return null;
  const [p, labels] = await Promise.all([
    db.product.findFirst({ where: { ...visibleProductWhere(), id }, select: PRODUCT_SELECT }),
    categoryLabels(),
  ]);
  return p ? toProduct(p, labels) : null;
});

export type SeoTrainer = { id: string; name: string; specialty: string; bio: string; image: string | null; certifications: string[] };

export const getSeoTrainers = unstable_cache(async (): Promise<SeoTrainer[]> => {
  const rows = await db.trainer.findMany({ where: visibleTrainerWhere(), orderBy: [{ sortOrder: "asc" }, { name: "asc" }], take: 60 });
  return rows.map((t) => ({
    id: t.id, name: t.name, specialty: t.specialty, bio: clip(t.bio, 260), image: t.image ?? null,
    certifications: parseJson<unknown[]>(t.certifications, []).filter((x): x is string => typeof x === "string").slice(0, 6),
  }));
}, ["seo-trainers"], { revalidate: TTL });

/** schema.org data for the club itself (Google uses it with the Google Maps listing). */
export function clubJsonLd(contact: SeoContact) {
  const sameAs = [contact.facebook, contact.instagram].filter((u) => /^https?:\/\//.test(u));
  return {
    "@context": "https://schema.org",
    "@type": "HealthClub",
    "@id": `${SITE}/#club`,
    name: "FitZone",
    alternateName: "فيت زون — نادي سيدات بني سويف",
    url: SITE,
    logo: `${SITE}/fitzone-logo.jpeg`,
    image: `${SITE}/fitzone-logo.jpeg`,
    description: "نادي رياضي للسيدات والأطفال في بني سويف: اشتراكات، كلاسات يوجا وزومبا وبيلاتس، مدربات متخصصات، ومتجر منتجات رياضية.",
    ...(contact.phone ? { telephone: contact.phone } : {}),
    ...(contact.email ? { email: contact.email } : {}),
    address: {
      "@type": "PostalAddress",
      ...(contact.address ? { streetAddress: contact.address } : {}),
      addressLocality: "بني سويف",
      addressRegion: "بني سويف",
      addressCountry: "EG",
    },
    geo: { "@type": "GeoCoordinates", latitude: 29.0760696, longitude: 31.0986147 },
    hasMap: GOOGLE_MAPS_URL,
    priceRange: "$$",
    currenciesAccepted: "EGP",
    sameAs: [...sameAs, GOOGLE_MAPS_URL],
  };
}

export function money(n: number) {
  return `${Math.round(n).toLocaleString("ar-EG")} ج.م`;
}
