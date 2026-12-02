"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Gift, ListChecks, Megaphone, Type } from "lucide-react";
import type { StoreGiftCampaignSettings } from "@/lib/store-gift-campaign-settings";
import {
  card, input, label, hint, cairoDateTime, isoToCairoInput, cairoInputToIso, money,
  Switch, ToggleRow, Section, Stat, SaveBar, ProductPicker, Pager, ORDER_STATUS_AR, type AdminProduct,
} from "./gift-admin-ui";

type Stats = {
  totalClaims: number; pending: number; earned: number; claimed: number; cancelled: number;
  walletGiven: number; pointsGiven: number;
};

const REWARDS: { key: StoreGiftCampaignSettings["rewardType"]; icon: string; title: string; auto: boolean }[] = [
  { key: "wallet", icon: "💳", title: "رصيد في المحفظة", auto: true },
  { key: "points", icon: "🏅", title: "فيتزونات", auto: true },
  { key: "discount", icon: "🏷️", title: "خصم", auto: false },
  { key: "free_shipping", icon: "🚚", title: "شحن مجاني", auto: false },
  { key: "free_product", icon: "🎁", title: "منتج مجاني", auto: false },
  // auto = paid into her account; the others are used on her next store order by themselves.
];

const REWARD_AR: Record<string, string> = Object.fromEntries(REWARDS.map((r) => [r.key, `${r.icon} ${r.title}`]));

const DEFAULT: StoreGiftCampaignSettings = {
  campaignEnabled: false, campaignTitleAr: "🎁 هدية المتجر", campaignTitleEn: "Store Gift",
  campaignSubtitleAr: "هديتك قربت تفتح!", campaignSubtitleEn: "Your gift is almost unlocked!",
  minStoreCartSubtotal: 300, requiredStoreReferralCount: 3, rewardType: "wallet", rewardProductId: null,
  rewardWalletAmount: 50, rewardPoints: 200, discountAmount: 30, startsAt: null, endsAt: null,
  maxClaimsPerUser: 1, onlyForNewStoreCustomers: false, requireCompletedStoreOrder: true,
  requireSuccessfulReferralSignup: false, requireReferralFirstStoreOrder: false, isActive: false,
};

function rewardText(s: StoreGiftCampaignSettings, products: AdminProduct[]) {
  if (s.rewardType === "wallet") return `${money(s.rewardWalletAmount)} رصيد في المحفظة`;
  if (s.rewardType === "points") return `${s.rewardPoints.toLocaleString("ar-EG")} فيتزونة`;
  if (s.rewardType === "discount") return `خصم ${money(s.discountAmount)}`;
  if (s.rewardType === "free_shipping") return "شحن مجاني";
  return products.find((p) => p.id === s.rewardProductId)?.name ?? "منتج مجاني";
}

function campaignState(s: StoreGiftCampaignSettings) {
  const now = Date.now();
  if (!s.isActive) return { text: "متوقفة", cls: "bg-white/10 text-gray-300" };
  if (s.startsAt && new Date(s.startsAt).getTime() > now) return { text: `هتبدأ ${cairoDateTime(s.startsAt)}`, cls: "bg-sky-500/15 text-sky-200" };
  if (s.endsAt && new Date(s.endsAt).getTime() < now) return { text: `انتهت ${cairoDateTime(s.endsAt)}`, cls: "bg-amber-500/15 text-amber-200" };
  return { text: "شغالة دلوقتي", cls: "bg-emerald-500/15 text-emerald-200" };
}

// ── Claims log ───────────────────────────────────────────────────────────────
type ClaimRow = {
  id: string; status: string; rewardType: string; rewardValue: number | null; source: string; campaignKey?: string;
  createdAt: string; claimedAt: string | null;
  user: { id: string; name: string | null; email: string | null } | null;
  storeOrder: { id: string; status: string; total: number } | null;
};

