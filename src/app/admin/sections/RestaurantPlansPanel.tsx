"use client";

import { useCallback, useEffect, useState } from "react";
import { PLAN_PERIOD_AR, PLAN_PERIODS, mealsPerDeliveryOptions, planFinalPrice, type PlanPeriod } from "@/lib/restaurants/meal-plans";

/**
 * A restaurant's subscription packages in its portal: add / edit / hide packages (every new package and every
 * change to a live one waits for the admin), and the subscription deliveries coming in the next days.
 */

type PlanFields = { name: string; description: string | null; period: string; totalMeals: number; price: number; discountPercent: number };
type Plan = PlanFields & {
  id: string;
  status: "pending" | "approved" | "rejected";
  isActive: boolean;
  reviewNote: string | null;
  pendingEdit: PlanFields | null;
  finalPrice: number;
  splits: number[];
};
type Upcoming = { id: string; seq: number; deliverAt: string; status: string; planName: string; deliveries: number; customer: string | null; meals: Array<{ name: string; qty: number }> };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "حصل خطأ");
  return data as T;
}

const input = "w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-gray-500 focus:border-pink-400 focus:outline-none";
const money = (n: number) => `${n.toLocaleString("ar-EG")} ج.م`;
const EMPTY = { id: "", name: "", description: "", period: "weekly" as PlanPeriod, totalMeals: "7", price: "", discountPercent: "0" };

