"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Dices, Gift, ListChecks, Plus, Settings2, Trash2 } from "lucide-react";
import {
  card, input, label, hint, cairoDateTime, money,
  Switch, ToggleRow, Section, Stat, SaveBar, ProductPicker, MultiProductPicker, Pager, ORDER_STATUS_AR, type AdminProduct,
} from "./gift-admin-ui";

type RewardPoolItem = {
  id: string; type: string; icon: string; labelAr: string; labelEn: string;
  value: number; weight: number; active: boolean; productId?: string;
};

type Settings = {
  gameEnabled: boolean;
  maxSpinsPerUser: number;
  maxCardPicksPerUser: number;
  freeGiftSlotsCount: number;
  allowBonusChest: boolean;
  requireInviteForBonus: boolean;
  requiredInvites: number;
  minStoreCartSubtotal: number;
  eligibleGiftProductIds: string[];
  sessionDurationMinutes: number;
  showCountdown: boolean;
  rewardsPool: RewardPoolItem[];
};

type Stats = { totalSessions: number; confirmedSessions: number; withOrder?: number; last7Days?: number };

const TYPES: { key: string; title: string; valueLabel?: string; help: string }[] = [
  { key: "free_product", title: "🎁 هدية مجانية", help: "العميلة بتختار منتج من منتجات الهدايا." },
  { key: "points", title: "⭐ فيتزونات", valueLabel: "عدد الفيتزونات", help: "بتنزل في حسابها لما تأكد الهدايا." },
  { key: "wallet", title: "💳 رصيد محفظة", valueLabel: "المبلغ (ج.م)", help: "بينزل في محفظتها لما تأكد الهدايا." },
  { key: "discount", title: "🏷️ خصم %", valueLabel: "نسبة الخصم %", help: "بيتخصم من أوردر المتجر اللي فيه الهدايا." },
  { key: "free_shipping", title: "🚚 شحن مجاني", help: "الشحن ببلاش على أوردر الهدايا." },
  { key: "bonus_chest", title: "💎 صندوق بونص", valueLabel: "هدايا زيادة", help: "بيزوّد عدد الهدايا اللي العميلة تختارها." },
];
const TYPE_AR: Record<string, string> = { ...Object.fromEntries(TYPES.map((t) => [t.key, t.title])), custom_gift: "هدية مخصصة" };
const ICONS = ["🎁", "⭐", "🚚", "🏷️", "💎", "🏆", "🎀", "💳", "🎉", "🛍️", "💝", "🌟"];

function in30() { return new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10); }
function uid() { return Math.random().toString(36).slice(2, 10); }

// ── Sessions log ─────────────────────────────────────────────────────────────
type SessionRow = {
  id: string; status: string; spinRewardType: string | null; spinRewardValue: number | null;
  selectedProductIds: string; giftSlotsCount: number | null; createdAt: string; confirmedAt: string | null;
  user: { id: string; name: string | null; email: string | null } | null;
  storeOrder: { id: string; status: string; total: number } | null;
};
const S_TABS = [["all", "الكل"], ["active", "بتلعب / ما كملتش"], ["confirmed_no_order", "كسبت ومستنية أوردر"], ["confirmed_with_order", "استلمت في أوردر"], ["expired", "انتهت"]] as const;
function sessionState(r: SessionRow) {
  if (r.status === "confirmed") return r.storeOrder
    ? { text: "استلمت في أوردر", cls: "bg-emerald-500/15 text-emerald-200" }
    : { text: "كسبت ومستنية أوردر", cls: "bg-sky-500/15 text-sky-200" };
  if (r.status === "active") return { text: "ما كملتش", cls: "bg-amber-500/15 text-amber-200" };
  if (r.status === "expired") return { text: "انتهت", cls: "bg-white/10 text-gray-300" };
  return { text: r.status, cls: "bg-white/10 text-gray-300" };
}

