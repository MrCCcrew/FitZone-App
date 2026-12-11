"use client";

import { useCallback, useEffect, useState } from "react";
import HoursEditor, { hoursToForm, type HoursForm } from "@/components/restaurants/HoursEditor";
import { hoursSummary, parseHours, type WeekHours } from "@/lib/restaurants/hours";

/**
 * A restaurant's own page in its portal: name, logo, cover, description, opening hours and order options.
 * Changes go to the admin first (customers keep seeing the current page); pausing orders works at once.
 */

type Change = Partial<{
  publicName: string | null;
  publicNameEn: string | null;
  logo: string | null;
  cover: string | null;
  publicDescription: string | null;
  openHours: string | null;
  instantMinutes: number;
  acceptsInstant: boolean;
  acceptsScheduled: boolean;
  scheduleDaysAhead: number;
}>;

type Restaurant = {
  id: string;
  publicName: string | null;
  publicNameEn: string | null;
  logo: string | null;
  cover: string | null;
  publicDescription: string | null;
  hours: WeekHours;
  instantMinutes: number;
  acceptsInstant: boolean;
  acceptsScheduled: boolean;
  scheduleDaysAhead: number;
  isPaused: boolean;
  publishedAt: string | null;
  pendingProfile: Change | null;
  pendingProfileAt: string | null;
  pendingProfileNote: string | null;
  fulfillmentMode: string;
  commissionRate: number | null;
  state: { openNow: boolean; nextOpenAt: string | null };
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "حصل خطأ");
  return data as T;
}

async function uploadPhoto(file: File): Promise<string> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("folder", "products");
  const res = await fetch("/api/admin/uploads", { method: "POST", body: fd });
  const out = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !out.url) throw new Error(out.error || `تعذر رفع الصورة (${res.status})`);
  return out.url;
}

const input = "w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-gray-500 focus:border-pink-400 focus:outline-none";

