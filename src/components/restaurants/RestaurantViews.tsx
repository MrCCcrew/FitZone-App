"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLang } from "@/lib/language";
import { optimizedImageUrl } from "@/lib/optimized-image";
import { askForPushSoon } from "@/lib/push-ask";
import { hoursSummary, scheduleSlots, WEEKDAYS_AR, type WeekHours } from "@/lib/restaurants/hours";
import { PlansSection } from "@/components/restaurants/MealSubscriptionViews";

/**
 * Healthy restaurants for customers: the list of restaurants, a restaurant's menu, and the checkout
 * (instant order within the restaurant's minutes, or a pre-order at a time inside its hours).
 * Meals have their own cart (one restaurant per order), separate from the store cart.
 */

export type Meal = {
  id: string;
  name: string;
  description: string;
  price: number;
  oldPrice: number | null;
  images: string[];
  category: string;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  available: boolean;
  isNew: boolean;
  isFeatured: boolean;
  createdAt: string;
};

export type PublicPlan = {
  id: string;
  name: string;
  description: string;
  period: "weekly" | "monthly";
  totalMeals: number;
  price: number;
  discountPercent: number;
  finalPrice: number;
  splits: number[];
};

export type PublicRestaurant = {
  id: string;
  slug: string;
  name: string;
  logo: string | null;
  cover: string | null;
  description: string;
  hours: WeekHours;
  state: {
    openNow: boolean;
    paused: boolean;
    instantNow: boolean;
    scheduled: boolean;
    instantMinutes: number;
    scheduleDaysAhead: number;
    nextOpenAt: string | null;
    closesAt: string | null;
  };
  meals: Meal[];
  /** Subscription packages the admin approved. */
  plans?: PublicPlan[];
  /** Seen only with the preview link: not published for customers yet. */
  draft?: boolean;
};

export type Navigate = (page: string, scrollTarget?: string) => void;

const SELECTED_KEY = "fitzone:restaurant";
const CART_KEY = "fitzone:restaurant-cart:v1";
const CART_EVENT = "fitzone-restaurant-cart-updated";

export const G = {
  green: "#16A34A",
  greenDark: "#166534",
  greenSoft: "#ECFDF3",
  greenBorder: "#BBF7D0",
  ink: "#2B0F1E",
  gray: "#6E4A5C",
  pink: "#E0156F",
  border: "#F5D0E0",
};

// ── Shared data ────────────────────────────────────────────────────────────────
let cache: { lang: string; at: number; data: PublicRestaurant[]; enabled: boolean; preview: boolean } | null = null;
const listeners = new Set<() => void>();

export function useRestaurants() {
  const { lang } = useLang();
  const [list, setList] = useState<PublicRestaurant[] | null>(cache && cache.lang === lang ? cache.data : null);
  const [enabled, setEnabled] = useState<boolean | null>(cache && cache.lang === lang ? cache.enabled : null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const sync = () => {
      if (cache && cache.lang === lang) {
        setList(cache.data);
        setEnabled(cache.enabled);
      }
    };
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, [lang]);
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/restaurants?lang=${lang}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { enabled?: boolean; preview?: boolean; restaurants: PublicRestaurant[] };
      cache = { lang, at: Date.now(), data: data.restaurants, enabled: data.enabled !== false, preview: data.preview === true };
      setList(data.restaurants);
      setEnabled(data.enabled !== false);
      listeners.forEach((fn) => fn());
    } catch {
      setError(true);
      setList((current) => current ?? []);
    }
  }, [lang]);
  useEffect(() => {
    // A minute-old list is fine for the home band; the menu reloads on open.
    if (cache && cache.lang === lang && Date.now() - cache.at < 60_000) return;
    void load();
  }, [lang, load]);
  return { restaurants: list, enabled, preview: Boolean(cache?.preview && cache.lang === lang), error, reload: load };
}

/** Whether the healthy-restaurants section is switched on (null while loading). */
export function useRestaurantsEnabled(): boolean | null {
  return useRestaurants().enabled;
}

export function openRestaurant(navigate: Navigate, r: { id: string; slug: string }) {
  try {
    window.sessionStorage.setItem(SELECTED_KEY, r.slug || r.id);
  } catch {
    /* storage blocked */
  }
  navigate("restaurant");
}

