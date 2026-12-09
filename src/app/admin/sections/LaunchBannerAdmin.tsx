"use client";

import { useCallback, useEffect, useState } from "react";

type TargetType = "offer" | "membership" | "program" | "product";

type Choice = { id: string; name: string; isActive: boolean; price?: number; kind?: string; expiresAt?: string };
export type LaunchChoices = {
  offers: Choice[];
  memberships: Choice[];
  programs: Choice[];
  products: Choice[];
};

type Config = {
  enabled: boolean;
  title: string;
  titleEn: string | null;
  subtitle: string | null;
  subtitleEn: string | null;
  launchAt: string | null;
  targetType: TargetType | null;
  targetId: string | null;
  showInPopup: boolean;
  heldIds: string[];
  launched: boolean;
  revision: number;
};

const TARGET_LABEL: Record<TargetType, string> = {
  offer: "عرض",
  membership: "اشتراك / باقة / عرض تخصيص",
  program: "برنامج",
  product: "منتج جديد في المتجر",
};

const KIND_LABEL: Record<string, string> = {
  subscription: "اشتراك",
  package: "باقة",
  custom: "عرض تخصيص",
};

const inputClass =
  "w-full min-w-0 rounded-xl border border-pink-300/30 bg-[#391525] px-3 py-2.5 text-white outline-none focus:border-pink-400";
const buttonClass = "rounded-xl bg-pink-600 px-4 py-2.5 font-bold text-white disabled:opacity-50";

const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

const formatWhen = (iso: string | null) => {
  if (!iso) return "";
  return new Date(iso).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short", hour12: true });
};

async function readJson(response: Response) {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
  return body;
}