export default function RestaurantPagePanel() {
  const [r, setR] = useState<Restaurant | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"logo" | "cover" | null>(null);
  const [form, setForm] = useState({ publicName: "", publicNameEn: "", publicDescription: "", logo: "", cover: "", instantMinutes: "45", scheduleDaysAhead: "7", acceptsInstant: true, acceptsScheduled: true });
  const [hours, setHours] = useState<HoursForm>(hoursToForm(null));

  const load = useCallback(async () => {
    try {
      const { restaurant } = await api<{ restaurant: Restaurant }>("/api/supplier/restaurant");
      setR(restaurant);
      // The form starts from the waiting change if there is one, otherwise from the live page.
      const p = restaurant.pendingProfile ?? {};
      setForm({
        publicName: (p.publicName ?? restaurant.publicName) ?? "",
        publicNameEn: (p.publicNameEn ?? restaurant.publicNameEn) ?? "",
        publicDescription: (p.publicDescription ?? restaurant.publicDescription) ?? "",
        logo: (p.logo ?? restaurant.logo) ?? "",
        cover: (p.cover ?? restaurant.cover) ?? "",
        instantMinutes: String(p.instantMinutes ?? restaurant.instantMinutes),
        scheduleDaysAhead: String(p.scheduleDaysAhead ?? restaurant.scheduleDaysAhead),
        acceptsInstant: p.acceptsInstant ?? restaurant.acceptsInstant,
        acceptsScheduled: p.acceptsScheduled ?? restaurant.acceptsScheduled,
      });
      setHours(hoursToForm(p.openHours ? parseHours(p.openHours) : restaurant.hours));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const pick = async (kind: "logo" | "cover", file: File | undefined) => {
    if (!file) return;
    setUploading(kind);
    setError(null);
    try {
      const url = await uploadPhoto(file);
      setForm((f) => ({ ...f, [kind]: url }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(null);
    }
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const out = await api<{ waiting: boolean }>("/api/supplier/restaurant", {
        method: "PUT",
        body: JSON.stringify({
          ...form,
          instantMinutes: Number(form.instantMinutes),
          scheduleDaysAhead: Number(form.scheduleDaysAhead),
          hours,
        }),
      });
      setNotice(out.waiting ? "✓ التعديل اتبعت للإدارة. العميلات هيفضلوا شايفين الصفحة الحالية لحد الموافقة." : "مفيش تغيير عن الصفحة الحالية.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const togglePause = async () => {
    if (!r) return;
    const next = !r.isPaused;
    if (next && !window.confirm("هتقفل استقبال الطلبات الفورية والمسبقة دلوقتي لحد ما تفتح تاني. متأكد؟")) return;
    try {
      await api("/api/supplier/restaurant", { method: "PATCH", body: JSON.stringify({ paused: next }) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  if (!r) return <div className="text-sm text-gray-400">{error ?? "جارٍ التحميل…"}</div>;
  return (
    <div className="space-y-4">
      {error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}
      {notice ? <div className="rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div> : null}

      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${r.isPaused ? "border-red-400/30 bg-red-500/10" : "border-emerald-400/20 bg-emerald-500/5"}`}>
        <div>
          <b className="text-white">{r.isPaused ? "⏸️ استقبال الطلبات واقف" : r.state.openNow ? "🟢 فاتح وبتستقبل طلبات" : "🌙 مقفول دلوقتي (برا المواعيد)"}</b>
          <div className="text-xs text-gray-400">
            {r.publishedAt ? "صفحتك معروضة للعميلات." : "صفحتك لسه مش منشورة — الإدارة بتنشرها بعد المراجعة."}
            {r.fulfillmentMode === "ship_direct" ? " · التوصيل بمندوبك" : " · التوصيل بمندوب FitZone"}
            {r.commissionRate ? ` · عمولة FitZone ${r.commissionRate}%` : ""}
          </div>
        </div>
        <button type="button" onClick={() => void togglePause()} className={`rounded-xl px-4 py-2 text-sm font-bold ${r.isPaused ? "bg-emerald-600 text-white" : "bg-red-500/20 text-red-100"}`}>
          {r.isPaused ? "▶️ افتح استقبال الطلبات" : "⏸️ اقفل مؤقتاً"}
        </button>
      </div>

      {r.pendingProfileAt ? <div className="rounded-xl bg-sky-500/10 px-4 py-3 text-sm text-sky-100">✏️ في تعديل منك مستني موافقة الإدارة — الفورم فيه التعديل ده.</div> : null}
      {r.pendingProfileNote ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">الإدارة رفضت آخر تعديل: {r.pendingProfileNote}</div> : null}

      <section className="space-y-3 rounded-2xl border border-white/10 bg-gray-950 p-4">
        <b className="text-white">صفحة المطعم</b>
        <div className="grid gap-3 md:grid-cols-2">
          <input className={input} placeholder="اسم المطعم" value={form.publicName} onChange={(e) => setForm({ ...form, publicName: e.target.value })} />
          <input className={input} dir="ltr" placeholder="Restaurant name (English, optional)" value={form.publicNameEn} onChange={(e) => setForm({ ...form, publicNameEn: e.target.value })} />
        </div>
        <textarea className={input} rows={3} placeholder="نبذة عن المطعم (أكل صحي، مكونات طازة…)" value={form.publicDescription} onChange={(e) => setForm({ ...form, publicDescription: e.target.value })} />
        <div className="flex flex-wrap gap-4">
          {(["logo", "cover"] as const).map((kind) => (
            <div key={kind} className="space-y-1">
              <div className="text-xs text-gray-400">{kind === "logo" ? "اللوجو" : "صورة الغلاف"}</div>
              <label className={`grid cursor-pointer place-items-center overflow-hidden rounded-xl border border-dashed border-white/20 bg-white/5 text-xs text-gray-400 ${kind === "logo" ? "h-24 w-24" : "h-24 w-48"}`}>
                {form[kind] ? <img src={form[kind]} alt="" className="h-full w-full object-cover" /> : uploading === kind ? "…" : "+ صورة"}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(kind, e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-white/10 bg-gray-950 p-4">
        <b className="text-white">مواعيد العمل</b>
        <HoursEditor value={hours} onChange={setHours} inputClass={input} />
        <div className="text-[11px] text-gray-500">المعروض دلوقتي: {hoursSummary(r.hours).map((x) => `${x.day}: ${x.text}`).join(" · ")}</div>
      </section>

      <section className="space-y-3 rounded-2xl border border-white/10 bg-gray-950 p-4">
        <b className="text-white">أنواع الطلب</b>
        <label className="flex items-center gap-2 text-sm text-gray-200">
          <input type="checkbox" checked={form.acceptsInstant} onChange={(e) => setForm({ ...form, acceptsInstant: e.target.checked })} /> طلب فوري — يوصل خلال
          <input className={`${input} !w-20`} inputMode="numeric" value={form.instantMinutes} onChange={(e) => setForm({ ...form, instantMinutes: e.target.value })} /> دقيقة
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-200">
          <input type="checkbox" checked={form.acceptsScheduled} onChange={(e) => setForm({ ...form, acceptsScheduled: e.target.checked })} /> طلب مسبق — لحد
          <input className={`${input} !w-20`} inputMode="numeric" value={form.scheduleDaysAhead} onChange={(e) => setForm({ ...form, scheduleDaysAhead: e.target.value })} /> يوم قدام
        </label>
      </section>

      <button type="button" disabled={saving} onClick={() => void submit()} className="rounded-xl bg-pink-600 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">
        {saving ? "جارٍ الإرسال…" : "ابعت التعديل للإدارة"}
      </button>
    </div>
  );
}