export function selectedRestaurantKey(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

export function rememberRestaurantKey(key: string) {
  try {
    window.sessionStorage.setItem(SELECTED_KEY, key);
  } catch {
    /* storage blocked */
  }
}

// ── Cart ───────────────────────────────────────────────────────────────────────
type CartLine = { productId: string; name: string; price: number; image: string | null; qty: number };
type MealCart = { restaurantId: string; restaurantName: string; items: CartLine[] };

function readCart(): MealCart | null {
  if (typeof window === "undefined") return null;
  try {
    const v = JSON.parse(window.localStorage.getItem(CART_KEY) ?? "null");
    return v && typeof v === "object" && Array.isArray(v.items) ? (v as MealCart) : null;
  } catch {
    return null;
  }
}
function writeCart(cart: MealCart | null) {
  try {
    if (!cart || cart.items.length === 0) window.localStorage.removeItem(CART_KEY);
    else window.localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(CART_EVENT));
}
export function useMealCart() {
  const [cart, setCart] = useState<MealCart | null>(null);
  useEffect(() => {
    const sync = () => setCart(readCart());
    sync();
    window.addEventListener(CART_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CART_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return cart;
}

function addMeal(r: PublicRestaurant, meal: Meal, t: (ar: string, en: string) => string): boolean {
  const current = readCart();
  if (current && current.restaurantId !== r.id && current.items.length > 0) {
    const ok = window.confirm(
      t(
        `السلة فيها وجبات من ${current.restaurantName}. الطلب الواحد بيكون من مطعم واحد. تفضّي السلة وتبدئي من ${r.name}؟`,
        `Your cart has meals from ${current.restaurantName}. One order is from one restaurant. Empty it and start with ${r.name}?`,
      ),
    );
    if (!ok) return false;
  }
  const cart: MealCart = current && current.restaurantId === r.id ? current : { restaurantId: r.id, restaurantName: r.name, items: [] };
  const line = cart.items.find((x) => x.productId === meal.id);
  if (line) line.qty = Math.min(20, line.qty + 1);
  else cart.items.push({ productId: meal.id, name: meal.name, price: meal.price, image: meal.images[0] ?? null, qty: 1 });
  cart.restaurantName = r.name;
  writeCart(cart);
  return true;
}

function setQty(productId: string, qty: number) {
  const cart = readCart();
  if (!cart) return;
  cart.items = cart.items.map((x) => (x.productId === productId ? { ...x, qty: Math.max(0, Math.min(20, qty)) } : x)).filter((x) => x.qty > 0);
  writeCart(cart);
}

// ── Small helpers ───────────────────────────────────────────────────────────────
export function useT() {
  const { lang } = useLang();
  return useCallback((ar: string, en: string) => (lang === "ar" ? ar : en), [lang]);
}

export function money(n: number, lang: string) {
  return `${n.toLocaleString(lang === "en" ? "en-US" : "ar-EG", { maximumFractionDigits: 2 })} ${lang === "en" ? "EGP" : "ج.م"}`;
}

function whenLabel(iso: string, lang: string) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }) === now.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  const tomorrow = d.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }) === new Date(now.getTime() + 86400000).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  const time = d.toLocaleTimeString(lang === "en" ? "en-US" : "ar-EG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Cairo" });
  if (sameDay) return lang === "en" ? `today ${time}` : `النهارده ${time}`;
  if (tomorrow) return lang === "en" ? `tomorrow ${time}` : `بكرة ${time}`;
  return `${d.toLocaleDateString(lang === "en" ? "en-US" : "ar-EG", { weekday: "long", timeZone: "Africa/Cairo" })} ${time}`;
}

/** Shown on the restaurant pages while the section is only visible through the preview link. */
export function PreviewBar() {
  const { preview } = useRestaurants();
  if (!preview) return null;
  return (
    <div style={{ background: "#1E1B4B", color: "#E0E7FF", fontSize: 13, fontWeight: 800, padding: "10px 16px", display: "flex", gap: 10, alignItems: "center", justifyContent: "center", flexWrap: "wrap" }}>
      👁️ وضع المعاينة — العميلات مش شايفين المطاعم دلوقتي. الطلبات اللي هتعملها حقيقية وبتوصل للمطعم.
      <a href="/api/restaurants/preview?off=1" style={{ color: "#A5B4FC", textDecoration: "underline" }}>اقفل المعاينة</a>
    </div>
  );
}

function StatusChip({ r }: { r: PublicRestaurant }) {
  const { lang } = useLang();
  const t = useT();
  const s = r.state;
  const style = (bg: string, fg: string) => ({ background: bg, color: fg, borderRadius: 999, padding: "4px 12px", fontSize: 12, fontWeight: 800, display: "inline-flex", alignItems: "center", gap: 6 });
  if (s.paused) return <span style={style("#FEE2E2", "#991B1B")}>{t("⏸️ واقف استقبال الطلبات مؤقتاً", "⏸️ Not taking orders right now")}</span>;
  if (s.openNow) return <span style={style(G.greenSoft, G.greenDark)}>🟢 {t(`مفتوح · توصيل خلال ${s.instantMinutes} دقيقة`, `Open · delivery in ${s.instantMinutes} min`)}</span>;
  return (
    <span style={style("#FFF7ED", "#9A3412")}>
      🌙 {t("مقفول دلوقتي", "Closed now")}
      {s.nextOpenAt ? ` · ${t("يفتح", "opens")} ${whenLabel(s.nextOpenAt, lang)}` : ""}
    </span>
  );
}

