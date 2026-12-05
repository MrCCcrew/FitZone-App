"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, CheckCircle2, ListChecks } from "lucide-react";

/**
 * «المهام»: what is waiting for the signed-in staff member, by his permissions —
 * each queue says who handles it and opens the right tab; alerts can be closed once handled.
 * «استرداد الطلبات الملغية»: cancelled orders that were already paid, and their refunds.
 */

type Alert = { id: string; kind: string; severity: string; title: string; body: string | null; orderId: string | null; createdAt: string };
type Queue = { key: string; label: string; count: number; tab: string; who: string };

const card = "rounded-2xl border border-gray-800 bg-gray-950 p-4";
const btn = "rounded-xl px-3 py-2 text-sm font-bold disabled:opacity-50";
const time = (at: string) => new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(at));
const money = (n: number | null | undefined) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(Number(n ?? 0))} ج.م`;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "حصل خطأ");
  return data as T;
}

/** Who does what in the store cycle (shown once at the top, so every staff member knows his part). */
const ROLES = [
  { who: "موظف الطلبات", what: "يكلّم العميلة ويأكد طلبات الدفع عند الاستلام، ويلغي الطلب لو اتفقوا.", perm: "orders" },
  { who: "مسؤول المحلات", what: "يتابع رد المحل على كل طلب: يأكد نيابة عنه بالتليفون، أو يبعته تاني، أو يلغي نصيبه.", perm: "store-ops" },
  { who: "مسؤول التوصيل", what: "يتابع الطلبات الجاهزة: يبعتها لمندوب، يشيل المندوب المتأخر، ويتابع مشاكل المناديب والبضاعة الراجعة.", perm: "orders" },
  { who: "مسؤول المرتجعات", what: "يوافق أو يرفض الإرجاع، يحدد مين يجيب المرتجع (مندوب أو العميلة تسلّمه)، يستلمه ويرجّع الفلوس.", perm: "store-ops-returns" },
  { who: "المحاسب", what: "يستلم فلوس الدفع عند الاستلام من المناديب، يسوّي مع المحلات، ويرجّع فلوس الطلبات الملغية المدفوعة.", perm: "store-ops-finance" },
];

export function StoreTasks({ openTab, allowed }: { openTab: (tab: string) => void; allowed: string[] }) {
  const [data, setData] = useState<{ alerts: Alert[]; queues: Queue[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await api("/api/admin/store-ops/alerts"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);
  const close = async (id: string) => {
    try {
      await api("/api/admin/store-ops/alerts", { method: "POST", body: JSON.stringify({ id }) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const tabFor = (a: Alert) =>
    a.kind.startsWith("return") ? "returns" : a.kind === "refund_needed" ? "refunds" : a.kind.startsWith("shop_") ? "orders" : a.kind === "confirm_late" ? "confirm" : "dispatch";
  const busyQueues = (data?.queues ?? []).filter((q) => q.count > 0);
  return (
    <div className="space-y-4">
      {error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}
      <div className={card}>
        <div className="mb-3 flex items-center gap-2 font-bold text-white"><ListChecks size={18} /> شغلك دلوقتي</div>
        {data && busyQueues.length === 0 ? <div className="text-sm text-emerald-300">مفيش حاجة مستنياك. 👌</div> : null}
        <div className="grid gap-2 md:grid-cols-2">
          {busyQueues.map((q) => (
            <button key={q.key} type="button" onClick={() => openTab(q.tab)} className="flex items-center justify-between gap-3 rounded-xl bg-gray-900 p-3 text-start hover:bg-gray-800">
              <div>
                <div className="text-sm font-bold text-white">{q.label}</div>
                <div className="text-xs text-gray-400">{q.who}</div>
              </div>
              <span className="rounded-full bg-pink-600 px-3 py-1 text-sm font-black text-white">{q.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className={card}>
        <div className="mb-3 flex items-center gap-2 font-bold text-white"><BellRing size={18} /> تنبيهات ({data?.alerts.length ?? 0})</div>
        {data && data.alerts.length === 0 ? <div className="text-sm text-gray-400">مفيش تنبيهات مفتوحة.</div> : null}
        <div className="space-y-2">
          {data?.alerts.map((a) => (
            <div key={a.id} className={`rounded-xl border p-3 ${a.severity === "urgent" ? "border-red-500/40 bg-red-500/10" : a.severity === "info" ? "border-gray-800 bg-gray-900" : "border-amber-500/30 bg-amber-500/10"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="font-bold text-white">{a.title}</div>
                <span className="text-xs text-gray-400">{time(a.createdAt)}</span>
              </div>
              {a.body ? <div className="mt-1 text-sm text-gray-300">{a.body}</div> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => openTab(tabFor(a))}>افتح</button>
                <button type="button" className={`${btn} bg-emerald-600/20 text-emerald-200`} onClick={() => void close(a.id)}><CheckCircle2 size={14} className="inline" /> اتعامل معاه</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <details className={card}>
        <summary className="cursor-pointer text-sm font-bold text-white">مين بيعمل إيه في دورة المتجر؟</summary>
        <div className="mt-3 space-y-2 text-sm">
          {ROLES.map((r) => (
            <div key={r.who} className={`rounded-xl p-3 ${allowed.includes(r.perm) ? "bg-pink-600/10 text-white" : "bg-gray-900 text-gray-400"}`}>
              <b>{r.who}</b>{allowed.includes(r.perm) ? " (من صلاحياتك)" : ""}: {r.what}
            </div>
          ))}
          <div className="rounded-xl bg-gray-900 p-3 text-gray-300">
            <b>الترتيب:</b> العميلة تطلب ← موظف الطلبات يأكد (لو دفع عند الاستلام) ← المحل يأكد إن المنتج موجود ← يتعرض على أقرب مندوب ← المندوب يستلم ← يسلّم بكود العميلة ← المحاسب يستلم الفلوس ويسوّي مع المحل. المندوب مش بيتبعتله الطلب غير لما المحل يأكد.
          </div>
        </div>
      </details>
    </div>
  );
}

