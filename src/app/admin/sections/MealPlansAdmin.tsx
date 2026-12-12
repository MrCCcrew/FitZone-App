"use client";

import { useCallback, useEffect, useState } from "react";
import { PLAN_PERIOD_AR, type PlanPeriod } from "@/lib/restaurants/meal-plans";

/**
 * Admin: restaurants' subscription packages (nothing reaches customers before it is approved here,
 * and every change to a live package too) and the customers' subscriptions.
 */

type PlanFields = { name: string; description: string | null; period: string; totalMeals: number; price: number; discountPercent: number };
type Plan = PlanFields & {
  id: string;
  restaurantName: string;
  status: "pending" | "approved" | "rejected";
  isActive: boolean;
  reviewNote: string | null;
  pendingEdit: PlanFields | null;
  finalPrice: number;
};
type Sub = {
  id: string;
  restaurantName: string;
  planName: string;
  status: string;
  customer: string | null;
  phone: string | null;
  paid: number | null;
  orderId: string;
  createdAt: string;
  deliveries: number;
  made: number;
  cancelled: number;
  next: string | null;
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "حصل خطأ");
  return data as T;
}

const money = (n: number) => `${n.toLocaleString("ar-EG")} ج.م`;
const STATUS_AR: Record<string, string> = { active: "شغال", completed: "خلص", cancelled: "متوقف" };
const fields = (p: PlanFields) => `${PLAN_PERIOD_AR[p.period as PlanPeriod] ?? p.period} · ${p.totalMeals} وجبة · ${money(p.price)}${p.discountPercent > 0 ? ` − ${p.discountPercent}%` : ""}`;

export default function MealPlansAdmin() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<{ plans: Plan[]; subscriptions: Sub[] }>("/api/admin/store-ops/meal-plans");
      setPlans(d.plans);
      setSubs(d.subscriptions);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصل خطأ");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (body: Record<string, unknown>) => {
    setError(null);
    try {
      await api("/api/admin/store-ops/meal-plans", { method: "PATCH", body: JSON.stringify(body) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصل خطأ");
    }
  };
  const reject = (id: string, action: "reject" | "reject_edit") => {
    const note = window.prompt("سبب الرفض (هيظهر للمطعم):");
    if (note) void act({ id, action, note });
  };

  if (!plans) return <div className="text-sm text-gray-400">{error ?? "جارٍ تحميل الباقات…"}</div>;
  const waiting = plans.filter((p) => p.status === "pending" || p.pendingEdit);
  const shown = showAll ? plans : waiting;

  return (
    <section className="space-y-3 rounded-2xl border border-white/10 bg-gray-950 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-white">🥗 باقات الاشتراك {waiting.length > 0 ? <span className="ms-1 rounded-full bg-amber-500 px-2 text-xs text-black">{waiting.length} مستنية</span> : null}</b>
        <button type="button" onClick={() => setShowAll((v) => !v)} className="rounded-lg bg-white/5 px-3 py-1.5 text-xs text-gray-200">{showAll ? "المستنية بس" : `كل الباقات (${plans.length})`}</button>
      </div>
      {error ? <div className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</div> : null}
      {shown.length === 0 ? <div className="text-sm text-gray-500">مفيش باقات مستنية موافقة.</div> : null}
      <div className="grid gap-2 md:grid-cols-2">
        {shown.map((p) => (
          <div key={p.id} className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="text-white">{p.name}</b>
              <span className="text-xs text-gray-400">{p.restaurantName}</span>
            </div>
            <div className="text-gray-300">{fields(p)} {p.discountPercent > 0 ? <>= <b className="text-white">{money(p.finalPrice)}</b></> : null}</div>
            {p.description ? <div className="text-xs text-gray-400">{p.description}</div> : null}
            <div className="text-xs text-gray-400">الحالة: {p.status === "approved" ? (p.isActive ? "ظاهرة" : "مخفية من المطعم") : p.status === "pending" ? "مستنية موافقتك" : `مرفوضة${p.reviewNote ? ` — ${p.reviewNote}` : ""}`}</div>
            {p.status === "pending" ? (
              <div className="flex gap-2">
                <button type="button" onClick={() => void act({ id: p.id, action: "approve" })} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">وافق وانشر</button>
                <button type="button" onClick={() => reject(p.id, "reject")} className="rounded-lg bg-red-500/15 px-3 py-1.5 text-xs font-bold text-red-200">ارفض</button>
              </div>
            ) : null}
            {p.pendingEdit ? (
              <div className="space-y-2 rounded-lg bg-sky-500/10 p-2 text-xs text-sky-100">
                <div>✏️ المطعم عايز يغيّرها لـ: <b>{p.pendingEdit.name}</b> · {fields(p.pendingEdit)}</div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void act({ id: p.id, action: "approve_edit" })} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white">وافق على التعديل</button>
                  <button type="button" onClick={() => reject(p.id, "reject_edit")} className="rounded-lg bg-red-500/15 px-3 py-1.5 font-bold text-red-200">ارفض</button>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <b className="block pt-2 text-white">اشتراكات العملاء</b>
      {subs.length === 0 ? <div className="text-sm text-gray-500">لسه مفيش اشتراكات.</div> : null}
      <div className="divide-y divide-white/5">
        {subs.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div>
              <b className="text-white">{s.customer ?? "عميلة"}</b> <span className="text-xs text-gray-400" dir="ltr">{s.phone ?? ""}</span>
              <div className="text-xs text-gray-300">
                {s.restaurantName} · {s.planName} · اتعمل {s.made} من {s.deliveries} توصيلة{s.cancelled ? ` · ${s.cancelled} متوقفة` : ""}
                {s.paid != null ? ` · مدفوع ${money(s.paid)}` : ""}
                {s.next ? ` · الجاية ${new Date(s.next).toLocaleString("ar-EG", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })}` : ""}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-gray-200">{STATUS_AR[s.status] ?? s.status}</span>
              {s.status === "active" ? (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`توقف اشتراك ${s.customer ?? "العميلة"}؟ التوصيلات الجاية هتتلغي، والفلوس الباقية بترجعها إنت يدوي.`)) void act({ id: s.id, action: "cancel_subscription" });
                  }}
                  className="rounded-lg bg-red-500/15 px-3 py-1 text-xs text-red-200"
                >
                  وقّف
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