export const CSS = `
.fz-hr-wrap{max-width:1180px;margin:0 auto;padding:0 18px;}
.fz-hr-head{padding:34px 0 10px;}
.fz-hr-head h1{font-family:var(--fz-display);font-size:clamp(28px,4vw,44px);font-weight:900;color:${G.ink};margin:0;}
.fz-hr-head p{color:${G.gray};margin:8px 0 0;font-size:15px;}
.fz-hr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px;padding:18px 0 40px;}
.fz-hr-card{background:#fff;border:1px solid ${G.border};border-radius:28px;overflow:hidden;text-align:start;cursor:pointer;font-family:inherit;padding:0;box-shadow:0 12px 30px rgba(22,101,52,.08);transition:transform .25s,box-shadow .25s;display:flex;flex-direction:column;}
.fz-hr-card:hover{transform:translateY(-4px);box-shadow:0 20px 40px rgba(22,101,52,.15);}
.fz-hr-cover{position:relative;aspect-ratio:16/8;background:linear-gradient(135deg,#DCFCE7,#FFE1EE);}
.fz-hr-cover img{width:100%;height:100%;object-fit:cover;display:block;}
.fz-hr-logo{position:absolute;bottom:-26px;inset-inline-start:18px;width:62px;height:62px;border-radius:18px;border:3px solid #fff;background:#fff;object-fit:cover;box-shadow:0 6px 16px rgba(0,0,0,.12);display:grid;place-items:center;font-size:28px;overflow:hidden;}
.fz-hr-logo img{width:100%;height:100%;object-fit:cover;}
.fz-hr-body{padding:34px 18px 18px;display:flex;flex-direction:column;gap:8px;}
.fz-hr-body b{font-size:19px;color:${G.ink};}
.fz-hr-body small{color:${G.gray};font-size:13px;line-height:1.6;}
.fz-hr-menu-head{position:relative;border-radius:0 0 34px 34px;overflow:hidden;background:linear-gradient(135deg,#DCFCE7,#FFE1EE);min-height:190px;}
.fz-hr-menu-head img.cover{width:100%;height:240px;object-fit:cover;display:block;}
.fz-hr-sec{font-size:20px;font-weight:900;color:${G.ink};margin:26px 0 12px;}
.fz-hr-meals{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px;}
.fz-hr-meal{background:#fff;border:1px solid ${G.border};border-radius:24px;padding:10px;display:flex;flex-direction:column;gap:8px;}
.fz-hr-meal-img{position:relative;aspect-ratio:4/3;border-radius:18px;overflow:hidden;background:${G.greenSoft};}
.fz-hr-meal-img img{width:100%;height:100%;object-fit:cover;}
.fz-hr-off{position:absolute;inset:0;background:rgba(255,255,255,.72);display:grid;place-items:center;font-weight:900;color:#9A3412;font-size:14px;text-align:center;padding:10px;}
.fz-hr-nut{display:flex;flex-wrap:wrap;gap:6px;}
.fz-hr-nut span{background:${G.greenSoft};color:${G.greenDark};border-radius:999px;padding:3px 9px;font-size:11px;font-weight:800;}
.fz-hr-btn{border:0;border-radius:14px;min-height:44px;padding:0 16px;font-family:inherit;font-weight:900;font-size:14px;cursor:pointer;background:${G.green};color:#fff;}
.fz-hr-btn[disabled]{opacity:.5;cursor:not-allowed;}
.fz-hr-btn.ghost{background:${G.greenSoft};color:${G.greenDark};}
.fz-hr-cartbar{position:fixed;bottom:16px;inset-inline:16px;z-index:60;max-width:640px;margin:0 auto;background:${G.greenDark};color:#fff;border-radius:20px;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 18px 40px rgba(22,101,52,.35);border:0;font-family:inherit;cursor:pointer;width:calc(100% - 32px);}
.fz-hr-box{background:#fff;border:1px solid ${G.border};border-radius:24px;padding:18px;margin:14px 0;}
.fz-hr-box h3{margin:0 0 12px;font-size:17px;font-weight:900;color:${G.ink};}
.fz-hr-seg{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
.fz-hr-seg button{border:2px solid ${G.border};background:#fff;border-radius:18px;padding:14px;font-family:inherit;text-align:start;cursor:pointer;}
.fz-hr-seg button[aria-pressed="true"]{border-color:${G.green};background:${G.greenSoft};}
.fz-hr-seg button[disabled]{opacity:.45;cursor:not-allowed;}
.fz-hr-chips{display:flex;flex-wrap:wrap;gap:8px;}
.fz-hr-chip{border:1.5px solid ${G.border};background:#fff;border-radius:999px;padding:8px 14px;font-family:inherit;font-weight:800;font-size:13px;cursor:pointer;color:${G.ink};}
.fz-hr-chip[aria-pressed="true"]{background:${G.green};border-color:${G.green};color:#fff;}
.fz-hr-field{display:grid;gap:6px;font-size:13px;font-weight:700;color:${G.gray};margin-bottom:10px;}
.fz-hr-field input,.fz-hr-field select,.fz-hr-field textarea{width:100%;box-sizing:border-box;border:1.5px solid ${G.border};border-radius:14px;min-height:46px;padding:10px 12px;font-family:inherit;font-size:14px;color:${G.ink};background:#FFF8FB;}
.fz-hr-line{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #FBE3EB;}
.fz-hr-qty{display:flex;align-items:center;gap:8px;}
.fz-hr-qty button{width:32px;height:32px;border-radius:10px;border:1px solid ${G.border};background:#fff;font-weight:900;cursor:pointer;}
.fz-hr-msg{border-radius:14px;padding:12px 14px;font-size:14px;font-weight:700;margin:10px 0;}
@media(max-width:640px){.fz-hr-seg{grid-template-columns:1fr;}}
`;

