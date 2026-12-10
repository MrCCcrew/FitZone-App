"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminCard } from "./shared";

type Line = { key: string; label: string; amount: number; group: "price" | "discount" | "paid" | "cost" | "info"; note?: string; estimated?: boolean };
type Sale = {
  id: string;
  number?: string;
  customer: string;
  plan?: string;
  at: string | null;
  status: string;
  original: number;
  discounts: number;
  due: number;
  cashIn: number;
  nonCash: number;
  costs: number;
  net: number;
  lines: Line[];
  flags: string[];
};
type Block = {
  totals: { count: number; original: number; discounts: number; due: number; cashIn: number; nonCash: number; costs: number; net: number };
  byKind: Array<{ key: string; label: string; group: string; amount: number; count: number }>;
  byGroup: Array<{ key: string; count: number; original: number; cashIn: number; costs: number; net: number; avgNet: number; margin: number }>;
  rows: Sale[];
};
type Data = {
  subscriptions: Block;
  orders: Block;
  promotions: { signupBonus: { amount: number; count: number }; topupBonus: { amount: number; count: number }; storeGiftWallet: { amount: number; count: number } };
  outstanding: { referralBalance: number; generalWallet: number; points: number; pointsValue: number; giftsEarnedUnused: number; giftsDiscountValue: number; commissionsOpen: number };
  feeRules: string[];
};

const money = (n: number) => `${(Number(n) || 0).toLocaleString("ar-EG", { maximumFractionDigits: 2 })} ج`;
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("ar-EG", { timeZone: "Africa/Cairo", day: "numeric", month: "short", year: "numeric" }) : "—");
const CARD = "rounded-2xl border border-[rgba(255,188,219,0.14)] bg-white/[0.03] p-4";
const PAGE = 30;

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" | "warn" }) {
  const color = tone === "good" ? "text-emerald-300" : tone === "bad" ? "text-red-300" : tone === "warn" ? "text-amber-300" : "text-white";
  return (
    <div className={CARD}>
      <div className="text-xs text-[#d7aabd]">{label}</div>
      <div className={`mt-1 text-xl font-black ${color}`}>{value}</div>
      {sub ? <div className="mt-1 text-[11px] text-[#a07080]">{sub}</div> : null}
    </div>
  );
}

/** From the full price down to what is left, one step per line, with a bar for each. */
function Waterfall({ b }: { b: Block }) {
  const t = b.totals;
  const costs = b.byKind.filter((k) => k.group === "cost");
  const discounts = b.byKind.filter((k) => k.group === "discount");
  const max = Math.max(1, t.original, t.cashIn);
  const row = (label: string, amount: number, kind: "total" | "minus" | "result", note?: string) => (
    <div key={label} className="grid grid-cols-[minmax(0,1fr)_110px] items-center gap-3 py-1.5 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)_120px]">
      <div className={`text-sm ${kind === "minus" ? "pr-4 text-[#e8c5d4]" : "font-bold text-white"}`}>
        {kind === "minus" ? "− " : kind === "result" ? "= " : ""}
        {label}
        {note ? <div className="text-[11px] font-normal text-[#a07080]">{note}</div> : null}
      </div>
      <div className="hidden h-3 rounded-full bg-white/5 md:block">
        <div
          className={`h-3 rounded-full ${kind === "minus" ? "bg-red-400/60" : kind === "result" ? (amount < 0 ? "bg-red-500" : "bg-emerald-400/80") : "bg-pink-400/70"}`}
          style={{ width: `${Math.min(100, (Math.abs(amount) / max) * 100)}%` }}
        />
      </div>
      <div className={`text-left text-sm font-black ${kind === "minus" ? "text-red-300" : kind === "result" ? (amount < 0 ? "text-red-300" : "text-emerald-300") : "text-white"}`}>{money(amount)}</div>
    </div>
  );
  return (
    <div className={CARD}>
      <b className="text-white">من السعر الأصلي للصافي (إجمالي الفترة)</b>
      <div className="mt-3 divide-y divide-white/5">
        {row("السعر الأصلي", t.original, "total")}
        {discounts.map((d) => row(`${d.label} (${d.count})`, d.amount, "minus"))}
        {row("المطلوب من العملاء", t.due, "result")}
        {t.nonCash > 0 ? row("اتدفع برصيد مكافآت أو فيتزونات", t.nonCash, "minus", "مش فلوس جديدة — تكلفتها محسوبة وقت ما اتمنحت") : null}
        {b.byKind.filter((k) => k.group === "refund").map((k) => row(`${k.label} (${k.count})`, k.amount, "minus"))}
        {row("الفلوس اللي دخلت فعلاً", t.cashIn, "result")}
        {costs.map((c) => row(`${c.label} (${c.count})`, c.amount, "minus"))}
        {row("الصافي اللي فاضل لـ FitZone", t.net, "result")}
      </div>
    </div>
  );
}