export default function LaunchBannerAdmin() {
  const [config, setConfig] = useState<Config | null>(null);
  const [choices, setChoices] = useState<LaunchChoices>({ offers: [], memberships: [], programs: [], products: [] });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const data = await readJson(await fetch("/api/admin/launch-banner", { cache: "no-store" }));
      setConfig(data.config);
      setChoices(data.choices);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر تحميل البانر");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!config) {
    return error ? <p className="text-red-200">{error}</p> : <p className="text-pink-100">جارٍ تحميل بانر العد التنازلي...</p>;
  }

  const set = (patch: Partial<Config>) => setConfig((c) => (c ? { ...c, ...patch } : c));
  const list: Choice[] = config.targetType
    ? config.targetType === "offer"
      ? choices.offers
      : config.targetType === "membership"
        ? choices.memberships
        : config.targetType === "program"
          ? choices.programs
          : choices.products
    : [];

  const waiting = config.enabled && !config.launched && config.launchAt !== null && Date.parse(config.launchAt) > Date.now();

  async function save() {
    if (!config) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const data = await readJson(
        await fetch("/api/admin/launch-banner", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedRevision: config.revision,
            enabled: config.enabled,
            title: config.title,
            titleEn: config.titleEn,
            subtitle: config.subtitle,
            subtitleEn: config.subtitleEn,
            launchAt: config.launchAt,
            targetType: config.targetType,
            targetId: config.targetId,
            showInPopup: config.showInPopup,
          }),
        }),
      );
      setConfig(data.config);
      setChoices(data.choices);
      setMessage(
        data.config.enabled
          ? data.config.heldIds.length > 0
            ? "اتحفظ ✅ — الحاجة المربوطة مخفية لحد ما العد يخلص، وبعدها تظهر لوحدها"
            : "اتحفظ ✅ — البانر شغال"
          : "اتحفظ ✅ — البانر مقفول",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "فشل الحفظ");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-pink-400/30 bg-[#2b101f] p-4 sm:p-6">
      <div>
        <h2 className="text-2xl font-black">⏳ بانر العد التنازلي</h2>
        <p className="mt-2 text-sm text-pink-200">
          بيظهر تحت شريط الإعلانات اللي فوق. لو ربطته بحاجة، الحاجة دي مش هتظهر للعملاء في أي مكان لحد ما العد يخلص،
          ولما يخلص البانر يختفي على طول والحاجة تظهر عادي.
        </p>
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-400 p-3 text-red-200">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-green-400 p-3 text-green-200">{message}</div>}

      {config.launched && config.launchAt && (
        <div className="rounded-xl border border-green-400/40 p-3 text-sm text-green-200">
          العد خلص يوم {formatWhen(config.launchAt)} والحاجة المربوطة ظهرت. البانر مش ظاهر دلوقتي — اعمل واحد جديد بوقت جديد.
        </div>
      )}
      {waiting && (
        <div className="rounded-xl border border-amber-300/50 p-3 text-sm text-amber-100">
          شغال دلوقتي — العد بيخلص يوم {formatWhen(config.launchAt)}
          {config.heldIds.length > 0 ? "، والحاجة المربوطة مخفية لحد وقتها." : "."}
        </div>
      )}

      <label className="flex items-center gap-3">
        <input type="checkbox" className="h-5 w-5 accent-pink-500" checked={config.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        <span className="font-bold">تشغيل البانر</span>
      </label>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="space-y-2">
          <span className="block text-sm">العنوان (عربي)</span>
          <input className={inputClass} maxLength={120} value={config.title} placeholder="عرض حصري جاي قريب 🔥" onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label className="space-y-2">
          <span className="block text-sm">العنوان (إنجليزي)</span>
          <input className={inputClass} maxLength={120} dir="ltr" value={config.titleEn ?? ""} placeholder="Exclusive offer coming soon 🔥" onChange={(e) => set({ titleEn: e.target.value || null })} />
        </label>
        <label className="space-y-2">
          <span className="block text-sm">سطر صغير (اختياري)</span>
          <input className={inputClass} maxLength={200} value={config.subtitle ?? ""} onChange={(e) => set({ subtitle: e.target.value || null })} />
        </label>
        <label className="space-y-2">
          <span className="block text-sm">سطر صغير بالإنجليزي (اختياري)</span>
          <input className={inputClass} maxLength={200} dir="ltr" value={config.subtitleEn ?? ""} onChange={(e) => set({ subtitleEn: e.target.value || null })} />
        </label>
        <label className="space-y-2">
          <span className="block text-sm">العد يخلص امتى (بتوقيت جهازك)</span>
          <input
            className={inputClass}
            type="datetime-local"
            value={toLocalInput(config.launchAt)}
            onChange={(e) => set({ launchAt: e.target.value ? new Date(e.target.value).toISOString() : null })}
          />
          {config.launchAt && <span className="block text-xs text-pink-200">{formatWhen(config.launchAt)}</span>}
        </label>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="space-y-2">
          <span className="block text-sm">مربوط بإيه؟</span>
          <select
            className={inputClass}
            value={config.targetType ?? ""}
            onChange={(e) => set({ targetType: (e.target.value || null) as TargetType | null, targetId: null, showInPopup: e.target.value ? config.showInPopup : false })}
          >
            <option value="">مش مربوط بحاجة (بانر بس)</option>
            {(Object.keys(TARGET_LABEL) as TargetType[]).map((t) => (
              <option key={t} value={t}>{TARGET_LABEL[t]}</option>
            ))}
          </select>
        </label>
        {config.targetType && (
          <label className="space-y-2">
            <span className="block text-sm">اختار {TARGET_LABEL[config.targetType]}</span>
            <select className={inputClass} value={config.targetId ?? ""} onChange={(e) => set({ targetId: e.target.value || null })}>
              <option value="">اختار</option>
              {list.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.kind ? `${KIND_LABEL[c.kind] ?? c.kind}: ` : ""}
                  {c.name}
                  {typeof c.price === "number" ? ` — ${c.price} ج.م` : ""}
                  {config.heldIds.includes(c.id) || (config.targetType === "program" && waiting && config.targetId === c.id)
                    ? " (مخفي لحد الإطلاق)"
                    : !c.isActive
                      ? " (مقفول)"
                      : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {config.targetType && (
        <>
          <label className="flex items-center gap-3">
            <input type="checkbox" className="h-5 w-5 accent-pink-500" checked={config.showInPopup} onChange={(e) => set({ showInPopup: e.target.checked })} />
            <span>ضيفه في البوب اب أول ما العد يخلص</span>
          </label>
          <p className="text-xs text-pink-200">
            لو البوب اب شغال هيتضاف كأول كارت فيه. لو البوب اب مقفول هيظهر لوحده في بوب اب لمدة 7 أيام بعد الإطلاق.
            {config.targetType === "offer" ? " اتأكد إن تاريخ انتهاء العرض بعد وقت الإطلاق." : ""}
            {" "}الأفضل تربطه بحاجة جديدة لسه محدش مشترك فيها.
          </p>
        </>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="button" className={buttonClass} disabled={saving} onClick={() => void save()}>
          {saving ? "جارٍ الحفظ..." : "حفظ البانر"}
        </button>
        <button type="button" className="rounded-xl border border-pink-300 px-4 py-2.5" disabled={saving} onClick={() => void load()}>
          تحديث
        </button>
      </div>
    </section>
  );
}
