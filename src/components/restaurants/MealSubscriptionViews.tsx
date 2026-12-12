"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLang } from "@/lib/language";
import { optimizedImageUrl } from "@/lib/optimized-image";
import { WEEKDAYS_AR } from "@/lib/restaurants/hours";
import {
  buildDeliveryDates,
  deliveryInterval,
  EDIT_CUTOFF_HOURS,
  PLAN_PERIOD_AR,
  PLAN_PERIODS,
  startDateOptions,
  subscriptionTimeOptions,
} from "@/lib/restaurants/meal-plans";
import { CSS, G, money, PreviewBar, useRestaurants, useT, selectedRestaurantKey, openRestaurant, type DeliveryOption, type Navigate, type PublicPlan, type PublicRestaurant, type Summary } from "@/components/restaurants/RestaurantViews";

/**
 * Meal subscriptions for customers: the packages on a restaurant's page, the subscribe page
 * (meals per delivery, first day, delivery time, favourite meals, address, pay online),
 * and «اشتراكات الوجبات» in the account (change the meals of a coming delivery or postpone it).
 */

const PLAN_KEY = "fitzone:restaurant-plan";

function dayLabel(dateKey: string, lang: string) {
  const d = new Date(`${dateKey}T12:00:00Z`);
  const wd = WEEKDAYS_AR[d.getUTCDay()];
  return lang === "en" ? d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : `${wd} ${dateKey.slice(8)}/${dateKey.slice(5, 7)}`;
}