function SaleRow({ s, kind }: { s: Sale; kind: "subscriptions" | "orders" }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-white/5 last:border-b-0">
      <button type="button" onClick={() => setOpen((o) => !o)} className="grid w-full grid-cols-[1fr_auto] items-center gap-2 px-3 py-2.5 text-right hover:bg-white/[0.03] md:grid-cols-[110px_minmax(0,1.2fr)_minmax(0,1.2fr)_100px_100px_110px_24px]">
        <span className="hidden text-xs text-[#a07080] md:block">{day(s.at)}</span>
        <span className="truncate text-sm font-bold text-white">
          {s.customer}
          {s.flags.length ? <span className="mr-1 text-amber-300" title={s.flags.join(" · ")}>⚠️</span> : null}
          <span className="block text-[11px] font-normal text-[#a07080] md:hidden">{day(s.at)} · {kind === "subscriptions" ? s.plan : s.number}</span>
        </span>
        <span className="hidden truncate text-xs text-[#d7aabd] md:block">{kind === "subscriptions" ? s.plan : s.number}</span>
        <span className="hidden text-left text-xs text-white md:block">{money(s.cashIn)}</span>
        <span className="hidden text-left text-xs text-red-300 md:block">{s.costs ? `− ${money(s.costs)}` : "—"}</span>
        <span className={`text-left text-sm font-black ${s.net < 0 ? "text-red-300" : "text-emerald-300"}`}>{money(s.net)}</span>
        <span className="hidden text-xs text-[#a07080] md:block">{open ? "▲" : "▼"}</span>
      </button>
      {open ? (
        <div className="space-y-1 bg-black/20 px-4 py-3">
          {s.lines.map((l, i) => (
            <div key={`${l.key}-${i}`} className="flex items-start justify-between gap-3 text-sm">
              <div className={l.group === "cost" || l.group === "discount" ? "pr-4 text-[#e8c5d4]" : l.key === "net" || l.key === "due" ? "font-bold text-white" : "text-[#d7aabd]"}>
                {l.group === "cost" || l.group === "discount" ? "− " : l.group === "paid" ? "💵 " : l.key === "net" || l.key === "due" ? "= " : ""}
                {l.label}
                {l.estimated ? <span className="mr-1 text-[10px] text-amber-300">(محسوبة بالنسبة)</span> : null}
                {l.note ? <div className="text-[11px] text-[#a07080]">{l.note}</div> : null}
              </div>
              {l.amount !== 0 || l.key === "net" ? (
                <span className={`shrink-0 font-bold ${l.amount < 0 ? "text-red-300" : l.key === "net" ? "text-emerald-300" : "text-white"}`}>{l.amount < 0 ? `− ${money(-l.amount)}` : money(l.amount)}</span>
              ) : null}
            </div>
          ))}
          {s.flags.map((f) => (
            <div key={f} className="text-xs text-amber-300">⚠️ {f}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function UnitEconomicsTab({ from, to }: { from: string; to: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [kind, setKind] = useState<"subscriptions" | "orders">("subscriptions");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"date" | "net">("date");
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const p = new URLSearchParams();
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      const res = await fetch(`/api/admin/accounting/unit-economics?${p}`, { cache: "no-store" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((out as { error?: string }).error || "تعذر تحميل التحليل");
      setData(out as Data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => {
    void load();
  }, [load]);

  const b = data?.[kind];
  const rows = useMemo(() => {
    if (!b) return [];
    const needle = q.trim().toLowerCase();
    const list = b.rows.filter((r) => !needle || `${r.customer} ${r.plan ?? ""} ${r.number ?? ""}`.toLowerCase().includes(needle));
    return sort === "net" ? [...list].sort((a, c) => a.net - c.net) : list;
  }, [b, q, sort]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages);

  if (loading && !data) return <AdminCard><div className="py-12 text-center text-sm text-[#d7aabd]">جاري حساب كل عملية…</div></AdminCard>;
  if (error) return <AdminCard><div className="text-sm text-red-300">{error}</div></AdminCard>;
  if (!data || !b) return null;
  const t = b.totals;
  const o = data.outstanding;
  const pr = data.promotions;

  return (
    <div className="space-y-4">
      <AdminCard>
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["subscriptions", `الاشتراكات (${data.subscriptions.totals.count})`],
              ["orders", `طلبات المتجر (${data.orders.totals.count})`],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" onClick={() => { setKind(k); setPage(1); }} className={`rounded-xl px-4 py-2 text-sm font-bold ${kind === k ? "bg-[#E91E63] text-white" : "bg-white/5 text-[#d7aabd] hover:bg-white/10"}`}>
              {label}
            </button>
          ))}
          <button type="button" onClick={() => void load()} disabled={loading} className="mr-auto rounded-xl border border-white/10 px-3 py-1.5 text-xs font-bold text-[#d7aabd] hover:text-white disabled:opacity-50">
            {loading ? "جاري التحديث…" : "تحديث"}
          </button>
        </div>
        <details className="mt-3 text-xs leading-6 text-[#d7aabd]">
          <summary className="cursor-pointer font-bold text-white">إزاي بنحسب الصافي؟</summary>
          <ul className="mt-2 list-disc space-y-1 pr-5">
            <li>{kind === "subscriptions" ? "كل اشتراك اتفعّل في الفترة" : "كل طلب متجر اتعمل في الفترة (ماعدا الملغي والمش مدفوع)"}، من سعره الأصلي لحد اللي فاضل لـ FitZone.</li>
            <li>الخصومات: العروض والأكواد{kind === "orders" ? " وخصم لعبة الهدايا والحملة" : ""}. الأرقام من سجلات الموقع نفسها.</li>
            <li>الفلوس اللي دخلت فعلاً = أونلاين/كاش + رصيد المحفظة اللي العميلة شحنته بنفسها.</li>
            <li>رصيد مكافآت الإحالة والفيتزونات تكلفتهم بتتحسب <b>مرة واحدة</b> على العملية اللي اتمنحوا بسببها. لما العميلة تدفع بيهم بعدين بيظهروا «مش فلوس جديدة» ومش بيتحسبوا تاني.</li>
            <li>التكاليف: كل العمولات المسجلة على العملية (شركاء، مديرين، مناديب، موظفين، مدربين، تغذية، تسويق، عروض الصحاب)، نصيب المدرب، مكافأة الإحالة، رصيد هدية، فيتزونات اتمنحت، {kind === "orders" ? "تكلفة البضاعة والهدايا، أجرة المندوب، الضريبة، " : ""}ورسوم الدفع من «قواعد العمولات»{data.feeRules.length ? ` (${data.feeRules.join(" + ")})` : ""}.</li>
            <li>العمولات الملغية مش بتتحسب. المرتبات الثابتة والإيجار والمصاريف العامة مش داخلة هنا (دي في حسابات الجيم).</li>
          </ul>
        </details>
      </AdminCard>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Kpi label={kind === "subscriptions" ? "عدد الاشتراكات" : "عدد الطلبات"} value={t.count.toLocaleString("ar-EG")} />
        <Kpi label="السعر الأصلي" value={money(t.original)} />
        <Kpi label="الخصومات" value={money(t.discounts)} tone="warn" sub={t.original ? `${Math.round((t.discounts / t.original) * 100)}% من السعر الأصلي` : undefined} />
        <Kpi label="اللي دخل فعلاً" value={money(t.cashIn)} sub={t.nonCash ? `+ ${money(t.nonCash)} برصيد مكافآت` : undefined} />
        <Kpi label="التكاليف" value={money(t.costs)} tone="bad" sub={t.cashIn ? `${Math.round((t.costs / t.cashIn) * 100)}% من اللي دخل` : undefined} />
        <Kpi label="الصافي" value={money(t.net)} tone={t.net < 0 ? "bad" : "good"} sub={t.count ? `متوسط ${money(t.net / t.count)} لكل ${kind === "subscriptions" ? "اشتراك" : "طلب"}` : undefined} />
      </div>

      <Waterfall b={b} />

      {kind === "subscriptions" && b.byGroup.length ? (
        <div className={CARD}>
          <b className="text-white">حسب الباقة</b>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-xs text-[#a07080]">
                <tr>
                  <th className="p-2 text-right">الباقة / العرض</th>
                  <th className="p-2 text-right">العدد</th>
                  <th className="p-2 text-right">اللي دخل</th>
                  <th className="p-2 text-right">التكاليف</th>
                  <th className="p-2 text-right">الصافي</th>
                  <th className="p-2 text-right">متوسط الصافي</th>
                  <th className="p-2 text-right">من اللي دخل</th>
                </tr>
              </thead>
              <tbody>
                {b.byGroup.map((g) => (
                  <tr key={g.key} className="border-t border-white/5 text-[#e8c5d4]">
                    <td className="p-2 font-bold text-white">{g.key}</td>
                    <td className="p-2">{g.count}</td>
                    <td className="p-2">{money(g.cashIn)}</td>
                    <td className="p-2 text-red-300">{g.costs ? `− ${money(g.costs)}` : "—"}</td>
                    <td className={`p-2 font-black ${g.net < 0 ? "text-red-300" : "text-emerald-300"}`}>{money(g.net)}</td>
                    <td className="p-2">{money(g.avgNet)}</td>
                    <td className="p-2">{g.cashIn ? `${g.margin}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <div className={CARD}>
          <b className="text-white">مكافآت في الفترة مش مربوطة بعملية واحدة</b>
          <div className="mt-2 space-y-1.5 text-sm text-[#e8c5d4]">
            <div className="flex justify-between"><span>مكافأة أول تسجيل من لينك إحالة ({pr.signupBonus.count})</span><b className="text-red-300">− {money(pr.signupBonus.amount)}</b></div>
            <div className="flex justify-between"><span>بونص شحن المحفظة ({pr.topupBonus.count})</span><b className="text-red-300">− {money(pr.topupBonus.amount)}</b></div>
            <div className="flex justify-between"><span>رصيد هدايا حملة المتجر ({pr.storeGiftWallet.count})</span><b className="text-red-300">− {money(pr.storeGiftWallet.amount)}</b></div>
          </div>
          <p className="mt-2 text-[11px] text-[#a07080]">ده رصيد اتمنح، وبيتصرف بس لما العميلة تستخدمه.</p>
        </div>
        <div className={CARD}>
          <b className="text-white">وعود لسه ما اتصرفتش (دلوقتي)</b>
          <div className="mt-2 space-y-1.5 text-sm text-[#e8c5d4]">
            <div className="flex justify-between"><span>رصيد مكافآت إحالة عند العملاء</span><b>{money(o.referralBalance)}</b></div>
            <div className="flex justify-between"><span>فيتزونات عند العملاء ({o.points.toLocaleString("ar-EG")})</span><b>{money(o.pointsValue)}</b></div>
            <div className="flex justify-between"><span>هدايا متجر مكسوبة ولسه ما اتستخدمتش</span><b>{o.giftsEarnedUnused}{o.giftsDiscountValue ? ` · خصم ${money(o.giftsDiscountValue)}` : ""}</b></div>
            <div className="flex justify-between"><span>عمولات مستحقة لسه ما اتصرفتش</span><b>{money(o.commissionsOpen)}</b></div>
            <div className="flex justify-between text-[#a07080]"><span>رصيد محافظ شحنه العملاء بنفسهم</span><span>{money(o.generalWallet)}</span></div>
          </div>
          <p className="mt-2 text-[11px] text-[#a07080]">رصيد المحافظ اللي العملاء شحنوه فلوس دخلت فعلاً، بس لسه عليك خدمة قصادها.</p>
        </div>
      </div>

      <div className={CARD}>
        <div className="flex flex-wrap items-center gap-2">
          <b className="text-white">{kind === "subscriptions" ? "كل اشتراك لوحده" : "كل طلب لوحده"}</b>
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={kind === "subscriptions" ? "دوّر باسم العميلة أو الباقة" : "دوّر باسم العميلة أو رقم الطلب"} className="mr-auto min-w-[200px] rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white placeholder:text-[#a07080]" />
          <select value={sort} onChange={(e) => setSort(e.target.value as "date" | "net")} className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white [&_option]:bg-[#2a0f1b]">
            <option value="date">الأحدث فوق</option>
            <option value="net">الأقل صافي فوق</option>
          </select>
        </div>
        <div className="mt-3 hidden grid-cols-[110px_minmax(0,1.2fr)_minmax(0,1.2fr)_100px_100px_110px_24px] gap-2 px-3 text-[11px] text-[#a07080] md:grid">
          <span>التاريخ</span><span>العميلة</span><span>{kind === "subscriptions" ? "الباقة" : "الطلب"}</span><span className="text-left">اللي دخل</span><span className="text-left">التكاليف</span><span className="text-left">الصافي</span><span />
        </div>
        <div className="mt-1 overflow-hidden rounded-xl border border-white/5">
          {rows.slice((at - 1) * PAGE, at * PAGE).map((s) => <SaleRow key={s.id} s={s} kind={kind} />)}
          {rows.length === 0 ? <div className="p-6 text-center text-sm text-[#a07080]">مفيش {kind === "subscriptions" ? "اشتراكات" : "طلبات"} في الفترة دي.</div> : null}
        </div>
        {pages > 1 ? (
          <div className="mt-3 flex items-center justify-center gap-2 text-xs text-[#d7aabd]">
            <button type="button" disabled={at <= 1} onClick={() => setPage(at - 1)} className="rounded-lg bg-white/5 px-3 py-1.5 disabled:opacity-40">السابق</button>
            <span>صفحة {at} من {pages}</span>
            <button type="button" disabled={at >= pages} onClick={() => setPage(at + 1)} className="rounded-lg bg-white/5 px-3 py-1.5 disabled:opacity-40">التالي</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
