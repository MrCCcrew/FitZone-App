"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeCheck, Bell, BellOff, Mail, Phone, RefreshCw, Search, UserPlus, Volume2 } from "lucide-react";
import { playNewCustomerChime, unlockSupportCallAudio } from "../SupportCallRinger";
import { NEW_CUSTOMERS_EVENT, NEW_CUSTOMERS_SOUND_KEY, isNewCustomerSoundOn } from "../NewCustomerAlert";

type Right = { title: string; kind: string; state: "active" | "not_activated" | "pending"; endDate: string | null };
type Signup = { id: string; name: string | null; phone: string | null; email: string | null; at: string; subscribed: boolean; rights?: Right[] };
type Sub = {
  id: string;
  userId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  plan: string | null;
  offerTitle: string | null;
  amount: number;
  method: string | null;
  status: string;
  sessions: number | null;
  endDate: string | null;
  at: string;
  renewal: boolean;
  kind?: string;
};
const RIGHT_STATE: Record<Right["state"], string> = { active: "شغال", not_activated: "لسه ماتفعّلش", pending: "مستني التأكيد" };
const SUB_STATE: Record<string, string> = { not_activated: "لسه ماتفعّلش", pending: "مستني التأكيد" };

const SEEN_KEY = "fz-newcust-seen";
const METHOD: Record<string, string> = { cash: "كاش", wallet: "محفظة", card: "كارت", instapay: "إنستاباي", free: "مجاني", offer: "عرض", paymob: "أونلاين", vodafone_cash: "فودافون كاش" };
const money = (n: number) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(n)} ج.م`;
const when = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "دلوقتي";
  if (mins < 60) return `من ${mins} دقيقة`;
  if (mins < 24 * 60) return `من ${Math.round(mins / 60)} ساعة`;
  return new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
};
const waLink = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  const intl = digits.startsWith("20") ? digits : digits.startsWith("0") ? `2${digits}` : digits;
  return `https://wa.me/${intl}`;
};