function atLabel(iso: string | Date, lang: string) {
  return new Date(iso).toLocaleString(lang === "en" ? "en-US" : "ar-EG", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

// ── Packages on the restaurant page ─────────────────────────────────────────────
export function PlansSection({ r, navigate }: { r: PublicRestaurant; navigate: Navigate }) {
  const t = useT();
  const { lang } = useLang();
  const plans = r.plans ?? [];
  if (plans.length === 0) return null;
  return (
    <div>
      <div className="fz-hr-sec">📦 {t("باقات الاشتراك", "Subscription packages")}</div>
      <p style={{ color: G.gray, fontSize: 13, margin: "-6px 0 12px" }}>
        {t("ادفعي مرة واحدة واختاري وجباتك، والمطعم يوصّلك في الميعاد اللي يناسبك طول المدة.", "Pay once, pick your meals, and get them delivered on your schedule.")}
      </p>
      <div className="fz-hr-meals">
        {plans.map((p) => (
          <div key={p.id} className="fz-hr-meal" style={{ padding: 16, gap: 10, background: "linear-gradient(160deg,#F0FDF4,#fff 60%)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
              <b style={{ color: G.ink, fontSize: 17 }}>{p.name}</b>
              <span style={{ background: G.greenSoft, color: G.greenDark, borderRadius: 999, padding: "3px 10px", fontSize: 12, fontWeight: 800 }}>{lang === "en" ? p.period : PLAN_PERIOD_AR[p.period]}</span>
            </div>
            {p.description ? <small style={{ color: G.gray, lineHeight: 1.6 }}>{p.description}</small> : null}
            <div className="fz-hr-nut">
              <span>🍱 {p.totalMeals} {t("وجبة", "meals")}</span>
              <span>📅 {PLAN_PERIODS[p.period]} {t("يوم", "days")}</span>
              <span>🚚 {p.splits.map((m) => `${m}`).join(" / ")} {t("وجبة في التوصيلة", "per delivery")}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: "auto" }}>
              <span>
                <b style={{ color: G.greenDark, fontSize: 20 }}>{money(p.finalPrice, lang)}</b>
                {p.discountPercent > 0 ? <s style={{ color: G.gray, fontSize: 12, marginInlineStart: 6 }}>{money(p.price, lang)}</s> : null}
                {p.discountPercent > 0 ? <span style={{ marginInlineStart: 6, color: G.pink, fontWeight: 900, fontSize: 12 }}>-{p.discountPercent}%</span> : null}
              </span>
              <button
                type="button"
                className="fz-hr-btn"
                onClick={() => {
                  try {
                    window.sessionStorage.setItem(PLAN_KEY, p.id);
                  } catch {
                    /* storage blocked */
                  }
                  navigate("restaurantSubscribe");
                }}
              >
                {t("اشتركي", "Subscribe")}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Subscribe page ──────────────────────────────────────────────────────────────
export function RestaurantSubscribePage({ navigate, summary }: { navigate: Navigate; summary: Summary }) {
  const t = useT();
  const { lang } = useLang();
  const { restaurants, enabled, reload } = useRestaurants();
  useEffect(() => {
    if (enabled === false) navigate("home");
  }, [enabled, navigate]);
  const [planId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.sessionStorage.getItem(PLAN_KEY);
    } catch {
      return null;
    }
  });
  const [perDelivery, setPerDelivery] = useState<number | null>(null);
  const [startDate, setStartDate] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [mealIds, setMealIds] = useState<string[]>([]);
  const [options, setOptions] = useState<DeliveryOption[]>([]);
  const [optionId, setOptionId] = useState<string | null>(null);
  const [area, setArea] = useState("");
  const [form, setForm] = useState({ name: summary?.user?.name ?? "", phone: summary?.user?.phone ?? "", details: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [now] = useState(() => new Date());

  useEffect(() => {
    void reload();
    fetch(`/api/public?lang=${lang}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((d: { deliveryOptions?: DeliveryOption[] } | null) => setOptions((d?.deliveryOptions ?? []).filter((o) => o.type !== "pickup")))
      .catch(() => null);
  }, [lang, reload]);

  const found = useMemo(() => {
    for (const r of restaurants ?? []) {
      const p = (r.plans ?? []).find((x) => x.id === planId);
      if (p) return { r, p };
    }
    return null;
  }, [restaurants, planId]);
  const r = found?.r ?? null;
  const plan: PublicPlan | null = found?.p ?? null;
  const m = perDelivery ?? plan?.splits[0] ?? null;
  const deliveries = plan && m ? plan.totalMeals / m : 0;
  const interval = plan && m ? deliveryInterval(plan.totalMeals, m, plan.period) : 1;
  const starts = useMemo(() => startDateOptions(now), [now]);
  const times = useMemo(() => (r ? subscriptionTimeOptions(r.hours) : []), [r]);
  const start = startDate ?? starts[0] ?? null;
  const dates = useMemo(
    () => (r && plan && m && start && minutes != null ? buildDeliveryDates({ hours: r.hours, startDateKey: start, minutes, deliveries, intervalDays: interval }) : null),
    [r, plan, m, start, minutes, deliveries, interval],
  );

  const areas = [...new Set(options.filter((o) => o.area).map((o) => o.area as string))];
  const visibleOptions = options.filter((o) => !o.area || o.area === area);
  const option = visibleOptions.find((o) => o.id === optionId) ?? visibleOptions[0] ?? null;
  const fee = (option?.fee ?? 0) * deliveries;
  const total = (plan?.finalPrice ?? 0) + fee;

  if (restaurants === null) return <div className="fz-hr-wrap"><style>{CSS}</style><p style={{ padding: 40, color: G.gray }}>{t("جارٍ التحميل…", "Loading…")}</p></div>;
  if (!r || !plan) {
    return (
      <div className="fz-hr-wrap" style={{ padding: "50px 18px" }}>
        <style>{CSS}</style>
        <p style={{ color: G.gray }}>{t("الباقة دي مش متاحة دلوقتي.", "This package isn't available right now.")}</p>
        <button type="button" className="fz-hr-btn" onClick={() => navigate("restaurants")}>{t("شوفي المطاعم", "See the restaurants")}</button>
      </div>
    );
  }

  const meals = r.meals;
  const toggleMeal = (id: string) => setMealIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= 12 ? cur : [...cur, id]));

  const submit = async () => {
    setMsg(null);
    if (!summary?.authenticated || summary.isAppUser === false) {
      window.location.assign(`/login?callbackUrl=${encodeURIComponent("/?page=restaurantSubscribe")}`);
      return;
    }
    if (!m) return setMsg(t("اختاري عدد الوجبات في كل توصيلة.", "Choose meals per delivery."));
    if (minutes == null) return setMsg(t("اختاري ميعاد التوصيل.", "Choose the delivery time."));
    if (!dates) return setMsg(t("المطعم مش بيوصّل في الميعاد ده. اختاري ميعاد تاني.", "The restaurant doesn't deliver at that time. Choose another."));
    if (mealIds.length === 0) return setMsg(t("اختاري الوجبات اللي بتحبيها (وجبة واحدة على الأقل).", "Pick at least one meal you like."));
    if (areas.length > 0 && !area) return setMsg(t("اختاري منطقتك.", "Choose your area."));
    if (!option) return setMsg(t("مفيش توصيل متاح لمنطقتك.", "No delivery for your area."));
    if (!form.name.trim() || !form.phone.trim() || !form.details.trim()) return setMsg(t("اكتبي الاسم والموبايل والعنوان بالتفصيل.", "Enter your name, phone and full address."));
    setBusy(true);
    try {
      const res = await fetch("/api/restaurants/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: plan.id,
          mealsPerDelivery: m,
          startDate: start,
          minutes,
          mealIds,
          deliveryOptionId: option.id,
          address: `${area ? `${area} - ` : ""}${form.details.trim()} - ${form.phone.trim()}`,
          recipientName: form.name.trim(),
          recipientPhone: form.phone.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string; checkoutUrl?: string | null };
      if (res.status === 401) {
        window.location.assign(`/login?callbackUrl=${encodeURIComponent("/?page=restaurantSubscribe")}`);
        return;
      }
      if (!res.ok) {
        setMsg(data.message ?? data.error ?? t("تعذر إتمام الاشتراك.", "Couldn't subscribe."));
        return;
      }
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
        return;
      }
      window.location.assign("/account?tab=orders");
    } catch {
      setMsg(t("حصل خطأ في الاتصال.", "Connection error."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fz-hr-wrap" style={{ maxWidth: 780, paddingBottom: 60 }}>
      <style>{CSS}</style>
      <PreviewBar />
      <div className="fz-hr-head">
        <h1 style={{ fontSize: 30 }}>{plan.name}</h1>
        <p>
          {r.name} · {lang === "en" ? plan.period : PLAN_PERIOD_AR[plan.period]} · {plan.totalMeals} {t("وجبة", "meals")} · <b style={{ color: G.greenDark }}>{money(plan.finalPrice, lang)}</b>
          {plan.discountPercent > 0 ? <s style={{ marginInlineStart: 6 }}>{money(plan.price, lang)}</s> : null}
        </p>
      </div>

      <div className="fz-hr-box">
        <h3>1. {t("كام وجبة في كل توصيلة؟", "Meals per delivery")}</h3>
        <div className="fz-hr-chips">
          {plan.splits.map((x) => (
            <button key={x} type="button" className="fz-hr-chip" aria-pressed={m === x} onClick={() => setPerDelivery(x)}>
              {x} {x === 1 ? t("وجبة", "meal") : t("وجبات", "meals")} · {plan.totalMeals / x} {t("توصيلة", "deliveries")}
            </button>
          ))}
        </div>
        {m ? (
          <p style={{ color: G.gray, fontSize: 13, margin: "10px 0 0" }}>
            {interval === 1 ? t("توصيلة كل يوم", "A delivery every day") : t(`توصيلة كل ${interval} أيام`, `A delivery every ${interval} days`)}
          </p>
        ) : null}
      </div>

      <div className="fz-hr-box">
        <h3>2. {t("أول توصيلة وميعادها", "First delivery and time")}</h3>
        <div className="fz-hr-chips">
          {starts.map((d) => (
            <button key={d} type="button" className="fz-hr-chip" aria-pressed={start === d} onClick={() => setStartDate(d)}>{dayLabel(d, lang)}</button>
          ))}
        </div>
        <div className="fz-hr-chips" style={{ marginTop: 12 }}>
          {times.map((x) => (
            <button key={x.minutes} type="button" className="fz-hr-chip" aria-pressed={minutes === x.minutes} onClick={() => setMinutes(x.minutes)}>{x.label}</button>
          ))}
        </div>
        {minutes != null && dates ? (
          <details style={{ marginTop: 12, color: G.gray, fontSize: 13 }} open={deliveries <= 7}>
            <summary style={{ cursor: "pointer", fontWeight: 800 }}>📅 {t(`مواعيد التوصيلات (${dates.length})`, `Delivery dates (${dates.length})`)}</summary>
            <div style={{ display: "grid", gap: 4, marginTop: 8 }}>
              {dates.map((d, i) => <span key={i}>{i + 1}. {atLabel(d, lang)}</span>)}
            </div>
            <p style={{ margin: "8px 0 0" }}>{t("اليوم اللي المطعم مقفول فيه في الميعاد ده بيتنقل لأقرب يوم بعده.", "A day the restaurant is closed at that time moves to the next open day.")}</p>
          </details>
        ) : minutes != null ? (
          <div className="fz-hr-msg" style={{ background: "#FEE2E2", color: "#991B1B" }}>{t("المطعم مش بيوصّل في الميعاد ده. اختاري ميعاد تاني.", "The restaurant doesn't deliver at that time.")}</div>
        ) : null}
      </div>

      <div className="fz-hr-box">
        <h3>3. {t("اختاري الوجبات اللي بتحبيها", "Pick the meals you like")}</h3>
        <p style={{ color: G.gray, fontSize: 13, margin: "-4px 0 12px" }}>
          {t(`هنوزّعهم عليكي بالدور، وتقدري تغيّري وجبات أي توصيلة من حسابك قبلها بـ ${EDIT_CUTOFF_HOURS} ساعات.`, `We rotate them; you can change any delivery from your account up to ${EDIT_CUTOFF_HOURS} hours before.`)}
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(130px,1fr))", gap: 10 }}>
          {meals.map((x) => {
            const on = mealIds.includes(x.id);
            return (
              <button
                key={x.id}
                type="button"
                onClick={() => toggleMeal(x.id)}
                aria-pressed={on}
                style={{ border: `2px solid ${on ? G.green : G.border}`, background: on ? G.greenSoft : "#fff", borderRadius: 18, padding: 8, textAlign: "start", fontFamily: "inherit", cursor: "pointer", display: "grid", gap: 6 }}
              >
                <div style={{ aspectRatio: "4/3", borderRadius: 12, overflow: "hidden", background: G.greenSoft, position: "relative" }}>
                  {x.images[0] ? <img src={optimizedImageUrl(x.images[0], 320)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <div style={{ display: "grid", placeItems: "center", height: "100%", fontSize: 30 }}>🥗</div>}
                  {on ? <span style={{ position: "absolute", top: 6, insetInlineEnd: 6, background: G.green, color: "#fff", borderRadius: 999, width: 26, height: 26, display: "grid", placeItems: "center", fontWeight: 900 }}>✓</span> : null}
                </div>
                <b style={{ color: G.ink, fontSize: 13 }}>{x.name}</b>
                {x.calories != null ? <small style={{ color: G.gray }}>🔥 {x.calories} {t("سعرة", "kcal")}</small> : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="fz-hr-box">
        <h3>4. {t("عنوان التوصيل", "Delivery address")}</h3>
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
        <p style={{ color: G.gray, fontSize: 13, margin: "-4px 0 10px" }}>💳 {t("الاشتراك بيتدفع أونلاين مرة واحدة.", "The subscription is paid online, once.")}</p>
        <div style={{ display: "grid", gap: 6, color: G.gray }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>{t("الباقة", "Package")}</span><b>{money(plan.price, lang)}</b></div>
          {plan.discountPercent > 0 ? <div style={{ display: "flex", justifyContent: "space-between", color: G.pink }}><span>{t(`خصم ${plan.discountPercent}%`, `${plan.discountPercent}% off`)}</span><b>-{money(Math.round((plan.price - plan.finalPrice) * 100) / 100, lang)}</b></div> : null}
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>{t(`التوصيل (${deliveries} × ${money(option?.fee ?? 0, lang)})`, `Delivery (${deliveries} × ${money(option?.fee ?? 0, lang)})`)}</span><b>{money(fee, lang)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between", color: G.ink, fontSize: 18 }}><span>{t("الإجمالي", "Total")}</span><b>{money(total, lang)}</b></div>
        </div>
      </div>

      {msg ? <div className="fz-hr-msg" style={{ background: "#FEE2E2", color: "#991B1B" }}>{msg}</div> : null}
      <button type="button" className="fz-hr-btn" style={{ width: "100%", minHeight: 54, fontSize: 16 }} disabled={busy} onClick={() => void submit()}>
        {busy ? "…" : !summary?.authenticated ? t("سجّلي دخول واشتركي", "Sign in to subscribe") : t(`ادفعي واشتركي · ${money(total, lang)}`, `Pay & subscribe · ${money(total, lang)}`)}
      </button>
      <button type="button" className="fz-hr-btn ghost" style={{ width: "100%", marginTop: 10 }} onClick={() => (selectedRestaurantKey() ? openRestaurant(navigate, r) : navigate("restaurants"))}>{t("رجوع للمنيو", "Back to the menu")}</button>
    </div>
  );
}

// ── Account: my meal subscriptions ──────────────────────────────────────────────
type Run = { id: string; seq: number; deliverAt: string; status: string; orderStatus: string | null; postponed: boolean; editable: boolean; items: Array<{ productId: string; qty: number; name: string }> };
type MySub = {
  id: string;
  planName: string;
  status: string;
  restaurant: { name: string; logo: string | null };
  totalMeals: number;
  mealsPerDelivery: number;
  deliveries: number;
  choices: Array<{ id: string; name: string; image: string | null; calories: number | null; preferred: boolean }>;
  runs: Run[];
};

export function MyMealSubscriptions() {
  const { lang } = useLang();
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [subs, setSubs] = useState<MySub[] | null>(null);
  const [waiting, setWaiting] = useState<Array<{ id: string; planName: string }>>([]);
  const [editing, setEditing] = useState<{ run: Run; sub: MySub; picks: Record<string, number> } | null>(null);
  const [showAll, setShowAll] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/me/meal-subscriptions", { cache: "no-store" });
      if (!res.ok) return setSubs([]);
      const d = (await res.json()) as { subscriptions: MySub[]; waiting: Array<{ id: string; planName: string }> };
      setSubs(d.subscriptions);
      setWaiting(d.waiting ?? []);
    } catch {
      setSubs([]);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const send = async (body: Record<string, unknown>) => {
    setError(null);
    const res = await fetch("/api/me/meal-subscriptions", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(d.error ?? t("حصل خطأ", "Something went wrong"));
      return false;
    }
    await load();
    return true;
  };

  if (!subs || (subs.length === 0 && waiting.length === 0)) return null;

  const statusAr = (st: string) => (st === "active" ? t("شغال", "Active") : st === "completed" ? t("خلصت التوصيلات", "All delivered") : t("متوقف", "Stopped"));
  const runAr = (r: Run) =>
    r.status === "cancelled"
      ? t("اتلغت", "Cancelled")
      : r.status === "created"
        ? r.orderStatus === "delivered"
          ? t("✅ وصلت", "✅ Delivered")
          : t("🍳 بتتجهّز", "🍳 Being prepared")
        : t("📅 جاية", "📅 Coming");
  // Inline colours: the account page re-themes utility classes, these stay readable in both themes.
  const box = { background: "#FFFFFF", border: `1px solid ${G.border}`, borderRadius: 20, padding: 16, color: G.ink } as const;
  const pill = (bg: string, fg: string) => ({ background: bg, color: fg, borderRadius: 999, padding: "3px 10px", fontSize: 12, fontWeight: 800 }) as const;
  const btn = (bg: string, fg: string) => ({ background: bg, color: fg, border: 0, borderRadius: 12, padding: "7px 14px", fontSize: 13, fontWeight: 800, fontFamily: "inherit", cursor: "pointer" }) as const;

  return (
    <div style={{ background: "linear-gradient(160deg,#F0FDF4,#FFF5F9)", border: `1px solid ${G.greenBorder}`, borderRadius: 24, padding: 16, display: "grid", gap: 14, color: G.ink }}>
      <b style={{ fontSize: 18 }}>🥗 {t("اشتراكات الوجبات", "Meal subscriptions")}</b>
      {waiting.map((w) => (
        <div key={w.id} style={{ background: "#FFF7ED", color: "#9A3412", borderRadius: 12, padding: "8px 12px", fontSize: 13, fontWeight: 700 }}>{t(`اشتراك «${w.planName}» مستني تأكيد الدفع.`, `«${w.planName}» is waiting for the payment confirmation.`)}</div>
      ))}
      {error ? <div style={{ background: "#FEE2E2", color: "#991B1B", borderRadius: 12, padding: "8px 12px", fontSize: 13, fontWeight: 700 }}>{error}</div> : null}
      {subs.map((s) => {
        const coming = s.runs.filter((r) => r.status === "scheduled");
        const shown = showAll === s.id ? s.runs : [...s.runs.filter((r) => r.status === "created").slice(-1), ...coming.slice(0, 3)];
        const done = s.runs.filter((r) => r.status === "created").length;
        return (
          <div key={s.id} style={{ ...box, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <div>
                <b style={{ fontSize: 16 }}>{s.planName}</b>
                <div style={{ color: G.gray, fontSize: 12, marginTop: 2 }}>{s.restaurant.name} · {s.mealsPerDelivery} {t("وجبة في التوصيلة", "per delivery")} · {done}/{s.deliveries} {t("توصيلة", "deliveries")}</div>
              </div>
              <span style={pill(s.status === "active" ? G.greenSoft : "#F3F4F6", s.status === "active" ? G.greenDark : "#374151")}>{statusAr(s.status)}</span>
            </div>
            <div style={{ height: 6, borderRadius: 999, background: "#F3E8EE", overflow: "hidden" }}><div style={{ height: "100%", background: G.green, width: `${Math.round((done / Math.max(1, s.deliveries)) * 100)}%` }} /></div>
            <div style={{ display: "grid", gap: 8 }}>
              {shown.map((r) => (
                <div key={r.id} style={{ background: "#FFF8FB", border: `1px solid #FBE3EB`, borderRadius: 14, padding: "10px 12px" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <b style={{ fontSize: 14 }}>{r.seq}. {atLabel(r.deliverAt, lang)}{r.postponed ? <span style={{ color: "#B45309", fontSize: 12, marginInlineStart: 6 }}>{t("(متأجلة)", "(postponed)")}</span> : null}</b>
                    <span style={pill(r.status === "scheduled" ? "#EEF2FF" : r.status === "created" ? G.greenSoft : "#F3F4F6", r.status === "scheduled" ? "#3730A3" : r.status === "created" ? G.greenDark : "#6B7280")}>{runAr(r)}</span>
                  </div>
                  <div style={{ color: G.gray, fontSize: 13, marginTop: 4 }}>{r.items.map((i) => `${i.qty}× ${i.name}`).join("، ")}</div>
                  {r.editable ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                      <button type="button" style={btn(G.green, "#fff")} onClick={() => setEditing({ run: r, sub: s, picks: Object.fromEntries(r.items.map((i) => [i.productId, i.qty])) })}>
                        {t("غيّري الوجبات", "Change meals")}
                      </button>
                      {!r.postponed ? (
                        <button
                          type="button"
                          style={btn(G.greenSoft, G.greenDark)}
                          onClick={() => {
                            if (window.confirm(t("نأجّل التوصيلة دي لبعد آخر توصيلة في اشتراكك؟", "Move this delivery to after your last one?"))) void send({ deliveryId: r.id, action: "postpone" });
                          }}
                        >
                          {t("أجّليها", "Postpone")}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            {s.runs.length > shown.length || showAll === s.id ? (
              <button type="button" style={{ ...btn("transparent", G.greenDark), padding: 0, textDecoration: "underline", justifySelf: "start" }} onClick={() => setShowAll(showAll === s.id ? null : s.id)}>
                {showAll === s.id ? t("اعرضي أقل", "Show less") : t(`كل التوصيلات (${s.runs.length})`, `All deliveries (${s.runs.length})`)}
              </button>
            ) : null}
            <div style={{ color: G.gray, fontSize: 12 }}>{t(`تقدري تغيّري أو تأجّلي أي توصيلة لحد ${EDIT_CUTOFF_HOURS} ساعات قبل ميعادها.`, `Change or postpone any delivery up to ${EDIT_CUTOFF_HOURS} hours before it.`)}</div>
          </div>
        );
      })}

      {editing ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 80, display: "grid", placeItems: "center", background: "rgba(20,5,12,.6)", padding: 16 }} onClick={() => setEditing(null)}>
          <div style={{ ...box, width: "100%", maxWidth: 480, maxHeight: "85vh", overflow: "auto", display: "grid", gap: 12 }} onClick={(e) => e.stopPropagation()}>
            <b style={{ fontSize: 17 }}>{t(`وجبات توصيلة ${editing.run.seq}`, `Meals of delivery ${editing.run.seq}`)}</b>
            {(() => {
              const count = Object.values(editing.picks).reduce((a, b) => a + b, 0);
              const need = editing.sub.mealsPerDelivery;
              return (
                <>
                  <div style={{ fontSize: 14, fontWeight: 800, color: count === need ? G.greenDark : "#B45309" }}>{t(`اخترتي ${count} من ${need}`, `${count} of ${need} chosen`)}</div>
                  <div style={{ display: "grid", gap: 8 }}>
                    {editing.sub.choices.map((c) => {
                      const q = editing.picks[c.id] ?? 0;
                      const set = (v: number) => setEditing({ ...editing, picks: { ...editing.picks, [c.id]: Math.max(0, v) } });
                      return (
                        <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, background: q > 0 ? G.greenSoft : "#FFF8FB", border: `1px solid ${q > 0 ? G.greenBorder : "#FBE3EB"}`, borderRadius: 14, padding: 8 }}>
                          {c.image ? <img src={optimizedImageUrl(c.image, 96)} alt="" style={{ width: 46, height: 46, borderRadius: 10, objectFit: "cover" }} /> : <span style={{ fontSize: 26 }}>🥗</span>}
                          <div style={{ flex: 1, fontSize: 14, fontWeight: 700 }}>{c.name}{c.calories != null ? <div style={{ color: G.gray, fontSize: 12, fontWeight: 500 }}>🔥 {c.calories} {t("سعرة", "kcal")}</div> : null}</div>
                          <button type="button" style={{ ...btn("#fff", G.ink), border: `1px solid ${G.border}`, width: 34, padding: 0, height: 34 }} onClick={() => set(q - 1)}>−</button>
                          <b style={{ width: 18, textAlign: "center" }}>{q}</b>
                          <button type="button" disabled={count >= need} style={{ ...btn("#fff", G.ink), border: `1px solid ${G.border}`, width: 34, padding: 0, height: 34, opacity: count >= need ? 0.4 : 1 }} onClick={() => set(q + 1)}>+</button>
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      disabled={count !== need}
                      style={{ ...btn(G.green, "#fff"), flex: 1, padding: "12px 14px", opacity: count !== need ? 0.45 : 1 }}
                      onClick={async () => {
                        const ok = await send({ deliveryId: editing.run.id, action: "items", items: Object.entries(editing.picks).filter(([, q]) => q > 0).map(([productId, qty]) => ({ productId, qty })) });
                        if (ok) setEditing(null);
                      }}
                    >
                      {t("احفظي", "Save")}
                    </button>
                    <button type="button" style={{ ...btn("#F3F4F6", G.ink), padding: "12px 16px" }} onClick={() => setEditing(null)}>{t("إلغاء", "Cancel")}</button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      ) : null}
    </div>
  );
}