function SessionsLog() {
  const [tab, setTab] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ sessions: SessionRow[]; total: number } | null>(null);
  const [panel, setPanel] = useState<{ row: SessionRow; type: "cancel" | "delete"; mode: "now" | "date"; date: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ page: String(page), ...(tab !== "all" ? { status: tab } : {}) });
    const res = await fetch(`/api/admin/store-free-gifts-game/sessions?${qs}`, { cache: "no-store" });
    if (res.ok) setData(await res.json());
  }, [tab, page]);
  useEffect(() => { void load(); }, [load]);

  const submit = async () => {
    if (!panel) return;
    setBusy(true);
    const next = panel.mode === "now" ? null : new Date(`${panel.date}T00:00:00+02:00`).toISOString();
    if (panel.type === "cancel") {
      await fetch(`/api/admin/store-free-gifts-game/sessions/${panel.row.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nextPlayableAt: next }),
      }).catch(() => {});
    } else {
      const qs = next ? `?nextPlayableAt=${encodeURIComponent(next)}` : "";
      await fetch(`/api/admin/store-free-gifts-game/sessions/${panel.row.id}${qs}`, { method: "DELETE" }).catch(() => {});
    }
    setBusy(false); setPanel(null); void load();
  };

  return (
    <Section icon={<ListChecks size={18} />} title="سجل اللعب" desc="مين لعب، كسب إيه، واستلم الهدايا في أوردر ولا لأ.">
      <div className="flex flex-wrap gap-2">
        {S_TABS.map(([k, t]) => (
          <button key={k} type="button" onClick={() => { setTab(k); setPage(1); }}
            className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === k ? "border-pink-600 bg-pink-600 text-white" : "border-white/10 text-gray-400 hover:text-white"}`}>{t}</button>
        ))}
      </div>
      {!data ? <p className="text-sm text-gray-500">بيحمّل…</p> : data.sessions.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">مفيش جلسات هنا.</p>
      ) : (
        <div className="space-y-2">
          {data.sessions.map((r) => {
            const st = sessionState(r);
            let count = 0;
            try { count = (JSON.parse(r.selectedProductIds) as string[]).length; } catch { count = 0; }
            return (
              <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-black/20 px-4 py-3">
                <div className="min-w-[150px] flex-1">
                  <p className="text-sm font-bold text-white">{r.user?.name ?? "—"}</p>
                  <p className="text-[11px] text-gray-500" dir="ltr">{r.user?.email ?? ""}</p>
                </div>
                <div className="min-w-[140px] text-sm text-gray-200">
                  {r.spinRewardType ? TYPE_AR[r.spinRewardType] ?? r.spinRewardType : "لسه ما لفتش"}
                  {r.spinRewardValue ? <span className="text-gray-400"> · {r.spinRewardValue}</span> : null}
                  <p className="text-[11px] text-gray-500">{count} من {r.giftSlotsCount ?? 1} هدايا اختارتهم</p>
                </div>
                <div className="min-w-[130px]">
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${st.cls}`}>{st.text}</span>
                  <p className="mt-1 text-[11px] text-gray-500">{cairoDateTime(r.confirmedAt ?? r.createdAt)}</p>
                </div>
                <div className="min-w-[110px] text-[11px]">
                  {r.storeOrder ? (
                    <>
                      <span className="rounded-lg bg-white/5 px-2 py-0.5 font-mono text-gray-300">#{r.storeOrder.id.slice(-6).toUpperCase()}</span>
                      <p className="mt-1 text-gray-400">{ORDER_STATUS_AR[r.storeOrder.status] ?? r.storeOrder.status} · {money(r.storeOrder.total)}</p>
                    </>
                  ) : <span className="text-gray-600">—</span>}
                </div>
                <div className="flex gap-2">
                  {r.status === "confirmed" && !r.storeOrder && (
                    <button type="button" onClick={() => setPanel({ row: r, type: "cancel", mode: "now", date: in30() })} className="rounded-lg bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-200">إلغاء الهدايا</button>
                  )}
                  <button type="button" onClick={() => setPanel({ row: r, type: "delete", mode: "now", date: in30() })} className="rounded-lg bg-red-500/15 px-3 py-1 text-xs font-bold text-red-200">حذف</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {panel && (
        <div className={`rounded-xl border p-4 ${panel.type === "cancel" ? "border-amber-500/30 bg-amber-500/5" : "border-red-500/30 bg-red-500/5"}`}>
          <p className="text-sm font-bold text-white">{panel.type === "cancel" ? "إلغاء هدايا" : "حذف جلسة"} {panel.row.user?.name ?? ""}</p>
          <p className="mt-1 text-xs text-gray-400">{panel.type === "cancel" ? "العميلة تقدر تلعب تاني إمتى؟" : "تقدر تلعب تاني إمتى بعد الحذف؟"}</p>
          <div className="mt-3 space-y-2 text-sm text-gray-200">
            <label className="flex items-center gap-2"><input type="radio" checked={panel.mode === "now"} onChange={() => setPanel({ ...panel, mode: "now" })} /> دلوقتي</label>
            <label className="flex flex-wrap items-center gap-2"><input type="radio" checked={panel.mode === "date"} onChange={() => setPanel({ ...panel, mode: "date" })} /> من يوم
              <input type="date" dir="ltr" disabled={panel.mode !== "date"} value={panel.date} onChange={(e) => setPanel({ ...panel, date: e.target.value })} className={`${input} w-auto py-1`} />
            </label>
          </div>
          <div className="mt-4 flex gap-2">
            <button type="button" disabled={busy} onClick={() => void submit()} className={`rounded-xl px-4 py-2 text-sm font-black text-white disabled:opacity-50 ${panel.type === "cancel" ? "bg-amber-600" : "bg-red-600"}`}>{panel.type === "cancel" ? "تأكيد الإلغاء" : "تأكيد الحذف"}</button>
            <button type="button" onClick={() => setPanel(null)} className="rounded-xl border border-white/15 px-4 py-2 text-sm font-bold text-gray-300">رجوع</button>
          </div>
        </div>
      )}
      {data && <Pager page={page} total={data.total} perPage={25} onPage={setPage} />}
    </Section>
  );
}

// ── Reward row ───────────────────────────────────────────────────────────────
function RewardRow({ r, idx, count, pct, products, onChange, onMove, onDelete }: {
  r: RewardPoolItem; idx: number; count: number; pct: number; products: AdminProduct[];
  onChange: (patch: Partial<RewardPoolItem>) => void; onMove: (dir: -1 | 1) => void; onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const t = TYPES.find((x) => x.key === r.type);
  return (
    <div className={`rounded-xl border px-4 py-3 transition-opacity ${r.active ? "border-white/10 bg-black/20" : "border-white/5 bg-black/10 opacity-60"}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/5 text-xl">{r.icon || "🎁"}</span>
        <div className="min-w-[140px] flex-1">
          <p className="text-sm font-bold text-white">{r.labelAr || "من غير اسم"}</p>
          <p className="text-[11px] text-gray-500">{TYPE_AR[r.type] ?? r.type}{r.value ? ` · ${r.value}` : ""}</p>
        </div>
        <div className="w-40">
          <div className="mb-1 flex justify-between text-[11px] text-gray-400"><span>فرصة الكسب</span><b className="text-pink-200">{r.active ? `${pct.toFixed(0)}%` : "—"}</b></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-l from-pink-400 to-pink-600" style={{ width: `${r.active ? pct : 0}%` }} /></div>
        </div>
        <Switch on={r.active} onChange={(v) => onChange({ active: v })} />
        <div className="flex gap-1">
          <button type="button" disabled={idx === 0} onClick={() => onMove(-1)} className="rounded-lg border border-white/10 p-1.5 text-gray-400 disabled:opacity-30" aria-label="لفوق"><ArrowUp size={14} /></button>
          <button type="button" disabled={idx === count - 1} onClick={() => onMove(1)} className="rounded-lg border border-white/10 p-1.5 text-gray-400 disabled:opacity-30" aria-label="لتحت"><ArrowDown size={14} /></button>
          <button type="button" onClick={() => setOpen((v) => !v)} className="rounded-lg border border-white/10 px-2.5 text-xs font-bold text-gray-300">{open ? "قفل" : "تعديل"}</button>
          <button type="button" onClick={() => { if (confirm("مسح المكافأة دي؟")) onDelete(); }} className="rounded-lg border border-red-500/30 p-1.5 text-red-300" aria-label="مسح"><Trash2 size={14} /></button>
        </div>
      </div>
      {r.type === "custom_gift" && <p className="mt-2 text-[11px] text-amber-300">النوع ده ما بيدّيش العميلة حاجة. غيّره لنوع تاني أو اقفله.</p>}
      {open && (
        <div className="mt-4 grid gap-3 border-t border-white/5 pt-4 md:grid-cols-2">
          <div><label className={label}>الاسم على العجلة (عربي)</label><input className={input} maxLength={40} value={r.labelAr} onChange={(e) => onChange({ labelAr: e.target.value })} /></div>
          <div><label className={label}>Name (English)</label><input className={input} dir="ltr" maxLength={40} value={r.labelEn} onChange={(e) => onChange({ labelEn: e.target.value })} /></div>
          <div>
            <label className={label}>النوع</label>
            <select className={input} value={r.type} onChange={(e) => onChange({ type: e.target.value, productId: undefined })}>
              {TYPES.map((x) => <option key={x.key} value={x.key}>{x.title}</option>)}
              {r.type === "custom_gift" && <option value="custom_gift">هدية مخصصة (ما بتشتغلش)</option>}
            </select>
            {t && <p className={hint}>{t.help}</p>}
          </div>
          {t?.valueLabel && (
            <div><label className={label}>{t.valueLabel}</label><input className={input} type="number" min={0} max={r.type === "discount" ? 100 : undefined} value={r.value} onChange={(e) => onChange({ value: Number(e.target.value) })} /></div>
          )}
          {r.type === "free_product" && (
            <div><label className={label}>منتج معيّن (اختياري)</label><ProductPicker products={products} value={r.productId ?? null} onChange={(id) => onChange({ productId: id ?? undefined })} placeholder="أي منتج من منتجات الهدايا" /></div>
          )}
          <div>
            <label className={label}>الوزن (1 لـ 100)</label>
            <input className={input} type="number" min={1} max={100} value={r.weight} onChange={(e) => onChange({ weight: Math.max(1, Math.min(100, Number(e.target.value))) })} />
            <p className={hint}>كل ما الرقم يكبر، الفرصة تزيد.</p>
          </div>
          <div className="md:col-span-2">
            <label className={label}>الأيقونة</label>
            <div className="flex flex-wrap gap-2">
              {ICONS.map((ic) => (
                <button key={ic} type="button" onClick={() => onChange({ icon: ic })} className={`h-9 w-9 rounded-lg border text-lg ${r.icon === ic ? "border-pink-500 bg-pink-500/15" : "border-white/10 bg-white/5"}`}>{ic}</button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export function StoreFreeGiftsGameSection() {
  const [saved, setSaved] = useState<Settings | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [giftOnlyIds, setGiftOnlyIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    void fetch("/api/admin/store-free-gifts-game", { cache: "no-store" }).then((r) => r.json()).then((d: { settings: Settings; stats: Stats }) => {
      setSaved(d.settings); setS(d.settings); setStats(d.stats);
    });
    void fetch("/api/admin/products").then((r) => r.json()).then((d: unknown) => { if (Array.isArray(d)) setProducts(d as AdminProduct[]); }).catch(() => {});
    void fetch("/api/admin/gift-only-products", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { ids: [] })).then((d: { ids?: string[] }) => setGiftOnlyIds(d.ids ?? [])).catch(() => {});
  }, []);

  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify(saved), [s, saved]);
  if (!s || !saved) return <div className="flex h-64 items-center justify-center text-sm text-gray-500">بيحمّل…</div>;

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => (p ? { ...p, [k]: v } : p));
  const setReward = (id: string, patch: Partial<RewardPoolItem>) => set("rewardsPool", s.rewardsPool.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (id: string, dir: -1 | 1) => {
    const arr = [...s.rewardsPool];
    const i = arr.findIndex((r) => r.id === id); const j = i + dir;
    if (i < 0 || j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    set("rewardsPool", arr);
  };
  const addReward = () => set("rewardsPool", [...s.rewardsPool, { id: uid(), type: "points", icon: "⭐", labelAr: "50 فيتزونة", labelEn: "50 Points", value: 50, weight: 10, active: false }]);

  const save = async (next: Settings = s) => {
    setSaving(true); setMsg(null);
    const res = await fetch("/api/admin/store-free-gifts-game", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
    const d = await res.json().catch(() => ({})) as { settings?: Settings; error?: string };
    setSaving(false);
    if (res.ok && d.settings) { setSaved(d.settings); setS(d.settings); setMsg({ type: "ok", text: "اتحفظ ✓" }); setTimeout(() => setMsg(null), 2500); }
    else setMsg({ type: "error", text: d.error ?? "ما اتحفظش، جرّب تاني." });
  };

  const active = s.rewardsPool.filter((r) => r.active);
  const totalWeight = active.reduce((n, r) => n + r.weight, 0);
  const giftCount = new Set([...s.eligibleGiftProductIds, ...giftOnlyIds]).size;
  const warnings: string[] = [];
  if (giftCount === 0) warnings.push("مفيش منتجات هدايا: العميلة هتوصل لخطوة اختيار الهدايا وتلاقيها فاضية.");
  if (active.length === 0) warnings.push("مفيش مكافآت شغالة على العجلة.");
  if (active.length > 8) warnings.push("العجلة بتاخد 8 مكافآت شغالة بالكتير.");
  if (active.some((r) => r.type === "custom_gift")) warnings.push("فيه مكافأة «هدية مخصصة» شغالة، والنوع ده ما بيدّيش العميلة حاجة.");
  if (active.some((r) => (r.type === "points" || r.type === "wallet") && !(r.value > 0))) warnings.push("فيه مكافأة فيتزونات أو رصيد قيمتها صفر.");

  return (
    <div className="max-w-4xl space-y-5">
      {/* Header */}
      <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/game/fitty/fitty-hijab-cheer.webp" alt="" className="h-14 w-auto" />
          <div>
            <h2 className="text-lg font-black text-white">لعبة الهدايا المجانية</h2>
            <p className="text-xs text-gray-400">العميلة بتلف العجلة، تختار كارت، وتاخد منتجات ببلاش مع أوردر المتجر.</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <a href="/store/free-gifts" target="_blank" rel="noreferrer" className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-bold text-gray-200 hover:bg-white/5">فتح اللعبة ↗</a>
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${saved.gameEnabled ? "bg-emerald-500/15 text-emerald-200" : "bg-white/10 text-gray-300"}`}>{saved.gameEnabled ? "شغالة" : "مقفولة"}</span>
          <Switch on={s.gameEnabled} disabled={saving} onChange={(v) => { const next = { ...s, gameEnabled: v }; setS(next); void save(next); }} />
        </div>
      </div>

      {stats && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat title="كل مرات اللعب" value={stats.totalSessions.toLocaleString("ar-EG")} />
          <Stat title="آخر 7 أيام" value={(stats.last7Days ?? 0).toLocaleString("ar-EG")} tone="sky" />
          <Stat title="أكدت الهدايا" value={stats.confirmedSessions.toLocaleString("ar-EG")} tone="amber" />
          <Stat title="استلمت في أوردر" value={(stats.withOrder ?? 0).toLocaleString("ar-EG")} tone="green" />
        </div>
      )}

      {warnings.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-5 py-4">
          {warnings.map((w) => <p key={w} className="flex items-start gap-2 text-sm text-amber-100"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{w}</p>)}
        </div>
      )}

      <Section icon={<Gift size={18} />} title="منتجات الهدايا" desc="المنتجات اللي العميلة تقدر تختارها ببلاش. المنتجات المعلّمة «هدية فقط» من صفحة المنتجات بتظهر هنا لوحدها.">
        <MultiProductPicker products={products} value={s.eligibleGiftProductIds} lockedIds={giftOnlyIds} onChange={(ids) => set("eligibleGiftProductIds", ids)} />
      </Section>

      <Section icon={<Settings2 size={18} />} title="قواعد اللعبة">
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label className={label}>عدد الهدايا اللي تختارها</label>
            <input className={input} type="number" min={1} max={10} value={s.freeGiftSlotsCount} onChange={(e) => set("freeGiftSlotsCount", Number(e.target.value))} />
          </div>
          <div>
            <label className={label}>أقل قيمة للأوردر عشان الهدايا تنزل (ج.م)</label>
            <input className={input} type="number" min={0} value={s.minStoreCartSubtotal} onChange={(e) => set("minStoreCartSubtotal", Number(e.target.value))} />
            <p className={hint}>{s.minStoreCartSubtotal > 0 ? "من غير الهدايا والشحن." : "صفر = أي أوردر."}</p>
          </div>
          <div>
            <label className={label}>الجلسة صالحة لمدة (ساعات)</label>
            <input className={input} type="number" min={1} max={168} value={Math.round(s.sessionDurationMinutes / 60)} onChange={(e) => set("sessionDurationMinutes", Math.max(1, Number(e.target.value)) * 60)} />
          </div>
          <div>
            <label className={label}>عدد الكروت اللي تكشفها</label>
            <input className={input} type="number" min={1} max={3} value={s.maxCardPicksPerUser} onChange={(e) => set("maxCardPicksPerUser", Number(e.target.value))} />
          </div>
          <div>
            <label className={label}>هدف دعوة الصحاب</label>
            <input className={input} type="number" min={0} max={20} value={s.requiredInvites} onChange={(e) => set("requiredInvites", Number(e.target.value))} />
            <p className={hint}>صفر = يخفي لوحة الدعوة.</p>
          </div>
        </div>
        <ToggleRow title="صندوق البونص" desc="لو العجلة وقفت على الصندوق، العميلة بتاخد هدايا زيادة." on={s.allowBonusChest} onChange={(v) => set("allowBonusChest", v)} />
      </Section>

      <Section icon={<Dices size={18} />} title="مكافآت العجلة" desc={`${active.length} شغالة من ${s.rewardsPool.length} · العجلة بتاخد من 4 لـ 8 مكافآت`}
        action={<button type="button" onClick={addReward} className="flex items-center gap-1 rounded-xl bg-pink-600 px-3 py-2 text-xs font-black text-white hover:bg-pink-700"><Plus size={14} /> مكافأة</button>}>
        <div className="space-y-2">
          {s.rewardsPool.map((r, i) => (
            <RewardRow key={r.id} r={r} idx={i} count={s.rewardsPool.length} pct={totalWeight ? (r.weight / totalWeight) * 100 : 0} products={products}
              onChange={(p) => setReward(r.id, p)} onMove={(d) => move(r.id, d)} onDelete={() => set("rewardsPool", s.rewardsPool.filter((x) => x.id !== r.id))} />
          ))}
          {s.rewardsPool.length === 0 && <p className="py-4 text-center text-sm text-gray-500">مفيش مكافآت.</p>}
        </div>
      </Section>

      <SaveBar dirty={dirty} saving={saving} message={msg} onSave={() => void save()} onReset={() => { setS(saved); setMsg(null); }} />

      <SessionsLog />
    </div>
  );
}