type RefundRow = {
  id: string; orderNumber: string; customer: string; phone: string | null; hasAccount: boolean; total: number;
  paidOnline: number; paidWallet: number; cancelledAt: string | null; refundStatus: string | null;
  refundMethod: string | null; refundAmount: number | null; refundedAt: string | null; refundReference: string | null;
};
const METHOD: Record<string, string> = { paymob: "Paymob (نفس الكارت/المحفظة)", wallet: "محفظة الموقع", cash: "كاش", none: "من غير استرداد" };

export function CancelledRefunds() {
  const [view, setView] = useState<"open" | "done">("open");
  const [data, setData] = useState<{ refunds: RefundRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await api(`/api/admin/store-ops/refunds${view === "done" ? "?status=done" : ""}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [view]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  const refund = async (row: RefundRow, method: string) => {
    const what =
      method === "paymob"
        ? `هيترجع ${money(row.paidOnline)} لكارت/محفظة العميلة عن طريق Paymob${row.paidWallet > 0 ? ` و${money(row.paidWallet)} لمحفظة الموقع` : ""}. لازم يكون فيه رصيد كفاية في Paymob. متأكد؟`
        : method === "wallet"
          ? `هيترجع ${money(row.paidOnline + row.paidWallet)} على محفظة العميلة في الموقع. متأكد؟`
          : method === "cash"
            ? `هتسجّل إنك سلّمت العميلة ${money(row.paidOnline + row.paidWallet)} كاش. متأكد؟`
            : "مفيش فلوس هترجع (مثلاً اتفقت معاها على بديل). متأكد؟";
    if (!confirm(what)) return;
    const note = method === "none" || method === "cash" ? prompt("ملاحظة (اختياري)") ?? "" : "";
    setBusy(row.id);
    try {
      setError(null);
      await api("/api/admin/store-ops/refunds", { method: "POST", body: JSON.stringify({ orderId: row.id, method, note }) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {([["open", "مستنية استرداد"], ["done", "اتستردت"]] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setView(key)} className={`${btn} ${view === key ? "bg-pink-600 text-white" : "bg-gray-800 text-gray-300"}`}>{label}</button>
        ))}
      </div>
      <p className="text-xs text-gray-500">الطلبات اللي اتلغت بعد ما العميلة دفعت (أونلاين أو من محفظة الموقع). الفيتزونات بترجعلها لوحدها.</p>
      {error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}
      {data?.refunds.length === 0 ? <div className={card + " text-sm text-gray-400"}>مفيش طلبات هنا.</div> : null}
      {data?.refunds.map((r) => (
        <div key={r.id} className={card + " space-y-2 text-sm text-gray-300"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <b className="font-mono text-white">{r.orderNumber}</b>
              <span>{r.customer}</span>
              {r.phone ? <span dir="ltr" className="text-gray-400">{r.phone}</span> : null}
            </div>
            <span className="text-xs text-gray-500">{r.cancelledAt ? `اتلغى ${time(r.cancelledAt)}` : ""}</span>
          </div>
          <div>
            مدفوع: {r.paidOnline > 0 ? <b className="text-white">Paymob {money(r.paidOnline)}</b> : null}
            {r.paidOnline > 0 && r.paidWallet > 0 ? " + " : null}
            {r.paidWallet > 0 ? <b className="text-white">محفظة {money(r.paidWallet)}</b> : null}
          </div>
          {r.refundStatus === "needed" || r.refundStatus === "processing" ? (
            <div className="flex flex-wrap gap-2">
              {r.paidOnline > 0 ? <button type="button" disabled={busy === r.id} className={`${btn} bg-pink-600 text-white`} onClick={() => void refund(r, "paymob")}>رجّع على Paymob</button> : null}
              {r.hasAccount ? <button type="button" disabled={busy === r.id} className={`${btn} bg-sky-600/20 text-sky-200`} onClick={() => void refund(r, "wallet")}>رجّع على محفظة الموقع</button> : null}
              <button type="button" disabled={busy === r.id} className={`${btn} bg-gray-800 text-gray-200`} onClick={() => void refund(r, "cash")}>سلّمتها كاش</button>
              <button type="button" disabled={busy === r.id} className={`${btn} bg-gray-800 text-gray-400`} onClick={() => void refund(r, "none")}>من غير استرداد</button>
              {r.refundStatus === "processing" ? <span className="self-center text-xs text-amber-300">جاري التنفيذ...</span> : null}
            </div>
          ) : (
            <div className="text-emerald-300">
              {r.refundStatus === "none" ? "اتقفل من غير استرداد" : `اتسترد ${money(r.refundAmount)} — ${METHOD[r.refundMethod ?? ""] ?? r.refundMethod}`}
              {r.refundReference ? <span className="text-xs text-gray-400"> · Paymob {r.refundReference}</span> : null}
              {r.refundedAt ? <span className="text-xs text-gray-400"> · {time(r.refundedAt)}</span> : null}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
