"use client";

import { useCallback, useEffect, useState } from "react";
import HoursEditor, { hoursToForm, type HoursForm } from "@/components/restaurants/HoursEditor";
import { hoursSummary, parseHours, type WeekHours } from "@/lib/restaurants/hours";
import MealPlansAdmin from "./MealPlansAdmin";

/**
 * Healthy restaurants (store-ops → shops group): add a restaurant, set its commission and delivery,
 * edit its page and hours, publish it, and approve the changes the restaurant sends from its portal.
 * Meals are approved in «موافقات المنتجات» like any shop product.
 */

type Change = Record<string, unknown>;
type Restaurant = {
  id: string;
  name: string;
  phone: string | null;
  isActive: boolean;
  slug: string | null;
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
  portalEnabled: boolean;
  pickupAddress: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  portalUsers: Array<{ id: string; name: string | null; email: string | null; isActive: boolean }>;
  state: { openNow: boolean; nextOpenAt: string | null };
  pendingMeals: number;
  liveMeals: number;
  openOrders: number;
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

const input = "w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-gray-500 focus:border-emerald-400 focus:outline-none";

const FIELD_LABEL: Record<string, string> = {
  publicName: "الاسم",
  publicNameEn: "الاسم بالإنجليزي",
  logo: "اللوجو",
  cover: "صورة الغلاف",
  publicDescription: "النبذة",
  openHours: "مواعيد العمل",
  instantMinutes: "وقت الطلب الفوري (دقيقة)",
  acceptsInstant: "بيقبل طلب فوري",
  acceptsScheduled: "بيقبل طلب مسبق",
  scheduleDaysAhead: "أيام الطلب المسبق",
};

function showValue(key: string, value: unknown) {
  if (value === null || value === undefined || value === "") return <span className="text-gray-500">—</span>;
  if (key === "logo" || key === "cover") return <img src={String(value)} alt="" className="h-14 rounded-lg object-cover" />;
  if (key === "openHours") return <span>{hoursSummary(parseHours(String(value))).map((x) => `${x.day}: ${x.text}`).join(" · ")}</span>;
  if (typeof value === "boolean") return <span>{value ? "أيوه" : "لأ"}</span>;
  return <span>{String(value)}</span>;
}

function Editor({ r, onSaved }: { r: Restaurant; onSaved: () => void }) {
  const [form, setForm] = useState({
    publicName: r.publicName ?? "",
    publicNameEn: r.publicNameEn ?? "",
    publicDescription: r.publicDescription ?? "",
    logo: r.logo ?? "",
    cover: r.cover ?? "",
    phone: r.phone ?? "",
    pickupAddress: r.pickupAddress ?? "",
    pickupLocation: r.pickupLat != null && r.pickupLng != null ? `${r.pickupLat},${r.pickupLng}` : "",
    commissionRate: String(r.commissionRate ?? ""),
    fulfillmentMode: r.fulfillmentMode === "ship_direct" ? "ship_direct" : "courier_pickup",
    instantMinutes: String(r.instantMinutes),
    scheduleDaysAhead: String(r.scheduleDaysAhead),
    acceptsInstant: r.acceptsInstant,
    acceptsScheduled: r.acceptsScheduled,
  });
  const [hours, setHours] = useState<HoursForm>(hoursToForm(r.hours));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/store-ops/restaurants", {
        method: "PATCH",
        body: JSON.stringify({ id: r.id, action: "save", ...form, commissionRate: Number(form.commissionRate), instantMinutes: Number(form.instantMinutes), scheduleDaysAhead: Number(form.scheduleDaysAhead), hours }),
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const pick = async (kind: "logo" | "cover", file?: File) => {
    if (!file) return;
    try {
      const url = await uploadPhoto(file);
      setForm((f) => ({ ...f, [kind]: url }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-emerald-400/20 bg-emerald-500/5 p-4">
      {error ? <div className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</div> : null}
      <div className="grid gap-3 md:grid-cols-3">
        <input className={input} placeholder="الاسم للعميلات" value={form.publicName} onChange={(e) => setForm({ ...form, publicName: e.target.value })} />
        <input className={input} dir="ltr" placeholder="English name" value={form.publicNameEn} onChange={(e) => setForm({ ...form, publicNameEn: e.target.value })} />
        <input className={input} dir="ltr" placeholder="تليفون المطعم" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
      </div>
      <textarea className={input} rows={2} placeholder="نبذة" value={form.publicDescription} onChange={(e) => setForm({ ...form, publicDescription: e.target.value })} />
      <div className="flex flex-wrap gap-4">
        {(["logo", "cover"] as const).map((kind) => (
          <label key={kind} className={`grid cursor-pointer place-items-center overflow-hidden rounded-xl border border-dashed border-white/20 bg-white/5 text-xs text-gray-400 ${kind === "logo" ? "h-20 w-20" : "h-20 w-40"}`}>
            {form[kind] ? <img src={form[kind]} alt="" className="h-full w-full object-cover" /> : kind === "logo" ? "+ لوجو" : "+ غلاف"}
            <input type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(kind, e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="text-xs text-gray-300">عمولة FitZone %
          <input className={input} inputMode="decimal" value={form.commissionRate} onChange={(e) => setForm({ ...form, commissionRate: e.target.value })} />
        </label>
        <label className="text-xs text-gray-300">التوصيل
          <select className={input} value={form.fulfillmentMode} onChange={(e) => setForm({ ...form, fulfillmentMode: e.target.value })}>
            <option value="courier_pickup">مندوب FitZone بيستلم من المطعم</option>
            <option value="ship_direct">المطعم بيوصّل بمندوبه</option>
          </select>
        </label>
        <label className="text-xs text-gray-300">مكان المطعم (لينك Google Maps أو lat,lng)
          <input className={input} dir="ltr" value={form.pickupLocation} onChange={(e) => setForm({ ...form, pickupLocation: e.target.value })} />
        </label>
      </div>
      <input className={input} placeholder="عنوان المطعم للمندوب" value={form.pickupAddress} onChange={(e) => setForm({ ...form, pickupAddress: e.target.value })} />
      <div className="flex flex-wrap gap-4 text-sm text-gray-200">
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.acceptsInstant} onChange={(e) => setForm({ ...form, acceptsInstant: e.target.checked })} /> فوري خلال <input className={`${input} !w-20`} value={form.instantMinutes} onChange={(e) => setForm({ ...form, instantMinutes: e.target.value })} /> دقيقة</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.acceptsScheduled} onChange={(e) => setForm({ ...form, acceptsScheduled: e.target.checked })} /> مسبق لحد <input className={`${input} !w-20`} value={form.scheduleDaysAhead} onChange={(e) => setForm({ ...form, scheduleDaysAhead: e.target.value })} /> يوم</label>
      </div>
      <HoursEditor value={hours} onChange={setHours} inputClass={input} />
      <button type="button" disabled={busy} onClick={() => void save()} className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? "…" : "احفظ"}</button>
    </div>
  );
}

export default function RestaurantsAdmin() {
  const [rows, setRows] = useState<Restaurant[] | null>(null);
  const [featureOn, setFeatureOn] = useState(true);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newForm, setNewForm] = useState({ name: "", commissionRate: "", fulfillmentMode: "courier_pickup", phone: "" });
  const [login, setLogin] = useState<{ id: string; login: string; password: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ restaurants: Restaurant[]; featureEnabled: boolean; previewPath?: string }>("/api/admin/store-ops/restaurants");
      setRows(data.restaurants);
      setFeatureOn(data.featureEnabled === true);
      setPreviewPath(data.previewPath ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (body: Record<string, unknown>) => {
    setError(null);
    try {
      await api("/api/admin/store-ops/restaurants", { method: "PATCH", body: JSON.stringify(body) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const create = async () => {
    setError(null);
    try {
      await api("/api/admin/store-ops/restaurants", { method: "POST", body: JSON.stringify({ ...newForm, commissionRate: Number(newForm.commissionRate) }) });
      setAdding(false);
      setNewForm({ name: "", commissionRate: "", fulfillmentMode: "courier_pickup", phone: "" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const createLogin = async () => {
    if (!login) return;
    setError(null);
    try {
      await api("/api/admin/store-ops/shops", { method: "POST", body: JSON.stringify({ supplierId: login.id, login: login.login, password: login.password }) });
      setLogin(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const toggleFeature = async () => {
    const next = !featureOn;
    if (!next && !window.confirm("هتخفي كل حاجة تخص المطاعم الهيلثي من الموقع (الصفحة، القسم في الرئيسية، الوجبات في المتجر، والطلبات الجديدة). متأكد؟")) return;
    await act({ action: "feature", enabled: next });
  };

  if (!rows) return <div className="text-sm text-gray-400">{error ?? "جارٍ التحميل…"}</div>;
  return (
    <div className="space-y-4">
      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${featureOn ? "border-emerald-400/30 bg-emerald-500/10" : "border-red-400/30 bg-red-500/10"}`}>
        <div>
          <b className="text-white">{featureOn ? "🟢 المطاعم الهيلثي ظاهرة في الموقع" : "🚫 المطاعم الهيلثي مخفية من الموقع"}</b>
          <div className="text-xs text-gray-300">
            {featureOn
              ? "زر واحد يخفي الصفحة والقسم في الرئيسية والوجبات في المتجر ويوقف الطلبات الجديدة. الطلبات اللي اتعملت قبل كده بتكمل عادي."
              : "العميلات مش شايفين أي حاجة عن المطاعم ومحدش يقدر يطلب. المطاعم لسه تقدر تجهّز منيوها من البوابة."}
          </div>
        </div>
        <button type="button" onClick={() => void toggleFeature()} className={`rounded-xl px-5 py-2 text-sm font-black ${featureOn ? "bg-red-500/20 text-red-100" : "bg-emerald-600 text-white"}`}>
          {featureOn ? "إخفاء كل المطاعم من الموقع" : "إظهار المطاعم في الموقع"}
        </button>
      </div>
      {previewPath ? (
        <div className="space-y-2 rounded-2xl border border-indigo-400/30 bg-indigo-500/10 p-4 text-sm text-gray-200">
          <b className="text-indigo-100">👁️ رابط المعاينة (للتجربة من غير ما العميلات يشوفوا)</b>
          <p className="text-xs text-gray-300">
            أي حد يفتح الرابط ده (إنت أو المدير من أي مكان) يشوف المطاعم — حتى المخفية والمش منشورة — ويقدر يطلب طلب حقيقي بحساب عميلة.
            العميلات العاديين مش هيشوفوا حاجة. لو الرابط وصل لحد مش المفروض، اضغط «رابط جديد» والقديم يبطل.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input readOnly dir="ltr" className={`${input} !w-auto flex-1 text-xs`} value={`${typeof window !== "undefined" ? window.location.origin : ""}${previewPath}`} onFocus={(e) => e.currentTarget.select()} />
            <button
              type="button"
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white"
              onClick={() => {
                void navigator.clipboard?.writeText(`${window.location.origin}${previewPath}`).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? "✓ اتنسخ" : "انسخ الرابط"}
            </button>
            <a href={previewPath} target="_blank" rel="noreferrer" className="rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white">افتح المعاينة</a>
            <button
              type="button"
              className="rounded-xl bg-red-500/15 px-4 py-2 text-xs font-bold text-red-200"
              onClick={() => {
                if (window.confirm("هيتعمل رابط جديد والرابط القديم هيبطل عند أي حد معاه. متأكد؟")) void act({ action: "renew_preview" });
              }}
            >
              رابط جديد
            </button>
          </div>
        </div>
      ) : null}
      <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/5 p-4 text-sm text-gray-300">
        🥗 كل مطعم ليه بوابة زي المحلات: بيستقبل الطلبات ويضيف وجباته (بتتوافق من «موافقات المنتجات») ويطلب تعديل صفحته ومواعيده (بتتوافق من هنا).
        المطعم بيظهر للعميلات بعد ما تضغط «انشر».
      </div>
      {error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}

      {adding ? (
        <div className="grid gap-3 rounded-2xl border border-white/10 bg-gray-950 p-4 md:grid-cols-5">
          <input className={input} placeholder="اسم المطعم" value={newForm.name} onChange={(e) => setNewForm({ ...newForm, name: e.target.value })} />
          <input className={input} inputMode="decimal" placeholder="عمولة FitZone %" value={newForm.commissionRate} onChange={(e) => setNewForm({ ...newForm, commissionRate: e.target.value })} />
          <select className={input} value={newForm.fulfillmentMode} onChange={(e) => setNewForm({ ...newForm, fulfillmentMode: e.target.value })}>
            <option value="courier_pickup">مندوب FitZone</option>
            <option value="ship_direct">مندوب المطعم</option>
          </select>
          <input className={input} dir="ltr" placeholder="تليفون" value={newForm.phone} onChange={(e) => setNewForm({ ...newForm, phone: e.target.value })} />
          <div className="flex gap-2">
            <button type="button" onClick={() => void create()} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white">إضافة</button>
            <button type="button" onClick={() => setAdding(false)} className="rounded-xl bg-white/5 px-3 py-2 text-sm text-gray-300">إلغاء</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white">+ مطعم جديد</button>
      )}

      {rows.length === 0 ? <div className="rounded-2xl border border-white/10 bg-white/5 p-6 text-sm text-gray-400">لسه مفيش مطاعم.</div> : null}
      {rows.map((r) => (
        <article key={r.id} className="rounded-2xl border border-white/10 bg-gray-950 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              {r.logo ? <img src={r.logo} alt="" className="h-12 w-12 rounded-xl object-cover" /> : <div className="grid h-12 w-12 place-items-center rounded-xl bg-white/5 text-xl">🥗</div>}
              <div>
                <b className="text-white">{r.publicName || r.name}</b>
                <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
                  <span className={`rounded-full px-2 py-0.5 ${r.publishedAt ? "bg-emerald-500/15 text-emerald-200" : "bg-gray-700 text-gray-300"}`}>{r.publishedAt ? "منشور" : "مش منشور"}</span>
                  {r.isPaused ? <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-red-200">واقف مؤقتاً</span> : <span className="rounded-full bg-white/5 px-2 py-0.5 text-gray-300">{r.state.openNow ? "🟢 فاتح دلوقتي" : "🌙 مقفول دلوقتي"}</span>}
                  <span className="rounded-full bg-white/5 px-2 py-0.5 text-gray-300">عمولة {r.commissionRate ?? "؟"}%</span>
                  <span className="rounded-full bg-white/5 px-2 py-0.5 text-gray-300">{r.fulfillmentMode === "ship_direct" ? "مندوب المطعم" : "مندوب FitZone"}</span>
                  <span className="rounded-full bg-white/5 px-2 py-0.5 text-gray-300">{r.liveMeals} وجبة معروضة</span>
                  {r.pendingMeals > 0 ? <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-200">{r.pendingMeals} وجبة مستنية موافقة</span> : null}
                  {r.openOrders > 0 ? <span className="rounded-full bg-pink-500/15 px-2 py-0.5 text-pink-200">{r.openOrders} طلب شغال</span> : null}
                  {r.portalUsers.length === 0 ? <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-red-200">مفيش حساب دخول</span> : null}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} className="rounded-xl bg-white/5 px-3 py-2 text-xs font-bold text-gray-200">{open === r.id ? "اقفل" : "تعديل"}</button>
              {r.portalUsers.length === 0 ? (
                <button type="button" onClick={() => setLogin({ id: r.id, login: "", password: "" })} className="rounded-xl bg-violet-600/20 px-3 py-2 text-xs font-bold text-violet-100">+ حساب دخول</button>
              ) : null}
              <button type="button" onClick={() => void act({ id: r.id, action: r.publishedAt ? "unpublish" : "publish" })} className={`rounded-xl px-3 py-2 text-xs font-bold ${r.publishedAt ? "bg-red-500/15 text-red-200" : "bg-emerald-600 text-white"}`}>{r.publishedAt ? "إخفاء" : "انشر"}</button>
              <button type="button" onClick={() => void act({ id: r.id, action: "save", isPaused: !r.isPaused })} className="rounded-xl bg-white/5 px-3 py-2 text-xs text-gray-300">{r.isPaused ? "افتح الطلبات" : "وقّف الطلبات"}</button>
            </div>
          </div>
          <div className="mt-2 text-[11px] text-gray-500">{hoursSummary(r.hours).map((x) => `${x.day}: ${x.text}`).join(" · ")}</div>
          {r.portalUsers.length > 0 ? <div className="mt-1 text-[11px] text-gray-500">دخول البوابة: {r.portalUsers.map((u) => u.email).join("، ")}</div> : null}

          {login?.id === r.id ? (
            <div className="mt-3 flex flex-wrap gap-2 rounded-xl bg-white/5 p-3">
              <input className={`${input} !w-56`} dir="ltr" placeholder="اسم المستخدم أو الإيميل" value={login.login} onChange={(e) => setLogin({ ...login, login: e.target.value })} />
              <input className={`${input} !w-48`} dir="ltr" type="text" placeholder="كلمة مرور (8+)" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} />
              <button type="button" onClick={() => void createLogin()} className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white">إنشاء</button>
              <button type="button" onClick={() => setLogin(null)} className="rounded-xl bg-white/5 px-3 py-2 text-sm text-gray-300">إلغاء</button>
            </div>
          ) : null}

          {r.pendingProfile && r.pendingProfileAt ? (
            <div className="mt-3 space-y-2 rounded-xl border border-sky-400/30 bg-sky-500/5 p-3 text-sm text-gray-200">
              <b className="text-sky-100">✏️ المطعم طالب تعديل صفحته</b>
              {Object.entries(r.pendingProfile).map(([key, value]) => (
                <div key={key} className="grid gap-1 md:grid-cols-[160px_1fr_1fr]">
                  <span className="text-xs text-gray-400">{FIELD_LABEL[key] ?? key}</span>
                  <div className="text-xs text-gray-400">قبل: {showValue(key, key === "openHours" ? JSON.stringify(Object.fromEntries(Object.entries(r.hours).map(([d, w]) => [d, w.map(([o, c]) => [`${String(Math.floor(o / 60)).padStart(2, "0")}:${String(o % 60).padStart(2, "0")}`, c >= 1440 ? "00:00" : `${String(Math.floor(c / 60)).padStart(2, "0")}:${String(c % 60).padStart(2, "0")}`])]))) : (r as unknown as Record<string, unknown>)[key])}</div>
                  <div className="text-xs text-emerald-200">بعد: {showValue(key, value)}</div>
                </div>
              ))}
              <div className="flex gap-2">
                <button type="button" onClick={() => void act({ id: r.id, action: "approve_profile" })} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white">وافق وانشر التعديل</button>
                <button
                  type="button"
                  onClick={() => {
                    const note = window.prompt("سبب الرفض (المطعم هيشوفه)");
                    if (note) void act({ id: r.id, action: "reject_profile", note });
                  }}
                  className="rounded-xl bg-red-500/15 px-4 py-2 text-xs font-bold text-red-200"
                >
                  ارفض
                </button>
              </div>
            </div>
          ) : null}

          {open === r.id ? <Editor r={r} onSaved={() => { setOpen(null); void load(); }} /> : null}
        </article>
      ))}

      <MealPlansAdmin />
    </div>
  );
}