const CLAIM_STATUS: Record<string, { label: string; cls: string; help: string }> = {
  pending: { label: "مستنية الأوردر", cls: "bg-amber-500/15 text-amber-200", help: "بتتصرف أول ما الأوردر يكتمل، وبتتلغي لو الأوردر اتلغى" },
  earned: { label: "جاهزة لأوردرها الجاي", cls: "bg-sky-500/15 text-sky-200", help: "بتتطبق لوحدها على أوردر المتجر الجاي للعميلة" },
  claimed: { label: "اتصرفت", cls: "bg-emerald-500/15 text-emerald-200", help: "نزلت في حسابها أو اتطبقت على أوردر" },
  cancelled: { label: "ملغية", cls: "bg-white/10 text-gray-300", help: "" },
};
const TABS = [["all", "الكل"], ["pending", "مستنية الأوردر"], ["earned", "جاهزة لأوردرها الجاي"], ["claimed", "اتصرفت"], ["cancelled", "ملغية"]] as const;
const SOURCE_AR: Record<string, string> = { store_cart_threshold: "قيمة السلة", store_referral: "دعوة صحاب", store_order: "أوردر" };

function ClaimsLog({ onChanged }: { onChanged: () => void }) {
  const [tab, setTab] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ claims: ClaimRow[]; total: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ page: String(page), ...(tab !== "all" ? { status: tab } : {}) });
    const res = await fetch(`/api/admin/store-gift-campaign/claims?${qs}`, { cache: "no-store" });
    if (res.ok) setData(await res.json());
  }, [tab, page]);
  useEffect(() => { void load(); }, [load]);

  const act = async (row: ClaimRow, method: "PATCH" | "DELETE") => {
    const ask = method === "PATCH"
      ? "إلغاء الهدية دي؟ العميلة مش هتاخدها."
      : "حذف السجل الملغي ده نهائياً؟";
    if (!confirm(ask)) return;
    setBusy(row.id); setError(null);
    const res = await fetch(`/api/admin/store-gift-campaign/claims/${row.id}`, { method });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) setError((d as { error?: string }).error ?? "حصل خطأ");
    setBusy(null);
    void load(); onChanged();
  };

  return (
    <Section icon={<ListChecks size={18} />} title="سجل هدايا الحملة" desc="كل عميلة كسبت هدية، وحالة الهدية والأوردر بتاعها.">
      <div className="flex flex-wrap gap-2">
        {TABS.map(([k, t]) => (
          <button key={k} type="button" onClick={() => { setTab(k); setPage(1); }}
            className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === k ? "border-pink-600 bg-pink-600 text-white" : "border-white/10 text-gray-400 hover:text-white"}`}>{t}</button>
        ))}
      </div>
      {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>}
      {!data ? <p className="text-sm text-gray-500">بيحمّل…</p> : data.claims.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">مفيش هدايا هنا.</p>
      ) : (
        <div className="space-y-2">
          {data.claims.map((row) => {
            const st = CLAIM_STATUS[row.status] ?? { label: row.status, cls: "bg-white/10 text-gray-300", help: "" };
            return (
              <div key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-black/20 px-4 py-3" style={{ opacity: busy === row.id ? 0.5 : 1 }}>
                <div className="min-w-[150px] flex-1">
                  <p className="text-sm font-bold text-white">{row.user?.name ?? "—"}</p>
                  <p className="text-[11px] text-gray-500" dir="ltr">{row.user?.email ?? ""}</p>
                </div>
                <div className="min-w-[130px] text-sm text-gray-200">
                  {REWARD_AR[row.rewardType] ?? row.rewardType}
                  {row.rewardValue ? <span className="text-gray-400"> · {row.rewardType === "points" ? row.rewardValue.toLocaleString("ar-EG") : money(row.rewardValue)}</span> : null}
                  <p className="text-[11px] text-gray-500">{SOURCE_AR[row.source] ?? row.source}</p>
                </div>
                <div className="min-w-[120px]">
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${st.cls}`} title={st.help}>{st.label}</span>
                  <p className="mt-1 text-[11px] text-gray-500">{cairoDateTime(row.claimedAt ?? row.createdAt)}</p>
                </div>
                <div className="min-w-[110px] text-[11px]">
                  {row.storeOrder ? (
                    <>
                      <span className="rounded-lg bg-white/5 px-2 py-0.5 font-mono text-gray-300">#{row.storeOrder.id.slice(-6).toUpperCase()}</span>
                      <p className="mt-1 text-gray-400">{ORDER_STATUS_AR[row.storeOrder.status] ?? row.storeOrder.status} · {money(row.storeOrder.total)}</p>
                    </>
                  ) : <span className="text-gray-600">من غير أوردر</span>}
                  {row.campaignKey?.startsWith("used:") && (
                    <p className="mt-1 text-emerald-300">اتطبقت على #{row.campaignKey.slice(-6).toUpperCase()}</p>
                  )}
                </div>
                <div className="flex gap-2">
                  {(row.status === "pending" || row.status === "earned") && (
                    <button type="button" disabled={busy === row.id} onClick={() => void act(row, "PATCH")} className="rounded-lg bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-200 disabled:opacity-40">إلغاء</button>
                  )}
                  {row.status === "cancelled" && (
                    <button type="button" disabled={busy === row.id} onClick={() => void act(row, "DELETE")} className="rounded-lg bg-red-500/15 px-3 py-1 text-xs font-bold text-red-200 disabled:opacity-40">حذف</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {data && <Pager page={page} total={data.total} perPage={25} onPage={setPage} />}
    </Section>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function StoreGiftCampaign() {
  const [saved, setSaved] = useState<StoreGiftCampaignSettings>(DEFAULT);
  const [s, setS] = useState<StoreGiftCampaignSettings>(DEFAULT);
  const [stats, setStats] = useState<Stats | null>(null);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/store-gift-campaign", { cache: "no-store" });
    if (res.ok) {
      const d = await res.json() as { settings: StoreGiftCampaignSettings; stats: Stats };
      setSaved(d.settings); setS(d.settings); setStats(d.stats);
    }
    setLoading(false);
  }, []);

  const refreshStats = useCallback(async () => {
    const res = await fetch("/api/admin/store-gift-campaign", { cache: "no-store" });
    if (res.ok) setStats((await res.json() as { stats: Stats }).stats);
  }, []);

  useEffect(() => {
    void load();
    void fetch("/api/admin/products").then((r) => r.json()).then((d: unknown) => { if (Array.isArray(d)) setProducts(d as AdminProduct[]); }).catch(() => {});
  }, [load]);

  const set = <K extends keyof StoreGiftCampaignSettings>(k: K, v: StoreGiftCampaignSettings[K]) => setS((p) => ({ ...p, [k]: v }));
  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify(saved), [s, saved]);

  const save = async (next = s) => {
    setSaving(true); setMsg(null);
    const res = await fetch("/api/admin/store-gift-campaign", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
    const d = await res.json().catch(() => ({})) as { settings?: StoreGiftCampaignSettings; error?: string };
    setSaving(false);
    if (res.ok && d.settings) {
      setSaved(d.settings); setS(d.settings);
      setMsg({ type: "ok", text: "اتحفظ ✓" });
      setTimeout(() => setMsg(null), 2500);
    } else {
      setMsg({ type: "error", text: d.error ?? "ما اتحفظش، جرّب تاني." });
    }
  };

  if (loading) return <div className="flex h-64 items-center justify-center text-sm text-gray-500">بيحمّل…</div>;

  const state = campaignState(saved);
  const reward = REWARDS.find((r) => r.key === s.rewardType)!;

  return (
    <div className="max-w-4xl space-y-5">
      {/* Header */}
      <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-500 to-pink-700 text-2xl">🎁</span>
          <div>
            <h2 className="text-lg font-black text-white">حملة هدايا المتجر</h2>
            <p className="text-xs text-gray-400">العميلة اللي توصل سلتها لمبلغ معيّن تكسب هدية. منتجات المتجر بس.</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${state.cls}`}>{state.text}</span>
          <Switch on={s.isActive} disabled={saving} onChange={(v) => { const next = { ...s, isActive: v, campaignEnabled: v }; setS(next); void save(next); }} />
        </div>
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat title="مستنية الأوردر" value={stats.pending.toLocaleString("ar-EG")} tone="amber" sub="بتتصرف لما الأوردر يكتمل" />
          <Stat title="اتصرفت" value={stats.claimed.toLocaleString("ar-EG")} tone="green" />
          <Stat title="رصيد اتصرف" value={money(stats.walletGiven)} tone="pink" sub={stats.pointsGiven ? `+ ${stats.pointsGiven.toLocaleString("ar-EG")} فيتزونة` : undefined} />
          <Stat title="ملغية" value={stats.cancelled.toLocaleString("ar-EG")} tone="gray" />
        </div>
      )}

      {/* Summary */}
      <div className="rounded-2xl border border-pink-500/20 bg-pink-500/5 px-5 py-4 text-sm leading-7 text-pink-100">
        <b>الحملة بتشتغل كده:</b> العميلة اللي تعمل أوردر متجر بـ <b>{money(s.minStoreCartSubtotal)}</b> أو أكتر
        {s.onlyForNewStoreCustomers ? " (لو ده أول أوردر متجر ليها)" : ""} تكسب <b>{rewardText(s, products)}</b>،
        {s.requireCompletedStoreOrder ? " والهدية بتنزل لما الأوردر يتسلّم" : " والهدية بتنزل لما الأوردر يتأكد ويتدفع"}
        {reward.auto ? " في حسابها." : "، وبتتطبق لوحدها على أوردر المتجر الجاي بتاعها."}
        {" "}وبتتلغي لوحدها لو الأوردر اتلغى. أقصى عدد للعميلة الواحدة: <b>{s.maxClaimsPerUser.toLocaleString("ar-EG")}</b>.
      </div>

      {/* Condition */}
      <Section icon={<Megaphone size={18} />} title="الشرط" desc="إمتى العميلة تكسب الهدية.">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className={label}>أقل قيمة لأوردر المتجر (ج.م)</label>
            <input className={input} type="number" min={0} value={s.minStoreCartSubtotal} onChange={(e) => set("minStoreCartSubtotal", Number(e.target.value))} />
            <p className={hint}>من غير الشحن ومن غير هدايا اللعبة.</p>
          </div>
          <div>
            <label className={label}>أقصى عدد هدايا للعميلة الواحدة</label>
            <input className={input} type="number" min={1} value={s.maxClaimsPerUser} onChange={(e) => set("maxClaimsPerUser", Number(e.target.value))} />
          </div>
        </div>
        <ToggleRow title="الهدية تنزل بعد تسليم الأوردر" desc="مُستحسن. لو مقفول، الهدية بتنزل أول ما الأوردر يتأكد (الدفع الإلكتروني اتدفع أو الكاش اتأكد من الموظف)." on={s.requireCompletedStoreOrder} onChange={(v) => set("requireCompletedStoreOrder", v)} />
        <ToggleRow title="للعميلات الجداد بس" desc="الهدية لأول أوردر متجر للعميلة بس." on={s.onlyForNewStoreCustomers} onChange={(v) => set("onlyForNewStoreCustomers", v)} />
        <ToggleRow title="أو تكسبها بدعوة صحابها" desc="العميلة تقدر تكسب الهدية من غير أوردر، لو دعت عدد صحاب." on={s.requireSuccessfulReferralSignup} onChange={(v) => set("requireSuccessfulReferralSignup", v)} />
        {s.requireSuccessfulReferralSignup && (
          <div className="grid gap-4 rounded-xl border border-white/5 bg-black/20 p-4 md:grid-cols-2">
            <div>
              <label className={label}>عدد الصحاب المطلوب</label>
              <input className={input} type="number" min={1} value={s.requiredStoreReferralCount} onChange={(e) => set("requiredStoreReferralCount", Number(e.target.value))} />
            </div>
            <div className="flex items-end">
              <ToggleRow title="الصاحبة لازم تعمل أوردر متجر" on={s.requireReferralFirstStoreOrder} onChange={(v) => set("requireReferralFirstStoreOrder", v)} />
            </div>
          </div>
        )}
      </Section>

      {/* Reward */}
      <Section icon={<Gift size={18} />} title="الهدية" desc="العميلة هتاخد إيه.">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {REWARDS.map((r) => (
            <button key={r.key} type="button" onClick={() => set("rewardType", r.key)}
              className={`relative rounded-2xl border px-3 py-4 text-center transition-colors ${s.rewardType === r.key ? "border-pink-500 bg-pink-500/10" : "border-white/10 bg-black/20 hover:border-pink-500/40"}`}>
              <div className="text-2xl">{r.icon}</div>
              <div className={`mt-1 text-xs font-bold ${s.rewardType === r.key ? "text-pink-200" : "text-gray-300"}`}>{r.title}</div>
              <div className="mt-1 text-[10px] text-gray-500">{r.auto ? "في حسابها" : "على أوردرها الجاي"}</div>
            </button>
          ))}
        </div>
        {!reward.auto && (
          <p className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs leading-6 text-sky-100">
            {s.rewardType === "free_product"
              ? "المنتج بيتضاف لوحده في سلة العميلة ببلاش، ويتحسب مجاني في أوردر المتجر الجاي بتاعها."
              : s.rewardType === "free_shipping"
              ? "الشحن بيبقى ببلاش لوحده في أوردر المتجر الجاي للعميلة."
              : "الخصم بيتخصم لوحده من أوردر المتجر الجاي للعميلة."}
            {" "}ولو الأوردر ده اتلغى، الهدية بترجعلها تستخدمها في أوردر تاني.
          </p>
        )}
        {s.rewardType === "wallet" && (
          <div className="max-w-xs"><label className={label}>قيمة الرصيد (ج.م)</label>
            <input className={input} type="number" min={0} value={s.rewardWalletAmount} onChange={(e) => set("rewardWalletAmount", Number(e.target.value))} /></div>
        )}
        {s.rewardType === "points" && (
          <div className="max-w-xs"><label className={label}>عدد الفيتزونات</label>
            <input className={input} type="number" min={0} value={s.rewardPoints} onChange={(e) => set("rewardPoints", Number(e.target.value))} /></div>
        )}
        {s.rewardType === "discount" && (
          <div className="max-w-xs"><label className={label}>قيمة الخصم (ج.م)</label>
            <input className={input} type="number" min={0} value={s.discountAmount} onChange={(e) => set("discountAmount", Number(e.target.value))} /></div>
        )}
        {s.rewardType === "free_product" && (
          <div className="max-w-md"><label className={label}>المنتج المجاني</label>
            <ProductPicker products={products} value={s.rewardProductId} onChange={(id) => set("rewardProductId", id)} /></div>
        )}
      </Section>

      {/* Dates */}
      <Section icon={<CalendarClock size={18} />} title="المدة" desc="اختياري. سيبهم فاضيين لو الحملة مفتوحة. المواعيد بتوقيت القاهرة.">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className={label}>تبدأ</label>
            <input className={input} type="datetime-local" dir="ltr" value={isoToCairoInput(s.startsAt)} onChange={(e) => set("startsAt", cairoInputToIso(e.target.value))} />
            <p className={hint}>{s.startsAt ? cairoDateTime(s.startsAt) : "من دلوقتي"}</p>
          </div>
          <div>
            <label className={label}>تخلص</label>
            <input className={input} type="datetime-local" dir="ltr" value={isoToCairoInput(s.endsAt)} onChange={(e) => set("endsAt", cairoInputToIso(e.target.value))} />
            <p className={hint}>{s.endsAt ? cairoDateTime(s.endsAt) : "من غير نهاية"}</p>
          </div>
        </div>
      </Section>

      {/* Texts + preview */}
      <Section icon={<Type size={18} />} title="الكلام اللي العميلة بتشوفه" desc="بيظهر في المتجر وفي السلة.">
        <div className="grid gap-4 md:grid-cols-2">
          <div><label className={label}>العنوان (عربي)</label><input className={input} value={s.campaignTitleAr} onChange={(e) => set("campaignTitleAr", e.target.value)} /></div>
          <div><label className={label}>Title (English)</label><input className={input} dir="ltr" value={s.campaignTitleEn} onChange={(e) => set("campaignTitleEn", e.target.value)} /></div>
          <div><label className={label}>الوصف (عربي)</label><input className={input} value={s.campaignSubtitleAr} onChange={(e) => set("campaignSubtitleAr", e.target.value)} /></div>
          <div><label className={label}>Subtitle (English)</label><input className={input} dir="ltr" value={s.campaignSubtitleEn} onChange={(e) => set("campaignSubtitleEn", e.target.value)} /></div>
        </div>
        <div>
          <p className="mb-2 text-xs font-bold text-gray-400">معاينة</p>
          <div className="max-w-md rounded-2xl border border-[#F5D0E0] bg-white p-4 text-[#2B0F1E] shadow-lg">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFE1EE] text-xl">🎁</span>
              <div>
                <p className="text-sm font-black">{s.campaignTitleAr || "—"}</p>
                <p className="text-xs text-[#6E4A5C]">{s.campaignSubtitleAr}</p>
              </div>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#FFE1EE]"><div className="h-full w-3/5 rounded-full bg-gradient-to-l from-[#FF4D97] to-[#E0156F]" /></div>
            <p className="mt-2 text-xs font-bold text-[#B0105A]">باقي {money(Math.round(s.minStoreCartSubtotal * 0.4))} وتاخدي {rewardText(s, products)}</p>
          </div>
        </div>
      </Section>

      <SaveBar dirty={dirty} saving={saving} message={msg} onSave={() => void save()} onReset={() => { setS(saved); setMsg(null); }} />

      <ClaimsLog onChanged={() => void refreshStats()} />
    </div>
  );
}