// ── Home band ───────────────────────────────────────────────────────────────────
export function HealthyRestaurantsBand({ navigate }: { navigate: Navigate }) {
  const t = useT();
  const { lang } = useLang();
  const { restaurants } = useRestaurants();
  if (!restaurants || restaurants.length === 0) return null;
  const meals = restaurants.flatMap((r) => r.meals.filter((m) => m.images.length > 0).slice(0, 3).map((m) => ({ r, m }))).slice(0, 6);
  const anyOpen = restaurants.some((r) => r.state.openNow);
  return (
    <section className="section" id="healthy-restaurants">
      <style>{CSS}</style>
      <div className="container">
        <div style={{ borderRadius: 40, background: "linear-gradient(135deg,#052E16 0%,#14532D 55%,#166534 100%)", color: "#fff", padding: "34px clamp(18px,4vw,40px)", position: "relative", overflow: "hidden" }}>
          <div aria-hidden="true" style={{ position: "absolute", width: 280, height: 280, borderRadius: "50%", background: "#22C55E", opacity: 0.25, filter: "blur(70px)", insetInlineEnd: -60, top: -80 }} />
          <div style={{ position: "relative", display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ flex: "1 1 320px", minWidth: 0 }}>
              <span style={{ display: "inline-block", background: "rgba(255,255,255,.14)", borderRadius: 999, padding: "6px 14px", fontSize: 12, fontWeight: 800 }}>🥗 {t("جديد في FIT ZONE", "New at FIT ZONE")}</span>
              <h2 style={{ fontFamily: "var(--fz-display)", fontSize: "clamp(26px,3.6vw,40px)", fontWeight: 900, margin: "12px 0 8px", lineHeight: 1.2 }}>
                {t("مطاعم هيلثي", "Healthy restaurants")} <span style={{ color: "#86EFAC" }}>{t("لحد باب البيت", "to your door")}</span>
              </h2>
              <p style={{ margin: 0, color: "#DCFCE7", fontSize: 15, lineHeight: 1.7 }}>
                {t("وجبات صحية بالسعرات والبروتين. اطلبي دلوقتي توصلك خلال 45 دقيقة، أو اختاري ميعاد يناسبك.", "Healthy meals with calories and protein. Order now and get it within 45 minutes, or pick a time that suits you.")}
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "14px 0 18px", fontSize: 13, fontWeight: 700 }}>
                <span style={{ background: "rgba(255,255,255,.12)", borderRadius: 999, padding: "6px 12px" }}>⚡ {t("طلب فوري", "Instant order")}</span>
                <span style={{ background: "rgba(255,255,255,.12)", borderRadius: 999, padding: "6px 12px" }}>📅 {t("طلب بميعاد", "Pre-order")}</span>
                <span style={{ background: "rgba(255,255,255,.12)", borderRadius: 999, padding: "6px 12px" }}>{anyOpen ? `🟢 ${t("في مطاعم فاتحة دلوقتي", "Restaurants open now")}` : `🌙 ${t("اطلبي مسبق للبكرة", "Pre-order for tomorrow")}`}</span>
              </div>
              <button type="button" className="btn-primary" onClick={() => navigate("restaurants")} style={{ background: "#fff", color: "#14532D" }}>
                {t("شوفي المطاعم", "See the restaurants")} {lang === "ar" ? "←" : "→"}
              </button>
            </div>
            <div style={{ flex: "1 1 320px", display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
              {(meals.length > 0 ? meals : restaurants.slice(0, 3).map((r) => ({ r, m: null as Meal | null }))).map(({ r, m }, i) => (
                <button
                  key={`${r.id}-${m?.id ?? i}`}
                  type="button"
                  onClick={() => openRestaurant(navigate, r)}
                  style={{ border: 0, padding: 0, borderRadius: 20, overflow: "hidden", aspectRatio: "1/1", background: "rgba(255,255,255,.1)", cursor: "pointer", position: "relative" }}
                  aria-label={m ? `${m.name} — ${r.name}` : r.name}
                >
                  {m?.images[0] || r.cover || r.logo ? (
                    <img src={optimizedImageUrl((m?.images[0] || r.cover || r.logo)!, 384)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} loading="lazy" />
                  ) : (
                    <span style={{ fontSize: 34 }}>🥗</span>
                  )}
                  <span style={{ position: "absolute", insetInline: 6, bottom: 6, background: "rgba(5,46,22,.75)", color: "#fff", borderRadius: 10, fontSize: 11, fontWeight: 800, padding: "3px 6px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {m ? m.name : r.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ── Restaurants list ────────────────────────────────────────────────────────────
export function RestaurantsPage({ navigate }: { navigate: Navigate }) {
  const t = useT();
  const { restaurants, enabled } = useRestaurants();
  useEffect(() => {
    if (enabled === false) navigate("home");
  }, [enabled, navigate]);
  return (
    <div>
      <style>{CSS}</style>
      <PreviewBar />
      <div className="fz-hr-wrap">
        <div className="fz-hr-head">
          <h1>🥗 {t("مطاعم هيلثي", "Healthy restaurants")}</h1>
          <p>{t("وجبات صحية من مطاعم مختارة — اطلبي فوري أو بميعاد.", "Healthy meals from selected restaurants — order now or for later.")}</p>
        </div>
        {restaurants === null ? (
          <p style={{ color: G.gray, padding: "30px 0" }}>{t("جارٍ التحميل…", "Loading…")}</p>
        ) : restaurants.length === 0 ? (
          <p style={{ color: G.gray, padding: "30px 0" }}>{t("قريباً — المطاعم بتنضم دلوقتي 💚", "Coming soon 💚")}</p>
        ) : (
          <div className="fz-hr-grid">
            {restaurants.map((r) => (
              <button key={r.id} type="button" className="fz-hr-card" onClick={() => openRestaurant(navigate, r)}>
                <span className="fz-hr-cover">
                  {r.cover ? <img src={optimizedImageUrl(r.cover, 640)} alt="" loading="lazy" /> : null}
                  <span className="fz-hr-logo">{r.logo ? <img src={optimizedImageUrl(r.logo, 128)} alt="" /> : "🥗"}</span>
                </span>
                <span className="fz-hr-body">
                  <b>{r.name}</b>
                  {r.draft ? <small style={{ color: "#4338CA", fontWeight: 900 }}>👁️ مش منشور — ظاهر في المعاينة بس</small> : null}
                  {r.description ? <small>{r.description.slice(0, 140)}</small> : null}
                  <span><StatusChip r={r} /></span>
                  <small>{t(`${r.meals.length} وجبة في المنيو`, `${r.meals.length} meals on the menu`)}</small>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── A restaurant's menu ─────────────────────────────────────────────────────────
export function RestaurantMenuPage({ navigate }: { navigate: Navigate }) {
  const t = useT();
  const { lang } = useLang();
  const { restaurants, enabled, reload } = useRestaurants();
  const cart = useMealCart();
  useEffect(() => {
    if (enabled === false) navigate("home");
  }, [enabled, navigate]);
  const [added, setAdded] = useState<string | null>(null);
  const key = selectedRestaurantKey();
  useEffect(() => {
    void reload();
  }, [reload]);
  const r = restaurants?.find((x) => x.slug === key || x.id === key) ?? null;

  const sections = useMemo(() => {
    const map = new Map<string, Meal[]>();
    for (const m of r?.meals ?? []) {
      const k = m.category || t("وجبات", "Meals");
      map.set(k, [...(map.get(k) ?? []), m]);
    }
    return [...map.entries()];
  }, [r, t]);

  if (restaurants === null) return <div className="fz-hr-wrap"><style>{CSS}</style><p style={{ padding: 40, color: G.gray }}>{t("جارٍ التحميل…", "Loading…")}</p></div>;
  if (!r) {
    return (
      <div className="fz-hr-wrap">
        <style>{CSS}</style>
        <p style={{ padding: "40px 0", color: G.gray }}>{t("المطعم ده مش متاح دلوقتي.", "This restaurant isn't available right now.")}</p>
        <button type="button" className="fz-hr-btn" onClick={() => navigate("restaurants")}>{t("كل المطاعم", "All restaurants")}</button>
      </div>
    );
  }
  const canOrder = r.state.instantNow || r.state.scheduled;
  const cartHere = cart && cart.restaurantId === r.id ? cart : null;
  const cartCount = cart?.items.reduce((s, x) => s + x.qty, 0) ?? 0;
  const cartTotal = cart?.items.reduce((s, x) => s + x.qty * x.price, 0) ?? 0;

  return (
    <div style={{ paddingBottom: 90 }}>
      <style>{CSS}</style>
      <PreviewBar />
      <div className="fz-hr-menu-head">
        {r.cover ? <img className="cover" src={optimizedImageUrl(r.cover, 1280)} alt="" /> : <div style={{ height: 190 }} />}
      </div>
      <div className="fz-hr-wrap">
        <div style={{ display: "flex", gap: 14, alignItems: "flex-end", marginTop: -40, position: "relative", flexWrap: "wrap" }}>
          <span className="fz-hr-logo" style={{ position: "static", width: 84, height: 84 }}>{r.logo ? <img src={optimizedImageUrl(r.logo, 192)} alt="" /> : "🥗"}</span>
          <div style={{ flex: 1, minWidth: 220, paddingTop: 44 }}>
            <h1 style={{ fontFamily: "var(--fz-display)", fontSize: "clamp(24px,3.4vw,36px)", fontWeight: 900, color: G.ink, margin: 0 }}>{r.name}</h1>
            <div style={{ marginTop: 6 }}><StatusChip r={r} /></div>
          </div>
          <button type="button" className="fz-hr-btn ghost" onClick={() => navigate("restaurants")}>{t("كل المطاعم", "All restaurants")}</button>
        </div>
        {r.description ? <p style={{ color: G.gray, lineHeight: 1.8, margin: "14px 0 0" }}>{r.description}</p> : null}
        <details style={{ marginTop: 10, color: G.gray, fontSize: 13 }}>
          <summary style={{ cursor: "pointer", fontWeight: 800 }}>🕒 {t("مواعيد المطعم", "Opening hours")}</summary>
          <div style={{ display: "grid", gap: 4, marginTop: 8 }}>
            {hoursSummary(r.hours).map((x) => (
              <span key={x.day}><b>{x.day}</b>: {x.text}</span>
            ))}
          </div>
        </details>
        {!r.state.openNow && r.state.scheduled ? (
          <div className="fz-hr-msg" style={{ background: "#FFF7ED", color: "#9A3412" }}>
            {t("المطعم مقفول دلوقتي، والوجبات غير متوفرة للطلب الفوري. تقدري تطلبي طلب مسبق بميعاد من مواعيده.", "The restaurant is closed now, so meals aren't available for instant orders. You can pre-order for a time within its hours.")}
          </div>
        ) : null}

        <PlansSection r={r} navigate={navigate} />
        {sections.length === 0 ? <p style={{ color: G.gray, padding: "30px 0" }}>{t("المنيو هيتضاف قريب.", "The menu is coming soon.")}</p> : null}
        {sections.map(([title, meals]) => (
          <div key={title}>
            <div className="fz-hr-sec">{title}</div>
            <div className="fz-hr-meals">
              {meals.map((m) => {
                const blocked = !canOrder || !m.available;
                return (
                  <div key={m.id} className="fz-hr-meal">
                    <div className="fz-hr-meal-img">
                      {m.images[0] ? <img src={optimizedImageUrl(m.images[0], 640)} alt={m.name} loading="lazy" /> : <div style={{ display: "grid", placeItems: "center", height: "100%", fontSize: 44 }}>🥗</div>}
                      {!r.state.openNow ? <div className="fz-hr-off">{t("غير متوفرة دلوقتي", "Not available now")}{r.state.scheduled ? <><br />{t("متاحة بطلب مسبق", "Available as a pre-order")}</> : null}</div> : null}
                    </div>
                    <b style={{ color: G.ink, fontSize: 16 }}>{m.name}</b>
                    {m.description ? <small style={{ color: G.gray, lineHeight: 1.6 }}>{m.description.slice(0, 160)}</small> : null}
                    <div className="fz-hr-nut">
                      {m.calories != null ? <span>🔥 {m.calories} {t("سعرة", "kcal")}</span> : null}
                      {m.protein != null ? <span>💪 {m.protein}{t("جم بروتين", "g protein")}</span> : null}
                      {m.carbs != null ? <span>🌾 {m.carbs}{t("جم كارب", "g carbs")}</span> : null}
                      {m.fat != null ? <span>🥑 {m.fat}{t("جم دهون", "g fat")}</span> : null}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: "auto" }}>
                      <span>
                        <b style={{ color: G.greenDark, fontSize: 18 }}>{money(m.price, lang)}</b>
                        {m.oldPrice && m.oldPrice > m.price ? <s style={{ color: G.gray, fontSize: 12, marginInlineStart: 6 }}>{money(m.oldPrice, lang)}</s> : null}
                      </span>
                      <button
                        type="button"
                        className="fz-hr-btn"
                        disabled={blocked}
                        onClick={() => {
                          if (addMeal(r, m, t)) {
                            setAdded(m.id);
                            window.setTimeout(() => setAdded((x) => (x === m.id ? null : x)), 1200);
                          }
                        }}
                      >
                        {!m.available ? t("خلصت النهارده", "Sold out today") : added === m.id ? t("✓ اتضافت", "✓ Added") : t("+ أضيفي", "+ Add")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {cart && cartCount > 0 ? (
        <button type="button" className="fz-hr-cartbar" onClick={() => navigate("restaurantCheckout")}>
          <span>🛍️ {cartHere ? t(`${cartCount} وجبة`, `${cartCount} meals`) : t(`سلتك من ${cart.restaurantName}`, `Your cart from ${cart.restaurantName}`)}</span>
          <b>{t("كمّلي الطلب", "Checkout")} · {money(cartTotal, lang)}</b>
        </button>
      ) : null}
    </div>
  );
}

// ── Meals in the store's moving rail ────────────────────────────────────────────
export function useRailMeals() {
  const { restaurants } = useRestaurants();
  return useMemo(
    () =>
      (restaurants ?? [])
        .flatMap((r) => r.meals.filter((m) => m.images.length > 0 && m.available).map((m) => ({ r, m })))
        .sort((a, b) => b.m.createdAt.localeCompare(a.m.createdAt))
        .slice(0, 12),
    [restaurants],
  );
}

// ── Checkout ────────────────────────────────────────────────────────────────────
export type DeliveryOption = { id: string; name: string; type: string; fee: number; area?: string | null; minOrderTotal?: number | null; showCashOnDelivery: boolean };
export type Summary = { authenticated?: boolean; isAppUser?: boolean; user?: { name?: string | null; phone?: string | null } | null } | null;

export function RestaurantCheckoutPage({ navigate, summary }: { navigate: Navigate; summary: Summary }) {
  const t = useT();
  const { lang } = useLang();
  const cart = useMealCart();
  const { restaurants, enabled, reload } = useRestaurants();
  useEffect(() => {
    if (enabled === false) navigate("home");
  }, [enabled, navigate]);
  const [orderType, setOrderType] = useState<"instant" | "scheduled" | null>(null);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [options, setOptions] = useState<DeliveryOption[]>([]);
  const [codEnabled, setCodEnabled] = useState(false);
  const [optionId, setOptionId] = useState<string | null>(null);
  const [area, setArea] = useState("");
  const [form, setForm] = useState({ name: summary?.user?.name ?? "", phone: summary?.user?.phone ?? "", details: "", notes: "" });
  const [payMethod, setPayMethod] = useState<"paymob" | "cod">("paymob");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    fetch(`/api/public?lang=${lang}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((d: { deliveryOptions?: DeliveryOption[]; paymentSettings?: { cashOnDeliveryEnabled?: boolean } } | null) => {
        setOptions((d?.deliveryOptions ?? []).filter((o) => o.type !== "pickup"));
        setCodEnabled(d?.paymentSettings?.cashOnDeliveryEnabled !== false);
      })
      .catch(() => null);
    return () => window.clearInterval(timer);
  }, [lang, reload]);

  const r = restaurants?.find((x) => x.id === cart?.restaurantId) ?? null;
  const items = cart?.items ?? [];
  const subtotal = items.reduce((s, x) => s + x.qty * x.price, 0);
  const areas = [...new Set(options.filter((o) => o.area).map((o) => o.area as string))];
  const visibleOptions = options.filter((o) => !o.area || o.area === area);
  const option = visibleOptions.find((o) => o.id === optionId) ?? visibleOptions[0] ?? null;
  const fee = option?.fee ?? 0;
  const total = subtotal + fee;
  const days = useMemo(
    () => (r && r.state.scheduled ? scheduleSlots(r.hours, now, { leadMinutes: r.state.instantMinutes, daysAhead: r.state.scheduleDaysAhead }) : []),
    [r, now],
  );
  const chosenType = orderType ?? (r?.state.instantNow ? "instant" : r?.state.scheduled ? "scheduled" : null);
  const day = days.find((d) => d.dateKey === dayKey) ?? days[0] ?? null;
  const canCod = codEnabled && Boolean(option?.showCashOnDelivery);

  if (done) {
    return (
      <div className="fz-hr-wrap" style={{ textAlign: "center", padding: "60px 18px" }}>
        <style>{CSS}</style>
        <div style={{ fontSize: 60 }}>✅</div>
        <h1 style={{ color: G.ink, fontWeight: 900 }}>{t("طلبك وصل للمطعم", "Your order reached the restaurant")}</h1>
        <p style={{ color: G.gray }}>{done}</p>
        <button type="button" className="fz-hr-btn" onClick={() => { window.location.assign("/account?tab=orders"); }}>{t("تابعي طلبك", "Track your order")}</button>
      </div>
    );
  }

  if (!cart || items.length === 0) {
    return (
      <div className="fz-hr-wrap" style={{ padding: "50px 18px" }}>
        <style>{CSS}</style>
        <p style={{ color: G.gray }}>{t("سلة المطاعم فاضية.", "Your restaurant cart is empty.")}</p>
        <button type="button" className="fz-hr-btn" onClick={() => navigate("restaurants")}>{t("شوفي المطاعم", "See the restaurants")}</button>
      </div>
    );
  }

  const submit = async () => {
    setMsg(null);
    if (!summary?.authenticated || summary.isAppUser === false) {
      window.location.assign(`/login?callbackUrl=${encodeURIComponent("/?page=restaurantCheckout")}`);
      return;
    }
    if (!r) return setMsg({ ok: false, text: t("المطعم مش متاح دلوقتي.", "The restaurant isn't available right now.") });
    if (!chosenType) return setMsg({ ok: false, text: t("المطعم مش بياخد طلبات دلوقتي.", "The restaurant isn't taking orders now.") });
    if (chosenType === "scheduled" && !slot) return setMsg({ ok: false, text: t("اختاري ميعاد التوصيل.", "Choose the delivery time.") });
    if (areas.length > 0 && !area) return setMsg({ ok: false, text: t("اختاري منطقتك.", "Choose your area.") });
    if (!option) return setMsg({ ok: false, text: t("مفيش توصيل متاح لمنطقتك.", "No delivery for your area.") });
    if (option.minOrderTotal && subtotal < option.minOrderTotal) return setMsg({ ok: false, text: t(`أقل طلب للتوصيل ده ${money(option.minOrderTotal, lang)}.`, `Minimum order for this delivery is ${money(option.minOrderTotal, lang)}.`) });
    if (!form.name.trim() || !form.phone.trim() || !form.details.trim()) return setMsg({ ok: false, text: t("اكتبي الاسم والموبايل والعنوان بالتفصيل.", "Enter your name, phone and full address.") });
    setBusy(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((x) => ({ productId: x.productId, quantity: x.qty })),
          address: `${area ? `${area} - ` : ""}${form.details.trim()}${form.notes.trim() ? ` (ملاحظة: ${form.notes.trim()})` : ""} - ${form.phone.trim()}`,
          recipientName: form.name.trim(),
          recipientPhone: form.phone.trim(),
          paymentMethod: payMethod === "cod" && canCod ? "cod" : "paymob",
          deliveryOptionId: option.id,
          isClubPickup: false,
          area: area || undefined,
          restaurant: { restaurantId: r.id, orderType: chosenType, scheduledFor: chosenType === "scheduled" ? slot : null },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string; checkoutUrl?: string };
      if (!res.ok) {
        if (res.status === 401) {
          window.location.assign(`/login?callbackUrl=${encodeURIComponent("/?page=restaurantCheckout")}`);
          return;
        }
        setMsg({
          ok: false,
          text:
            data.error === "COD_PHONE_VERIFICATION_REQUIRED"
              ? t("للدفع عند الاستلام لازم رقم الاستلام يكون رقمك المتأكد في حسابك. استخدمي رقمك أو ادفعي أونلاين.", "Cash on delivery needs your verified account phone. Use it or pay online.")
              : data.error ?? t("تعذر إرسال الطلب.", "Couldn't place the order."),
        });
        void reload();
        return;
      }
      writeCart(null);
      askForPushSoon("order");
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
        return;
      }
      setDone(
        chosenType === "instant"
          ? t(`المطعم بيجهّز طلبك وهيوصلك خلال حوالي ${r.state.instantMinutes} دقيقة.`, `The restaurant is preparing it; it reaches you in about ${r.state.instantMinutes} minutes.`)
          : t(`طلبك المسبق اتسجل وهيوصلك ${slot ? whenLabel(slot, lang) : ""}.`, `Your pre-order is booked for ${slot ? whenLabel(slot, lang) : ""}.`),
      );
    } catch {
      setMsg({ ok: false, text: t("حصل خطأ في الاتصال.", "Connection error.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fz-hr-wrap" style={{ maxWidth: 760, paddingBottom: 60 }}>
      <style>{CSS}</style>
      <PreviewBar />
      <div className="fz-hr-head">
        <h1 style={{ fontSize: 30 }}>{t("طلبك من", "Your order from")} {cart.restaurantName}</h1>
        {r ? <div style={{ marginTop: 8 }}><StatusChip r={r} /></div> : null}
      </div>

      <div className="fz-hr-box">
        <h3>{t("الوجبات", "Meals")}</h3>
        {items.map((x) => (
          <div key={x.productId} className="fz-hr-line">
            {x.image ? <img src={optimizedImageUrl(x.image, 128)} alt="" style={{ width: 52, height: 52, borderRadius: 12, objectFit: "cover" }} /> : <span style={{ fontSize: 30 }}>🥗</span>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ color: G.ink }}>{x.name}</b>
              <div style={{ color: G.gray, fontSize: 13 }}>{money(x.price, lang)}</div>
            </div>
            <div className="fz-hr-qty">
              <button type="button" onClick={() => setQty(x.productId, x.qty - 1)} aria-label="-">−</button>
              <b>{x.qty}</b>
              <button type="button" onClick={() => setQty(x.productId, x.qty + 1)} aria-label="+">+</button>
            </div>
          </div>
        ))}
        <button type="button" className="fz-hr-btn ghost" style={{ marginTop: 10 }} onClick={() => (r ? openRestaurant(navigate, r) : navigate("restaurants"))}>{t("+ ضيفي وجبات تانية", "+ Add more meals")}</button>
      </div>

      <div className="fz-hr-box">
        <h3>{t("إمتى يوصلك؟", "When should it arrive?")}</h3>
        <div className="fz-hr-seg">
          <button type="button" aria-pressed={chosenType === "instant"} disabled={!r?.state.instantNow} onClick={() => setOrderType("instant")}>
            <b>⚡ {t("دلوقتي", "Now")}</b>
            <div style={{ color: G.gray, fontSize: 13, marginTop: 4 }}>
              {r?.state.instantNow ? t(`يوصلك خلال ${r.state.instantMinutes} دقيقة`, `Arrives within ${r.state.instantMinutes} minutes`) : t("المطعم مقفول دلوقتي", "The restaurant is closed now")}
            </div>
          </button>
          <button type="button" aria-pressed={chosenType === "scheduled"} disabled={!r?.state.scheduled || days.length === 0} onClick={() => setOrderType("scheduled")}>
            <b>📅 {t("بميعاد", "Pre-order")}</b>
            <div style={{ color: G.gray, fontSize: 13, marginTop: 4 }}>{t("اختاري اليوم والساعة", "Pick the day and time")}</div>
          </button>
        </div>
        {chosenType === "scheduled" && day ? (
          <div style={{ marginTop: 14, display: "grid", gap: 12 }}>
            <div className="fz-hr-chips">
              {days.map((d, i) => (
                <button key={d.dateKey} type="button" className="fz-hr-chip" aria-pressed={d.dateKey === day.dateKey} onClick={() => { setDayKey(d.dateKey); setSlot(null); }}>
                  {i === 0 && d.dateKey === new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }) ? t("النهارده", "Today") : WEEKDAYS_AR[d.weekday]} · {d.dateKey.slice(8)}/{d.dateKey.slice(5, 7)}
                </button>
              ))}
            </div>
            <div className="fz-hr-chips">
              {day.times.map((x) => (
                <button key={x.at} type="button" className="fz-hr-chip" aria-pressed={slot === x.at} onClick={() => setSlot(x.at)}>{x.label}</button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="fz-hr-box">
        <h3>{t("عنوان التوصيل", "Delivery address")}</h3>
        <label className="fz-hr-field">{t("الاسم", "Name")}<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="fz-hr-field">{t("الموبايل", "Phone")}<input dir="ltr" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
        {areas.length > 0 ? (
          <label className="fz-hr-field">{t("المنطقة", "Area")}
            <select value={area} onChange={(e) => { setArea(e.target.value); setOptionId(null); }}>
              <option value="">{t("اختاري", "Choose")}</option>
              {areas.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        ) : null}
        <label className="fz-hr-field">{t("العنوان بالتفصيل", "Full address")}<textarea rows={2} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} /></label>
        <label className="fz-hr-field">{t("ملاحظة للمطعم (اختياري)", "Note for the restaurant (optional)")}<input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        {visibleOptions.length > 1 ? (
          <div className="fz-hr-chips">
            {visibleOptions.map((o) => (
              <button key={o.id} type="button" className="fz-hr-chip" aria-pressed={option?.id === o.id} onClick={() => setOptionId(o.id)}>{o.name} · {money(o.fee, lang)}</button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="fz-hr-box">
        <h3>{t("الدفع", "Payment")}</h3>
        <div className="fz-hr-chips">
          <button type="button" className="fz-hr-chip" aria-pressed={payMethod === "paymob" || !canCod} onClick={() => setPayMethod("paymob")}>💳 {t("دفع أونلاين", "Pay online")}</button>
          {canCod ? <button type="button" className="fz-hr-chip" aria-pressed={payMethod === "cod"} onClick={() => setPayMethod("cod")}>💵 {t("كاش عند الاستلام", "Cash on delivery")}</button> : null}
        </div>
        <div style={{ marginTop: 14, display: "grid", gap: 6, color: G.gray }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>{t("الوجبات", "Meals")}</span><b>{money(subtotal, lang)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>{t("التوصيل", "Delivery")}</span><b>{money(fee, lang)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between", color: G.ink, fontSize: 18 }}><span>{t("الإجمالي", "Total")}</span><b>{money(total, lang)}</b></div>
        </div>
      </div>

      {msg ? <div className="fz-hr-msg" style={{ background: msg.ok ? G.greenSoft : "#FEE2E2", color: msg.ok ? G.greenDark : "#991B1B" }}>{msg.text}</div> : null}
      <button type="button" className="fz-hr-btn" style={{ width: "100%", minHeight: 54, fontSize: 16 }} disabled={busy || !chosenType} onClick={() => void submit()}>
        {busy ? "…" : !summary?.authenticated ? t("سجّلي دخول وكمّلي الطلب", "Sign in to order") : t(`أكّدي الطلب · ${money(total, lang)}`, `Place order · ${money(total, lang)}`)}
      </button>
    </div>
  );
}