function whenLabel(iso: string) {
  return new Date(iso).toLocaleString("ar-EG", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

export default function RestaurantPlansPanel() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [upcoming, setUpcoming] = useState<Upcoming[]>([]);
  const [active, setActive] = useState(0);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<{ plans: Plan[]; upcoming: Upcoming[]; activeSubscriptions: number }>("/api/supplier/meal-plans");
      setPlans(d.plans);
      setUpcoming(d.upcoming);
      setActive(d.activeSubscriptions);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصل خطأ");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const edit = (p: Plan) => {
    const src = p.pendingEdit ?? p;
    setForm({ id: p.id, name: src.name, description: src.description ?? "", period: (src.period as PlanPeriod) ?? "weekly", totalMeals: String(src.totalMeals), price: String(src.price), discountPercent: String(src.discountPercent) });
    setNotice(null);
    setError(null);
  };

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const body = { id: form.id || undefined, name: form.name, description: form.description, period: form.period, totalMeals: Number(form.totalMeals), price: Number(form.price), discountPercent: Number(form.discountPercent || 0) };
      const editingLive = Boolean(form.id) && plans?.find((p) => p.id === form.id)?.status === "approved";
      await api("/api/supplier/meal-plans", { method: form.id ? "PUT" : "POST", body: JSON.stringify(body) });
      setForm(null);
      setNotice(editingLive ? "التعديل اتبعت للإدارة. العملاء هيفضلوا يشوفوا الباقة الحالية لحد ما يتوافق عليه." : "الباقة اتبعتت للإدارة. هتظهر للعملاء أول ما يتوافق عليها.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصل خطأ");
    } finally {
      setBusy(false);
    }
  };

  const patch = async (body: Record<string, unknown>) => {
    setError(null);
    try {
      await api("/api/supplier/meal-plans", { method: "PATCH", body: JSON.stringify(body) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصل خطأ");
    }
  };

  const remove = async (p: Plan) => {
    if (!window.confirm(`تمسح باقة «${p.name}»؟ المشتركين الحاليين هيكمّلوا توصيلاتهم عادي.`)) return;
    try {
      await api(`/api/supplier/meal-plans?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصل خطأ");
    }
  };

  if (!plans) return <div className="text-sm text-gray-400">{error ?? "جارٍ التحميل…"}</div>;

  const total = Number(form?.totalMeals || 0);
  const splits = form ? mealsPerDeliveryOptions(total, form.period) : [];
  const preview = form ? planFinalPrice(Number(form.price || 0), Number(form.discountPercent || 0)) : 0;

  return (
    <div className="space-y-4">
      {error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}
      {notice ? <div className="rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-gray-950 p-4">
        <div>
          <b className="text-white">باقات الاشتراك</b>
          <div className="text-xs text-gray-400">العميلة بتدفع الباقة كلها أونلاين مقدماً، وكل توصيلة بتوصلك كطلب لوحدها قبل ميعادها بـ 3 ساعات. مشتركين دلوقتي: {active.toLocaleString("ar-EG")}</div>
        </div>
        {!form ? (
          <button type="button" onClick={() => { setForm({ ...EMPTY }); setNotice(null); }} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-bold text-white">+ باقة جديدة</button>
        ) : null}
      </div>

      {form ? (
        <section className="space-y-3 rounded-2xl border border-pink-400/30 bg-gray-950 p-4">
          <b className="text-white">{form.id ? "تعديل الباقة" : "باقة جديدة"}</b>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-gray-300">اسم الباقة
              <input className={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="مثلاً: باقة التنشيف الشهرية" />
            </label>
            <label className="space-y-1 text-xs text-gray-300">المدة
              <select className={input} value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value as PlanPeriod })}>
                {(Object.keys(PLAN_PERIODS) as PlanPeriod[]).map((p) => <option key={p} value={p} className="bg-gray-900">{PLAN_PERIOD_AR[p]} ({PLAN_PERIODS[p]} يوم)</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs text-gray-300">عدد الوجبات في الباقة كلها
              <input className={input} inputMode="numeric" value={form.totalMeals} onChange={(e) => setForm({ ...form, totalMeals: e.target.value.replace(/\D/g, "") })} />
            </label>
            <label className="space-y-1 text-xs text-gray-300">سعر الباقة (ج.م) — من غير التوصيل
              <input className={input} inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value.replace(/[^\d.]/g, "") })} />
            </label>
            <label className="space-y-1 text-xs text-gray-300">خصم على الباقة (%) — اختياري
              <input className={input} inputMode="decimal" value={form.discountPercent} onChange={(e) => setForm({ ...form, discountPercent: e.target.value.replace(/[^\d.]/g, "") })} />
            </label>
            <label className="space-y-1 text-xs text-gray-300 sm:col-span-2">وصف قصير — اختياري
              <textarea className={input} rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="مثلاً: وجبات عالية البروتين وقليلة الكارب" />
            </label>
          </div>
          <div className="rounded-xl bg-white/5 px-3 py-2 text-xs text-gray-300">
            {splits.length > 0
              ? <>العميلة هتقدر تختار {splits.map((m) => `${m} ${m === 1 ? "وجبة" : "وجبات"} في التوصيلة (${total / m} توصيلة)`).join(" أو ")}. السعر للعميلة: <b className="text-white">{money(preview)}</b> + التوصيل.</>
              : "عدد الوجبات ده مينفعش يتقسم على أيام المدة. جرّب عدد تاني (مثلاً 7 أو 14 أسبوعي، 30 أو 60 شهري)."}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void save()} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? "بيتبعت…" : "ابعت للإدارة"}</button>
            <button type="button" onClick={() => setForm(null)} className="rounded-xl bg-white/5 px-4 py-2 text-sm text-gray-200">إلغاء</button>
          </div>
        </section>
      ) : null}

      {plans.length === 0 && !form ? <div className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-gray-400">لسه مفيش باقات. ضيف أول باقة وهتظهر للعملاء بعد موافقة الإدارة.</div> : null}

      <div className="grid gap-3 md:grid-cols-2">
        {plans.map((p) => (
          <div key={p.id} className="space-y-2 rounded-2xl border border-white/10 bg-gray-950 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="text-white">{p.name}</b>
              <span className={`rounded-full px-2 py-0.5 text-xs ${p.status === "approved" ? (p.isActive ? "bg-emerald-500/15 text-emerald-200" : "bg-white/10 text-gray-300") : p.status === "pending" ? "bg-amber-500/15 text-amber-200" : "bg-red-500/15 text-red-200"}`}>
                {p.status === "approved" ? (p.isActive ? "ظاهرة للعملاء" : "مخفية") : p.status === "pending" ? "مستنية موافقة الإدارة" : "مرفوضة"}
              </span>
            </div>
            <div className="text-sm text-gray-300">
              {PLAN_PERIOD_AR[p.period as PlanPeriod]} · {p.totalMeals} وجبة · {p.discountPercent > 0 ? <><s className="text-gray-500">{money(p.price)}</s> <b className="text-white">{money(p.finalPrice)}</b> (خصم {p.discountPercent}%)</> : <b className="text-white">{money(p.price)}</b>}
            </div>
            {p.description ? <div className="text-xs text-gray-400">{p.description}</div> : null}
            {p.pendingEdit ? (
              <div className="rounded-xl bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
                ✏️ تعديل مستني الموافقة: {p.pendingEdit.name} · {p.pendingEdit.totalMeals} وجبة · {money(p.pendingEdit.price)}{p.pendingEdit.discountPercent > 0 ? ` (خصم ${p.pendingEdit.discountPercent}%)` : ""}
                <button type="button" onClick={() => void patch({ id: p.id, cancelEdit: true })} className="ms-2 underline">إلغاء التعديل</button>
              </div>
            ) : null}
            {p.reviewNote ? <div className="rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-200">ملاحظة الإدارة: {p.reviewNote}</div> : null}
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => edit(p)} className="rounded-lg bg-white/5 px-3 py-1.5 text-xs text-gray-100">تعديل</button>
              {p.status === "approved" ? (
                <button type="button" onClick={() => void patch({ id: p.id, isActive: !p.isActive })} className="rounded-lg bg-white/5 px-3 py-1.5 text-xs text-gray-100">{p.isActive ? "إخفاء" : "إظهار"}</button>
              ) : null}
              <button type="button" onClick={() => void remove(p)} className="rounded-lg bg-red-500/10 px-3 py-1.5 text-xs text-red-200">مسح</button>
            </div>
          </div>
        ))}
      </div>

      <section className="space-y-2 rounded-2xl border border-white/10 bg-gray-950 p-4">
        <b className="text-white">توصيلات الاشتراكات الجاية (7 أيام)</b>
        <div className="text-xs text-gray-400">العميلة تقدر تغيّر وجبات التوصيلة أو تأجّلها لحد 3 ساعات قبلها؛ بعد كده بتوصلك في «الطلبات».</div>
        {upcoming.length === 0 ? <div className="text-sm text-gray-500">مفيش توصيلات جاية.</div> : null}
        <div className="divide-y divide-white/5">
          {upcoming.map((d) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div>
                <b className="text-white">{whenLabel(d.deliverAt)}</b>
                <span className="ms-2 text-xs text-gray-400">{d.customer ?? "عميلة"} · {d.planName} ({d.seq}/{d.deliveries})</span>
                <div className="text-xs text-gray-300">{d.meals.map((m) => `${m.qty}× ${m.name}`).join("، ")}</div>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-xs ${d.status === "created" ? "bg-emerald-500/15 text-emerald-200" : "bg-white/10 text-gray-300"}`}>{d.status === "created" ? "وصلت في الطلبات" : "لسه"}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