function Contact({ phone, email }: { phone: string | null; email: string | null }) {
  return (
    <div className="mt-2 flex flex-wrap gap-2 text-xs">
      {phone ? (
        <>
          <a href={`tel:${phone}`} className="inline-flex items-center gap-1 rounded-full bg-gray-800 px-3 py-1.5 text-gray-200 hover:bg-gray-700" dir="ltr"><Phone size={13} /> {phone}</a>
          <a href={waLink(phone)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full bg-emerald-600/20 px-3 py-1.5 font-bold text-emerald-200 hover:bg-emerald-600/30">واتساب</a>
        </>
      ) : null}
      {email ? <span className="inline-flex items-center gap-1 rounded-full bg-gray-800 px-3 py-1.5 text-gray-300" dir="ltr"><Mail size={13} /> {email}</span> : null}
    </div>
  );
}

export default function NewCustomers() {
  const [range, setRange] = useState<"today" | "7" | "30" | "custom">("today");
  const cairoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [fromDay, setFromDay] = useState(() => `${cairoToday().slice(0, 7)}-01`);
  const [toDay, setToDay] = useState(cairoToday);
  const [applied, setApplied] = useState<{ from: string; to: string } | null>(null);
  const [data, setData] = useState<{ signups: Signup[]; subscriptions: Sub[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"all" | "signups" | "subs">("all");
  const [sound, setSound] = useState(true);
  const [seenAt] = useState(() => {
    try {
      return window.localStorage.getItem(SEEN_KEY);
    } catch {
      return null;
    }
  });

  const load = useCallback(async () => {
    try {
      setError(null);
      const qs =
        range === "custom" && applied
          ? `from=${applied.from}&to=${applied.to}`
          : range === "today" || range === "custom"
            ? "range=today"
            : `days=${range}`;
      const res = await fetch(`/api/admin/new-customers?${qs}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "تعذر التحميل");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [range, applied]);

  useEffect(() => {
    setSound(isNewCustomerSoundOn());
    void load();
    const refresh = () => void load();
    window.addEventListener(NEW_CUSTOMERS_EVENT, refresh);
    const id = window.setInterval(refresh, 60_000);
    // Opening this page counts as "seen" for next time.
    try {
      window.localStorage.setItem(SEEN_KEY, new Date().toISOString());
    } catch {
      /* ignore */
    }
    return () => {
      window.removeEventListener(NEW_CUSTOMERS_EVENT, refresh);
      window.clearInterval(id);
    };
  }, [load]);

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    try {
      window.localStorage.setItem(NEW_CUSTOMERS_SOUND_KEY, next ? "on" : "off");
    } catch {
      /* ignore */
    }
    if (next) {
      unlockSupportCallAudio();
      window.setTimeout(() => playNewCustomerChime("signup"), 80);
    }
  };

  const q = query.trim().toLowerCase();
  const match = (r: { name: string | null; phone: string | null; email: string | null }) =>
    !q || [r.name, r.phone, r.email].some((v) => (v ?? "").toLowerCase().includes(q));
  const signups = useMemo(() => (data?.signups ?? []).filter(match), [data, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const subs = useMemo(() => (data?.subscriptions ?? []).filter(match), [data, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const isNew = (iso: string) => !seenAt || new Date(iso) > new Date(seenAt);
  const firstTime = subs.filter((s) => !s.renewal).length;
  const revenue = subs.reduce((sum, s) => sum + (s.amount || 0), 0);
  const notYet = signups.filter((s) => !s.subscribed).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-400">كل عميلة سجلت حساب جديد، وكل عميلة اشتركت أو جددت. اللوحة بترن وتظهر تنبيه أول ما حد جديد يوصل، طول ما الأدمن مفتوح.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={toggleSound} className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${sound ? "bg-emerald-600/20 text-emerald-200" : "bg-gray-800 text-gray-400"}`}>
            {sound ? <Bell size={16} /> : <BellOff size={16} />} {sound ? "التنبيه الصوتي شغال" : "التنبيه الصوتي مقفول"}
          </button>
          <button type="button" onClick={() => { unlockSupportCallAudio(); window.setTimeout(() => playNewCustomerChime("subscription"), 80); }} className="inline-flex items-center gap-2 rounded-xl bg-gray-800 px-3 py-2 text-sm text-gray-200">
            <Volume2 size={16} /> جرب الصوت
          </button>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl bg-gray-800 px-3 py-2 text-sm text-gray-200"><RefreshCw size={16} /> تحديث</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["سجلت جديد", signups.length, "text-pink-300"],
          ["لسه ماشتركتش", notYet, "text-amber-300"],
          ["اشتراك أول مرة", firstTime, "text-emerald-300"],
          ["إيراد الاشتراكات", money(revenue), "text-white"],
        ].map(([label, value, cls]) => (
          <div key={String(label)} className="rounded-2xl border border-gray-800 bg-gray-950 p-4">
            <div className="text-xs text-gray-400">{label}</div>
            <div className={`text-xl font-black ${cls}`}>{value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {([["today", "النهارده"], ["7", "آخر 7 أيام"], ["30", "آخر 30 يوم"]] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setRange(key)} className={`rounded-xl px-3 py-2 text-sm font-bold ${range === key ? "bg-pink-600 text-white" : "bg-gray-800 text-gray-300"}`}>{label}</button>
        ))}
        <span className="mx-1 h-6 w-px bg-gray-800" />
        <label className="flex items-center gap-1 text-xs text-gray-400">من
          <input type="date" value={fromDay} max={toDay} onChange={(e) => setFromDay(e.target.value)} className="rounded-xl border border-gray-700 bg-gray-900 px-2 py-1.5 text-sm text-white" />
        </label>
        <label className="flex items-center gap-1 text-xs text-gray-400">إلى
          <input type="date" value={toDay} min={fromDay} onChange={(e) => setToDay(e.target.value)} className="rounded-xl border border-gray-700 bg-gray-900 px-2 py-1.5 text-sm text-white" />
        </label>
        <button
          type="button"
          disabled={!fromDay || !toDay || fromDay > toDay}
          onClick={() => { setApplied({ from: fromDay, to: toDay }); setRange("custom"); }}
          className={`rounded-xl px-3 py-2 text-sm font-bold disabled:opacity-50 ${range === "custom" ? "bg-pink-600 text-white" : "bg-gray-800 text-gray-300"}`}
        >
          عرض الفترة
        </button>
        <span className="mx-1 h-6 w-px bg-gray-800" />
        {([["all", "الكل"], ["signups", "التسجيلات"], ["subs", "الاشتراكات"]] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setTab(key)} className={`rounded-xl px-3 py-2 text-sm font-bold ${tab === key ? "bg-white text-gray-900" : "bg-gray-800 text-gray-300"}`}>{label}</button>
        ))}
        <label className="relative mr-auto">
          <Search size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="اسم أو موبايل أو إيميل" className="w-64 rounded-xl border border-gray-700 bg-gray-900 py-2 pl-3 pr-9 text-sm text-white placeholder:text-gray-500 focus:border-pink-500 focus:outline-none" />
        </label>
      </div>

      {error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}

      <div className={`grid gap-4 ${tab === "all" ? "lg:grid-cols-2" : ""}`}>
        {tab !== "subs" ? (
          <section className="space-y-2">
            <h3 className="flex items-center gap-2 font-bold text-white"><UserPlus size={18} className="text-pink-300" /> سجلت جديد <span className="text-sm text-gray-500">({signups.length})</span></h3>
            {data && signups.length === 0 ? <div className="rounded-2xl border border-dashed border-gray-800 p-6 text-center text-sm text-gray-500">مفيش تسجيلات جديدة في الفترة دي.</div> : null}
            {signups.map((u) => (
              <div key={u.id} className={`rounded-2xl border p-4 ${isNew(u.at) ? "border-pink-500/40 bg-pink-500/5" : "border-gray-800 bg-gray-950"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <b className="text-white">{u.name || "بدون اسم"}</b>
                    {isNew(u.at) ? <span className="rounded-full bg-pink-600 px-2 py-0.5 text-[11px] font-bold text-white">جديد</span> : null}
                  </div>
                  <span className="text-xs text-gray-500">{when(u.at)}</span>
                </div>
                <div className="mt-1 text-xs">
                  {u.subscribed ? <span className="text-emerald-300">✓ اشتركت</span> : <span className="text-amber-300">لسه ماشتركتش — كلميها</span>}
                </div>
                {u.rights?.length ? (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {u.rights.map((r, i) => (
                      <span key={i} className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.state === "active" ? "bg-emerald-500/15 text-emerald-200" : "bg-amber-500/15 text-amber-200"}`}>
                        {r.kind}: {r.title} · {RIGHT_STATE[r.state]}
                      </span>
                    ))}
                  </div>
                ) : null}
                <Contact phone={u.phone} email={u.email} />
              </div>
            ))}
          </section>
        ) : null}

        {tab !== "signups" ? (
          <section className="space-y-2">
            <h3 className="flex items-center gap-2 font-bold text-white"><BadgeCheck size={18} className="text-emerald-300" /> اشتركت جديد <span className="text-sm text-gray-500">({subs.length})</span></h3>
            {data && subs.length === 0 ? <div className="rounded-2xl border border-dashed border-gray-800 p-6 text-center text-sm text-gray-500">مفيش اشتراكات جديدة في الفترة دي.</div> : null}
            {subs.map((s) => (
              <div key={s.id} className={`rounded-2xl border p-4 ${isNew(s.at) ? "border-emerald-500/40 bg-emerald-500/5" : "border-gray-800 bg-gray-950"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-white">{s.name || "بدون اسم"}</b>
                    {s.kind && s.kind !== "اشتراك" ? <span className="rounded-full bg-fuchsia-500/20 px-2 py-0.5 text-[11px] font-bold text-fuchsia-200">{s.kind}</span> : <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${s.renewal ? "bg-sky-500/20 text-sky-200" : "bg-emerald-500/20 text-emerald-200"}`}>{s.renewal ? "تجديد" : "أول اشتراك"}</span>}
                    {SUB_STATE[s.status] ? <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-200">{SUB_STATE[s.status]}</span> : null}
                    {isNew(s.at) ? <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">جديد</span> : null}
                  </div>
                  <span className="text-xs text-gray-500">{when(s.at)}</span>
                </div>
                <div className="mt-1 text-sm text-gray-300">
                  {s.plan ?? "اشتراك"}{s.offerTitle ? ` · ${s.offerTitle}` : ""} · <b className="text-white">{money(s.amount || 0)}</b>
                  {s.method ? <span className="text-gray-500"> · {METHOD[s.method] ?? s.method}</span> : null}
                </div>
                <div className="text-xs text-gray-500">
                  {s.sessions ? `${s.sessions} حصة · ` : ""}{s.endDate ? `لحد ${new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", day: "numeric", month: "short", year: "numeric" }).format(new Date(s.endDate))}` : "المدة بتبدأ لما تتفعّل"}
                </div>
                <Contact phone={s.phone} email={s.email} />
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}
