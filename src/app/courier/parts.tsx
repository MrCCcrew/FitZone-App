"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Banknote, Bike, Camera, ChevronLeft, ChevronRight, Globe, Home, LogOut, MapPin, MessageCircle, Navigation,
  Package, Phone, PhoneCall, ReceiptText, User, Wallet,
} from "lucide-react";
import { cairoToday, formatters, makeT, tMaybe, type Lang, type T } from "./i18n";

// ── Data ─────────────────────────────────────────────────────────────────────
export type Pickup = { name: string; phone: string | null; address: string | null; link: string | null };
export type CourierOrder = {
  id: string;
  ref: string;
  status: string;
  pickedUp: boolean;
  cashToCollect: number;
  fee: number | null;
  pieces: number;
  items: string[];
  pickups: Pickup[];
  shopsReady: boolean;
  /** Stopped by the shop/office: don't go. */
  blocked?: string | null;
  /** Cancelled while he had the goods: bring them back. */
  mustReturn?: boolean;
  customer: { name: string; phone: string | null; address: string | null; link: string | null; pinned: boolean; appCall?: boolean } | null;
  codeTriesLeft: number;
};
export type ReturnPickup = {
  id: string;
  number: string;
  pickedUp: boolean;
  fee: number;
  items: string[];
  customer: { name: string; phone: string | null; address: string | null; link: string | null };
  deliverTo: { name: string; link: string | null };
};
export type State = {
  courier: {
    name: string; online: boolean; cashLimit: number; hasLocation: boolean;
    phone?: string; photoUrl?: string | null; vehicle?: string | null; since?: string; nationalIdEnd?: string | null;
  };
  office?: { phone: string | null; feePerDelivery: number };
  call?: { id: string; status: string; direction?: string; from: string | null } | null;
  offer: { id: string; distanceKm: number | null; secondsLeft: number; order: CourierOrder } | null;
  orders: CourierOrder[];
  returnPickups?: ReturnPickup[];
  wallet: { cashInHand: number; feesOnCash: number; toHandOver: number; deliveredToday: number; earnedToday: number };
};
type HistoryOrder = {
  id: string; ref: string; status: string; assignedAt: string | null; pickedUpAt: string | null; deliveredAt: string | null;
  cod: boolean; total: number; collected: number | null; cashStatus: string | null; fee: number | null; pieces: number;
  shops: string[]; customer: string | null; address: string | null;
};
type History = {
  from: string; to: string;
  summary: { delivered: number; earned: number; collected: number; handedOver: number; feesKept: number; notDelivered: number };
  orders: HistoryOrder[];
  remittances: { id: string; number: string; date: string; gross: number; fees: number; net: number; confirmed: boolean; orders: number }[];
};

export async function call<R>(url: string, body?: unknown): Promise<{ ok: boolean; status: number; data: R & { error?: string } }> {
  try {
    const res = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json", "X-FZ-Courier-App": "1" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as R & { error?: string };
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: {} as R & { error?: string } };
  }
}

export const useText = (lang: Lang) => ({ t: makeT(lang), f: formatters(lang) });

// ── Building blocks ──────────────────────────────────────────────────────────
export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <section className={`rounded-3xl border border-pink-100 bg-white p-4 shadow-[0_8px_26px_rgba(176,16,90,.08)] ${className}`}>{children}</section>
);

function Stat({ icon, label, value, tone = "text-[#2a0a1c]" }: { icon: ReactNode; label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-[#fff5f9] p-3">
      <div className="flex items-center gap-1.5 text-xs text-[#7a5a6a]">{icon}{label}</div>
      <div className={`mt-1 text-xl font-black ${tone}`}>{value}</div>
    </div>
  );
}

export function Avatar({ url, name, size = 48 }: { url?: string | null; name: string; size?: number }) {
  const letter = name.trim().charAt(0) || "؟";
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover ring-2 ring-pink-500/60" style={{ width: size, height: size }} />
  ) : (
    <div className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-pink-500 to-fuchsia-700 font-black text-white ring-2 ring-pink-300" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {letter}
    </div>
  );
}

const Alert = ({ children, tone = "amber", onClick }: { children: ReactNode; tone?: "amber" | "red"; onClick?: () => void }) => {
  const cls = tone === "red" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900";
  return onClick ? (
    <button type="button" onClick={onClick} className={`w-full rounded-2xl p-3 text-start text-sm ${cls}`}>{children}</button>
  ) : (
    <div className={`rounded-2xl p-3 text-sm ${cls}`}>{children}</div>
  );
};

// ── Login ────────────────────────────────────────────────────────────────────
export function Login({ lang, onDone, onLang }: { lang: Lang; onDone: () => void; onLang: (l: Lang) => void }) {
  const { t } = useText(lang);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setMsg(null);
    const r = await call("/api/courier/auth/send", { phone });
    setBusy(false);
    if (!r.ok) return setMsg(r.data.error ?? t("genericError"));
    setSent(true);
    setMsg(t("codeSent"));
  };
  const verify = async () => {
    setBusy(true);
    setMsg(null);
    const r = await call("/api/courier/auth/verify", { phone, code });
    setBusy(false);
    if (!r.ok) return setMsg(r.data.error ?? t("genericError"));
    onDone();
  };
  return (
    <div className="mx-auto flex min-h-[90vh] max-w-sm flex-col justify-center gap-4 p-6">
      <button type="button" onClick={() => onLang(lang === "ar" ? "en" : "ar")} className="self-end rounded-full bg-pink-50 px-3 py-1.5 text-xs text-[#4a2a3c]">
        <Globe size={13} className="me-1 inline" />{lang === "ar" ? "English" : "عربي"}
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/logo-white.webp" alt="FIT ZONE" className="mx-auto h-20 w-auto" />
      <h1 className="text-center text-2xl font-black text-[#2a0a1c]">{t("appTitle")}</h1>
      <input className="rounded-2xl border border-pink-200 bg-white px-4 py-4 text-center text-lg text-[#2a0a1c]" dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={sent} />
      {sent ? (
        <input className="rounded-2xl border border-pink-200 bg-white px-4 py-4 text-center text-2xl tracking-[0.4em] text-[#2a0a1c]" dir="ltr" inputMode="numeric" autoComplete="one-time-code" placeholder={t("codePlaceholder")} value={code} onChange={(e) => setCode(e.target.value)} />
      ) : null}
      <button type="button" disabled={busy} onClick={() => void (sent ? verify() : send())} className="rounded-2xl bg-pink-600 py-4 text-lg font-black text-white disabled:opacity-50">
        {busy ? "..." : sent ? t("enter") : t("sendCode")}
      </button>
      {sent ? <button type="button" className="text-sm text-gray-500 underline" onClick={() => { setSent(false); setCode(""); }}>{t("changeNumber")}</button> : null}
      {msg ? <div className="rounded-xl bg-white p-3 text-center text-sm text-gray-700">{msg}</div> : null}
    </div>
  );
}

// ── Bottom navigation ────────────────────────────────────────────────────────
export type Tab = "home" | "orders" | "wallet" | "profile";
export function BottomNav({ tab, setTab, lang, badge }: { tab: Tab; setTab: (t: Tab) => void; lang: Lang; badge: number }) {
  const { t } = useText(lang);
  const items: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: "home", label: t("tabHome"), icon: <Home size={22} /> },
    { id: "orders", label: t("tabOrders"), icon: <ReceiptText size={22} /> },
    { id: "wallet", label: t("tabWallet"), icon: <Wallet size={22} /> },
    { id: "profile", label: t("tabProfile"), icon: <User size={22} /> },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-pink-100 bg-white/95 backdrop-blur" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="mx-auto grid max-w-md grid-cols-4">
        {items.map((it) => (
          <button key={it.id} type="button" onClick={() => setTab(it.id)} className={`relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-bold ${tab === it.id ? "text-pink-600" : "text-[#7a5a6a]"}`}>
            {it.icon}
            {it.label}
            {it.id === "home" && badge > 0 ? <span className="absolute top-1.5 rounded-full bg-pink-600 px-1.5 text-[10px] text-white" style={{ insetInlineStart: "55%" }}>{badge}</span> : null}
          </button>
        ))}
      </div>
    </nav>
  );
}

// ── Home ─────────────────────────────────────────────────────────────────────
function PickupList({ pickups, t }: { pickups: Pickup[]; t: T }) {
  return (
    <div className="space-y-2">
      {pickups.map((p, i) => (
        <div key={i} className="rounded-2xl bg-[#fff5f9] p-3">
          <div className="flex items-center gap-2 font-bold text-[#2a0a1c]"><Package size={16} className="text-pink-700" />{p.name}</div>
          {p.address ? <div className="mt-0.5 text-sm text-[#7a5a6a]">{p.address}</div> : null}
          <div className="mt-2 flex flex-wrap gap-2">
            {p.link ? <a href={p.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white"><Navigation size={15} />{t("openRoute")}</a> : null}
            {p.phone ? <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1.5 rounded-xl bg-pink-50 px-4 py-2 text-sm font-bold text-[#2a0a1c]"><Phone size={15} />{t("call")}</a> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

const PROBLEM_KINDS = ["shop_missing", "shop_closed", "customer_no_answer", "customer_refused", "wrong_address", "other"] as const;

/** Pick what went wrong (one tap) and optionally add a line; goes straight to the office. */
function ProblemPicker({ t, pickedUp, busy, onSend }: { t: T; pickedUp: boolean; busy: boolean; onSend: (kind: string, reason: string) => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<string>("");
  const [reason, setReason] = useState("");
  const kinds = PROBLEM_KINDS.filter((k) => (pickedUp ? !k.startsWith("shop_") : true));
  if (!open) {
    return (
      <button type="button" disabled={busy} className="text-sm text-red-700 underline" onClick={() => setOpen(true)}>
        {t("problem")}
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-2xl border border-red-200 bg-red-50 p-3">
      <div className="text-sm font-bold text-red-800">{t("problemTitle")}</div>
      <div className="grid grid-cols-1 gap-2">
        {kinds.map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-xl px-3 py-2.5 text-start text-sm font-bold ${kind === k ? "bg-red-500 text-white" : "bg-[#fff5f9] text-[#3b1a2c]"}`}>
            {t(`pk_${k}` as never)}
          </button>
        ))}
      </div>
      <input className="w-full rounded-xl border border-pink-200 bg-pink-50 px-3 py-2 text-sm text-[#2a0a1c]" placeholder={t("problemDetails")} value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex gap-2">
        <button type="button" disabled={busy || !kind || (kind === "other" && !reason.trim())} onClick={() => { onSend(kind, reason); setOpen(false); setKind(""); setReason(""); }} className="flex-1 rounded-xl bg-red-500 py-3 font-black text-white disabled:opacity-50">
          {t("sendToOffice")}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-xl bg-pink-50 px-4 py-3 text-sm text-[#4a2a3c]">{t("close")}</button>
      </div>
    </div>
  );
}

function OrderCard({ order, act, lang }: { order: CourierOrder; act: (id: string, body: Record<string, unknown>) => Promise<string | null>; lang: Lang }) {
  const { t, f } = useText(lang);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    const error = await act(order.id, body);
    setBusy(false);
    if (error) setMsg(error);
    return error;
  };
  if (order.mustReturn) {
    return (
      <Card className="space-y-3 border-2 border-red-400 bg-red-50">
        <div className="flex items-center justify-between">
          <b className="font-mono text-[#2a0a1c]">#{order.ref}</b>
          <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-800">{t("status_cancelled")}</span>
        </div>
        <div className="text-sm font-bold text-red-800">{t("cancelledReturn")}</div>
        <div className="text-sm text-[#5b3a4c]">{order.items.join(" · ")}</div>
        <PickupList pickups={order.pickups} t={t} />
        <button type="button" disabled={busy} onClick={() => { if (confirm(t("confirmGoodsBack"))) void run({ action: "goods_back" }); }} className="w-full rounded-2xl bg-red-500 py-4 text-lg font-black text-white disabled:opacity-50">
          {t("goodsBack")}
        </button>
        {msg ? <div className="rounded-xl bg-pink-50 p-3 text-sm text-[#3b1a2c]">{msg}</div> : null}
      </Card>
    );
  }
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <b className="font-mono text-[#2a0a1c]">#{order.ref}</b>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${order.pickedUp ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
          {order.pickedUp ? t("goingToCustomer") : t("goingToPickup")}
        </span>
      </div>
      <div className="text-sm text-[#5b3a4c]">{order.items.join(" · ")}</div>
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="rounded-xl bg-amber-50 px-3 py-1.5 font-bold text-amber-700">{order.cashToCollect > 0 ? t("collect", { amount: f.money(order.cashToCollect) }) : t("paidNoCollect")}</span>
        {order.fee != null ? <span className="rounded-xl bg-pink-50 px-3 py-1.5 text-[#3b1a2c]">{t("yourFee", { amount: f.money(order.fee) })}</span> : null}
      </div>
      {!order.pickedUp ? (
        <>
          {order.blocked ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
              <div className="font-black text-amber-800">{t("stoppedTitle")}</div>
              <div className="mt-1 text-sm text-amber-800">{order.blocked}</div>
              <div className="mt-1 text-xs text-amber-700">{t("stoppedHint")}</div>
            </div>
          ) : null}
          <PickupList pickups={order.pickups} t={t} />
          {!order.blocked && !order.shopsReady ? <div className="text-xs text-amber-700">{t("shopPreparing")}</div> : null}
          {!order.blocked ? (
            <button type="button" disabled={busy} onClick={() => { if (confirm(t("confirmPickedUp"))) void run({ action: "picked_up" }); }} className="w-full rounded-2xl bg-pink-600 py-4 text-lg font-black text-white disabled:opacity-50">
              {t("pickedUp")}
            </button>
          ) : null}
        </>
      ) : (
        <>
          {order.customer ? (
            <div className="rounded-2xl bg-[#fff5f9] p-3">
              <div className="flex items-center gap-2 font-bold text-[#2a0a1c]"><MapPin size={16} className="text-pink-700" />{order.customer.name}</div>
              {order.customer.address ? <div className="mt-0.5 text-sm text-[#7a5a6a]">{order.customer.address}</div> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                {order.customer.link ? <a href={order.customer.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white"><Navigation size={15} />{order.customer.pinned ? t("openRoute") : t("searchAddress")}</a> : null}
                {order.customer.phone ? <a href={`tel:${order.customer.phone}`} className="inline-flex items-center gap-1.5 rounded-xl bg-pink-50 px-4 py-2 text-sm font-bold text-[#2a0a1c]"><Phone size={15} />{t("callCustomer")}</a> : null}
                {order.customer.appCall ? (
                  <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("fz-call-customer", { detail: { orderId: order.id, name: order.customer!.name, phone: order.customer!.phone } }))} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white"><PhoneCall size={15} />{t("callCustomerApp")}</button>
                ) : null}
              </div>
            </div>
          ) : null}
          <div className="space-y-2 rounded-2xl bg-[#fff5f9] p-3">
            <div className="text-sm text-[#5b3a4c]">{t("askCode")}</div>
            <input className="w-full rounded-2xl border border-pink-200 bg-pink-50 px-4 py-3 text-center text-2xl tracking-[0.5em] text-[#2a0a1c]" dir="ltr" inputMode="numeric" maxLength={4} placeholder="----" value={code} onChange={(e) => setCode(e.target.value)} />
            <button type="button" disabled={busy || code.trim().length < 4} onClick={() => void run({ action: "delivered", code })} className="w-full rounded-2xl bg-emerald-600 py-4 text-lg font-black text-white disabled:opacity-50">
              {order.cashToCollect > 0 ? t("deliveredCollected", { amount: f.money(order.cashToCollect) }) : t("delivered")}
            </button>
          </div>
        </>
      )}
      <ProblemPicker t={t} pickedUp={order.pickedUp} busy={busy} onSend={(kind, reason) => void run({ action: "problem", kind, reason }).then((e) => { if (!e) setMsg(t("problemSent")); })} />
      {msg ? <div className="rounded-xl bg-pink-50 p-3 text-sm text-[#3b1a2c]">{msg}</div> : null}
    </Card>
  );
}

/** A return he collects from the customer and brings to the gym. */
function ReturnCard({ ret, act, lang }: { ret: ReturnPickup; act: (id: string, body: Record<string, unknown>) => Promise<string | null>; lang: Lang }) {
  const { t, f } = useText(lang);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    const error = await act(ret.id, { ...body, returnId: ret.id });
    setBusy(false);
    if (error) setMsg(error);
    return error;
  };
  return (
    <Card className="space-y-3 border border-sky-300">
      <div className="flex items-center justify-between">
        <b className="font-mono text-[#2a0a1c]">↩️ {ret.number}</b>
        {ret.fee > 0 ? <span className="rounded-xl bg-pink-50 px-3 py-1 text-xs text-[#3b1a2c]">{t("yourFee", { amount: f.money(ret.fee) })}</span> : null}
      </div>
      <div className="text-sm text-[#5b3a4c]">{ret.items.join(" · ")}</div>
      {!ret.pickedUp ? (
        <>
          <div className="rounded-2xl bg-[#fff5f9] p-3">
            <div className="text-xs text-[#7a5a6a]">{t("returnFrom")}</div>
            <div className="flex items-center gap-2 font-bold text-[#2a0a1c]"><MapPin size={16} className="text-pink-700" />{ret.customer.name}</div>
            {ret.customer.address ? <div className="mt-0.5 text-sm text-[#7a5a6a]">{ret.customer.address}</div> : null}
            <div className="mt-2 flex flex-wrap gap-2">
              {ret.customer.link ? <a href={ret.customer.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white"><Navigation size={15} />{t("openRoute")}</a> : null}
              {ret.customer.phone ? <a href={`tel:${ret.customer.phone}`} className="inline-flex items-center gap-1.5 rounded-xl bg-pink-50 px-4 py-2 text-sm font-bold text-[#2a0a1c]"><Phone size={15} />{t("callCustomer")}</a> : null}
            </div>
          </div>
          <button type="button" disabled={busy} onClick={() => { if (confirm(t("confirmCollectedReturn"))) void run({ action: "collected" }); }} className="w-full rounded-2xl bg-sky-600 py-4 text-lg font-black text-white disabled:opacity-50">
            {t("collectedReturn")}
          </button>
        </>
      ) : (
        <div className="rounded-2xl bg-[#fff5f9] p-3 text-sm text-[#3b1a2c]">
          <div className="text-xs text-[#7a5a6a]">{t("returnTo")}</div>
          <div className="font-bold">{ret.deliverTo.name}</div>
          <div className="mt-1 text-xs text-[#7a5a6a]">{t("returnCollectedNote")}</div>
          {ret.deliverTo.link ? <a href={ret.deliverTo.link} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white"><Navigation size={15} />{t("openRoute")}</a> : null}
        </div>
      )}
      <button type="button" disabled={busy} className="text-sm text-red-700 underline" onClick={() => { const r = prompt(t("problemPrompt")); if (r) void run({ action: "problem", reason: r }).then((e) => { if (!e) setMsg(t("problemSent")); }); }}>
        {t("returnProblem")}
      </button>
      {msg ? <div className="rounded-xl bg-pink-50 p-3 text-sm text-[#3b1a2c]">{msg}</div> : null}
    </Card>
  );
}

export function HomeTab(props: {
  lang: Lang; state: State; offerLeft: number; isApp: boolean; error: string | null; geoError: string | null; pushWarning: string | null;
  toggleOnline: () => void; answerOffer: (a: "accept" | "decline") => void; act: (id: string, body: Record<string, unknown>) => Promise<string | null>;
  openGeoSettings: () => void; busyToggle: boolean;
}) {
  const { lang, state, offerLeft, isApp } = props;
  const { t, f } = useText(lang);
  const { courier, offer, orders, wallet } = state;
  const online = courier.online;
  const used = courier.cashLimit > 0 ? Math.min(100, Math.round((wallet.cashInHand / courier.cashLimit) * 100)) : 0;
  return (
    <div className="space-y-4">
      {/* Availability switch: a big card with a real on/off switch (green and moving while he is available). */}
      <button
        type="button"
        role="switch"
        aria-checked={online}
        disabled={props.busyToggle}
        onClick={props.toggleOnline}
        className={`relative w-full overflow-hidden rounded-3xl border p-4 text-start transition disabled:opacity-70 ${online ? "border-emerald-200 bg-gradient-to-l from-emerald-50 to-white shadow-[0_10px_30px_rgba(16,150,90,.18)]" : "border-pink-100 bg-white shadow-[0_8px_26px_rgba(176,16,90,.08)]"}`}
      >
        <div className="flex items-center gap-3">
          <span className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${online ? "bg-emerald-500 text-white" : "bg-pink-50 text-pink-600"}`}>
            <Bike size={26} />
            {online ? <span className="absolute -top-1 -end-1 h-3.5 w-3.5 animate-ping rounded-full bg-emerald-400" /> : null}
          </span>
          <div className="min-w-0">
            <div className={`text-lg font-black ${online ? "text-emerald-700" : "text-[#2a0a1c]"}`}>{online ? t("onlineOn") : t("onlineOff")}</div>
            <div className="text-xs text-[#7a5a6a]">{props.busyToggle ? "…" : online ? t("tapToStop") : t("tapToStart")}</div>
          </div>
          <span aria-hidden className={`ms-auto flex h-9 w-16 shrink-0 items-center rounded-full p-1 transition-colors duration-300 ${online ? "bg-emerald-500" : "bg-[#e9d6df]"}`}>
            <span className={`h-7 w-7 rounded-full bg-white shadow-md transition-transform duration-300 ${online ? "translate-x-7 rtl:-translate-x-7" : "translate-x-0"}`} />
          </span>
        </div>
      </button>
      {online ? <div className="text-center text-xs text-[#7a5a6a]">{isApp ? t("keepOpenApp") : t("keepOpenWeb")}</div> : null}
      {props.geoError ? <Alert tone="red" onClick={props.openGeoSettings}>{props.geoError}</Alert> : null}
      {props.pushWarning ? <Alert>{props.pushWarning}</Alert> : null}
      {online && !props.geoError && !courier.hasLocation ? <Alert>{t("noLocationYet")}</Alert> : null}
      {props.error ? <Alert tone="red">{props.error}</Alert> : null}

      {offer && offerLeft > 0 ? (
        <Card className="space-y-3 border-2 border-pink-500 bg-pink-50">
          <div className="flex items-center justify-between">
            <b className="text-lg">{t("newOrder")}</b>
            <span className="rounded-full bg-pink-600 px-3 py-1 font-mono text-lg font-black text-white">{offerLeft}</span>
          </div>
          {offer.distanceKm != null ? <div className="text-sm text-[#4a2a3c]">{t("distanceAbout", { km: f.num(offer.distanceKm) })}</div> : null}
          <div className="space-y-1 text-sm">
            {offer.order.pickups.map((p, i) => <div key={i} className="flex items-center gap-1.5"><Package size={14} className="text-pink-700" />{p.name}</div>)}
            <div>{t("pieces", { n: f.num(offer.order.pieces) })} · {offer.order.cashToCollect > 0 ? t("collectAmount", { amount: f.money(offer.order.cashToCollect) }) : t("paid")}{offer.order.fee != null ? ` · ${t("yourFee", { amount: f.money(offer.order.fee) })}` : ""}</div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={() => props.answerOffer("accept")} className="col-span-2 rounded-2xl bg-emerald-600 py-4 text-lg font-black text-white">{t("accept")}</button>
            <button type="button" onClick={() => props.answerOffer("decline")} className="rounded-2xl bg-pink-50 py-4 font-bold">{t("decline")}</button>
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="mb-3 text-sm font-bold text-[#5b3a4c]">{t("today")}</div>
        <div className="grid grid-cols-2 gap-2">
          <Stat icon={<Package size={13} />} label={t("deliveredToday")} value={`${f.num(wallet.deliveredToday)} ${t("ordersUnit")}`} />
          <Stat icon={<Banknote size={13} />} label={t("earnedToday")} value={f.money(wallet.earnedToday)} tone="text-emerald-700" />
          <Stat icon={<Wallet size={13} />} label={t("cashInHand")} value={f.money(wallet.cashInHand)} tone="text-amber-700" />
          <Stat icon={<ReceiptText size={13} />} label={t("toHandOver")} value={f.money(wallet.toHandOver)} />
        </div>
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-pink-100">
            <div className={`h-full rounded-full ${used >= 80 ? "bg-red-500 text-white" : "bg-pink-500 text-white"}`} style={{ width: `${used}%` }} />
          </div>
          <div className="mt-1 text-xs text-[#7a5a6a]">{f.num(used)}% {t("cashLimitBar", { limit: f.money(courier.cashLimit) })}</div>
          {used >= 80 ? <div className="mt-1 text-xs text-red-700">{t("cashLimitNear")}</div> : null}
        </div>
      </Card>

      <div className="space-y-3">
        {orders.length > 0 ? <div className="px-1 text-sm font-bold text-[#5b3a4c]">{t("activeOrders")} ({f.num(orders.length)})</div> : null}
        {orders.map((o) => <OrderCard key={`${o.id}-${o.pickedUp}-${o.mustReturn ? "r" : ""}`} order={o} act={props.act} lang={lang} />)}
        {(state.returnPickups ?? []).length > 0 ? <div className="px-1 pt-2 text-sm font-bold text-[#5b3a4c]">{t("returnsTitle")} ({f.num((state.returnPickups ?? []).length)})</div> : null}
        {(state.returnPickups ?? []).map((r) => <ReturnCard key={`${r.id}-${r.pickedUp}`} ret={r} act={props.act} lang={lang} />)}
        {orders.length === 0 && (state.returnPickups ?? []).length === 0 && !(offer && offerLeft > 0) ? (
          <div className="rounded-3xl bg-white p-6 text-center text-sm text-[#7a5a6a]">{online ? t("waiting") : t("noOrdersNow")}</div>
        ) : null}
      </div>
    </div>
  );
}

// ── Date filter + history ────────────────────────────────────────────────────
type Range = { from: string; to: string };
function monthStart() {
  const today = cairoToday();
  return `${today.slice(0, 8)}01`;
}

function DateFilter({ lang, value, onChange }: { lang: Lang; value: Range; onChange: (r: Range) => void }) {
  const { t } = useText(lang);
  const today = cairoToday();
  const presets: { key: string; label: string; range: Range }[] = [
    { key: "today", label: t("periodToday"), range: { from: today, to: today } },
    { key: "7", label: t("period7"), range: { from: cairoToday(-6), to: today } },
    { key: "month", label: t("periodMonth"), range: { from: monthStart(), to: today } },
    { key: "30", label: t("period30"), range: { from: cairoToday(-29), to: today } },
  ];
  const activePreset = presets.find((p) => p.range.from === value.from && p.range.to === value.to)?.key ?? "custom";
  const [custom, setCustom] = useState(activePreset === "custom");
  const [draft, setDraft] = useState<Range>(value);
  return (
    <div className="space-y-2">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {presets.map((p) => (
          <button key={p.key} type="button" onClick={() => { setCustom(false); onChange(p.range); }} className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold ${!custom && activePreset === p.key ? "bg-pink-600 text-white" : "bg-pink-50 text-[#5b3a4c]"}`}>{p.label}</button>
        ))}
        <button type="button" onClick={() => { setCustom(true); setDraft(value); }} className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold ${custom ? "bg-pink-600 text-white" : "bg-pink-50 text-[#5b3a4c]"}`}>{t("periodCustom")}</button>
      </div>
      {custom ? (
        <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-white p-3">
          <label className="text-xs text-[#7a5a6a]">{t("from")}<input type="date" max={today} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} className="mt-1 block rounded-xl bg-pink-50 px-3 py-2 text-sm text-[#2a0a1c] [color-scheme:dark]" /></label>
          <label className="text-xs text-[#7a5a6a]">{t("to")}<input type="date" max={today} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} className="mt-1 block rounded-xl bg-pink-50 px-3 py-2 text-sm text-[#2a0a1c] [color-scheme:dark]" /></label>
          <button type="button" disabled={!draft.from || !draft.to} onClick={() => onChange(draft.from <= draft.to ? draft : { from: draft.to, to: draft.from })} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-bold disabled:opacity-50 text-white">{t("apply")}</button>
        </div>
      ) : null}
    </div>
  );
}

function useHistory(range: Range, refreshKey: number) {
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState(false);
  const key = `${range.from}|${range.to}|${refreshKey}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    const r = await call<History>(`/api/courier/history?from=${range.from}&to=${range.to}`);
    if (mine !== seq.current) return;
    setLoadedKey(key);
    if (r.ok) { setData(r.data); setError(false); } else setError(true);
  }, [range.from, range.to, key]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  return { data, error, loading: loadedKey !== key };
}

const STATUS_TONE: Record<string, string> = {
  delivered: "bg-emerald-50 text-emerald-700",
  in_transit: "bg-sky-500/20 text-sky-700",
  cancelled: "bg-red-50 text-red-700",
  returned: "bg-red-50 text-red-700",
  refunded: "bg-red-50 text-red-700",
  failed: "bg-red-50 text-red-700",
  rejected: "bg-red-50 text-red-700",
};

export function OrdersTab({ lang, refreshKey }: { lang: Lang; refreshKey: number }) {
  const { t, f } = useText(lang);
  const [range, setRange] = useState<Range>({ from: cairoToday(-6), to: cairoToday() });
  const { data, error, loading } = useHistory(range, refreshKey);
  const [open, setOpen] = useState<string | null>(null);
  const Chevron = lang === "ar" ? ChevronLeft : ChevronRight;
  return (
    <div className="space-y-4">
      <DateFilter lang={lang} value={range} onChange={setRange} />
      {data ? (
        <div className="grid grid-cols-3 gap-2">
          <Stat icon={<Package size={13} />} label={t("deliveredCount")} value={f.num(data.summary.delivered)} tone="text-emerald-700" />
          <Stat icon={<Package size={13} />} label={t("notDelivered")} value={f.num(data.summary.notDelivered)} tone="text-red-700" />
          <Stat icon={<Banknote size={13} />} label={t("earned")} value={f.money(data.summary.earned)} />
        </div>
      ) : null}
      {error ? <Alert tone="red">{t("noServer")}</Alert> : null}
      {loading && !data ? <div className="p-6 text-center text-sm text-[#7a5a6a]">{t("loading")}</div> : null}
      <div className={`space-y-2 ${loading ? "opacity-60" : ""}`}>
        {data && data.orders.length === 0 ? <div className="rounded-3xl bg-white p-6 text-center text-sm text-[#7a5a6a]">{t("noOrdersPeriod")}</div> : null}
        {data?.orders.map((o) => (
          <Card key={o.id} className="!p-0">
            <button type="button" onClick={() => setOpen(open === o.id ? null : o.id)} className="flex w-full items-center gap-3 p-4 text-start">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <b className="font-mono text-sm">#{o.ref}</b>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_TONE[o.status] ?? "bg-amber-50 text-amber-700"}`}>{tMaybe(t, `status_${o.status}`, o.status)}</span>
                </div>
                <div className="mt-1 truncate text-xs text-[#7a5a6a]">{f.dateTime(o.deliveredAt ?? o.assignedAt)}{o.shops.length ? ` · ${o.shops.join("، ")}` : ""}</div>
              </div>
              <div className="text-end">
                <div className="text-sm font-black text-emerald-700">{o.fee != null ? f.money(o.fee) : "—"}</div>
                {o.cod ? <div className="text-[11px] text-amber-700">{f.money(o.collected ?? o.total)}</div> : <div className="text-[11px] text-[#9a7a8a]">{t("paid")}</div>}
              </div>
              <Chevron size={16} className={`text-[#b09aa6] transition ${open === o.id ? "rotate-90" : ""}`} />
            </button>
            {open === o.id ? (
              <div className="space-y-1 border-t border-pink-100 px-4 py-3 text-xs text-[#5b3a4c]">
                {o.customer ? <div>👤 {o.customer}</div> : null}
                {o.address ? <div>📍 {o.address}</div> : null}
                <div>📦 {t("pieces", { n: f.num(o.pieces) })}</div>
                <div>{t("assigned")}: {f.dateTime(o.assignedAt)}</div>
                {o.deliveredAt ? <div>{t("deliveredAt")}: {f.dateTime(o.deliveredAt)}</div> : null}
                {o.cod && o.cashStatus ? <div>💵 {tMaybe(t, `cashStatus_${o.cashStatus}`, o.cashStatus)}</div> : null}
              </div>
            ) : null}
          </Card>
        ))}
      </div>
    </div>
  );
}

export function WalletTab({ lang, state, refreshKey }: { lang: Lang; state: State; refreshKey: number }) {
  const { t, f } = useText(lang);
  const [range, setRange] = useState<Range>({ from: monthStart(), to: cairoToday() });
  const { data, error, loading } = useHistory(range, refreshKey);
  const w = state.wallet;
  return (
    <div className="space-y-4">
      <Card className="bg-gradient-to-br from-pink-100 to-fuchsia-50">
        <div className="text-xs text-[#5b3a4c]">{t("walletNow")}</div>
        <div className="mt-1 text-3xl font-black text-amber-800">{f.money(w.cashInHand)}</div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Stat icon={<Banknote size={13} />} label={t("feesInCash")} value={f.money(w.feesOnCash)} tone="text-emerald-700" />
          <Stat icon={<ReceiptText size={13} />} label={t("toHandOver")} value={f.money(w.toHandOver)} />
        </div>
        <div className="mt-3 text-xs text-[#7a5a6a]">{t("handOverHint")}</div>
      </Card>

      <DateFilter lang={lang} value={range} onChange={setRange} />
      {error ? <Alert tone="red">{t("noServer")}</Alert> : null}
      {data ? (
        <div className={`grid grid-cols-2 gap-2 ${loading ? "opacity-60" : ""}`}>
          <Stat icon={<Banknote size={13} />} label={t("earned")} value={f.money(data.summary.earned)} tone="text-emerald-700" />
          <Stat icon={<Wallet size={13} />} label={t("collected")} value={f.money(data.summary.collected)} tone="text-amber-700" />
          <Stat icon={<ReceiptText size={13} />} label={t("handedOver")} value={f.money(data.summary.handedOver)} />
          <Stat icon={<Package size={13} />} label={t("deliveredCount")} value={`${f.num(data.summary.delivered)} ${t("ordersUnit")}`} />
        </div>
      ) : loading ? <div className="p-6 text-center text-sm text-[#7a5a6a]">{t("loading")}</div> : null}

      <div className="px-1 text-sm font-bold text-[#5b3a4c]">{t("handovers")}</div>
      {data && data.remittances.length === 0 ? <div className="rounded-3xl bg-white p-6 text-center text-sm text-[#7a5a6a]">{t("noHandovers")}</div> : null}
      {data?.remittances.map((r) => (
        <Card key={r.id} className="space-y-2">
          <div className="flex items-center justify-between">
            <b className="font-mono text-sm">{r.number}</b>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.confirmed ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{r.confirmed ? t("confirmed") : t("draft")}</span>
          </div>
          <div className="text-xs text-[#7a5a6a]">{f.date(r.date)} · {t("handoverOrders", { n: f.num(r.orders) })}</div>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-xl bg-[#fff5f9] p-2"><div className="text-[#7a5a6a]">{t("gross")}</div><div className="font-bold">{f.money(r.gross)}</div></div>
            <div className="rounded-xl bg-[#fff5f9] p-2"><div className="text-[#7a5a6a]">{t("fees")}</div><div className="font-bold text-emerald-700">{f.money(r.fees)}</div></div>
            <div className="rounded-xl bg-[#fff5f9] p-2"><div className="text-[#7a5a6a]">{t("net")}</div><div className="font-bold">{f.money(r.net)}</div></div>
          </div>
        </Card>
      ))}
    </div>
  );
}

// ── Profile + settings ───────────────────────────────────────────────────────
/** Shrinks a picture on the phone before sending (max 800px JPEG) so uploads are small and fast. */
async function shrinkPicture(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const scale = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const waLink = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits.startsWith("0") ? `2${digits}` : digits}`;
};

export function ProfileTab({ lang, state, onLang, onLogout, onChanged }: { lang: Lang; state: State; onLang: (l: Lang) => void; onLogout: () => void; onChanged: () => void }) {
  const { t, f } = useText(lang);
  const c = state.courier;
  const office = state.office?.phone ?? null;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setMsg(null);
    try {
      const image = await shrinkPicture(file);
      const r = await call("/api/courier/photo", { image });
      setMsg(r.ok ? t("photoSaved") : r.data.error ?? t("genericError"));
      if (r.ok) onChanged();
    } catch {
      setMsg(t("photoBad"));
    } finally {
      setBusy(false);
    }
  };
  const row = (label: string, value: ReactNode) => (
    <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <span className="text-[#7a5a6a]">{label}</span>
      <span className="font-bold text-[#2a0a1c]">{value}</span>
    </div>
  );
  return (
    <div className="space-y-4">
      <Card className="flex flex-col items-center gap-3 text-center">
        <Avatar url={c.photoUrl} name={c.name} size={96} />
        <div className="text-xl font-black">{c.name}</div>
        <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-pink-50 px-4 py-2 text-xs font-bold ${busy ? "opacity-50" : ""}`}>
          <Camera size={14} />{busy ? "..." : c.photoUrl ? t("changePhoto") : t("addPhoto")}
          <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {msg ? <div className="text-xs text-[#5b3a4c]">{msg}</div> : null}
      </Card>

      <Card className="divide-y divide-pink-100 !py-1">
        {c.phone ? row(t("phone"), <span dir="ltr">{c.phone}</span>) : null}
        {c.vehicle ? row(t("vehicle"), tMaybe(t, `vehicle_${c.vehicle}`, c.vehicle)) : null}
        {c.nationalIdEnd ? row(t("nationalId"), <span dir="ltr">•••• {c.nationalIdEnd}</span>) : null}
        {c.since ? row(t("since"), f.date(c.since)) : null}
        <div className="py-2.5 text-xs text-[#9a7a8a]">{t("editByOffice")}</div>
      </Card>

      <Card className="space-y-2">
        {office ? (
          <>
            <div className="text-sm font-bold text-[#5b3a4c]">{t("callOffice")}</div>
            {/* In the app first (rings on the store dashboard); a normal phone call if nobody answers. */}
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("fz-call-office"))} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3.5 font-black text-white"><Phone size={18} />{t("callOfficeApp")}</button>
            <div className="grid grid-cols-2 gap-2">
              <a href={`tel:${office}`} className="flex items-center justify-center gap-2 rounded-2xl bg-pink-50 py-3.5 font-bold"><Phone size={18} />{t("callOfficePhone")}</a>
              <a href={waLink(office)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-2xl bg-pink-50 py-3.5 font-bold"><MessageCircle size={18} />{t("whatsappOffice")}</a>
            </div>
          </>
        ) : (
          <>
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("fz-call-office"))} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3.5 font-black text-white"><Phone size={18} />{t("callOfficeApp")}</button>
            <div className="text-center text-xs text-[#9a7a8a]">{t("noOfficePhone")}</div>
          </>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="text-sm font-bold text-[#5b3a4c]">{t("settings")}</div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm"><Globe size={16} />{t("language")}</span>
          <div className="flex rounded-full bg-pink-50 p-1 text-xs font-bold">
            {(["ar", "en"] as const).map((l) => (
              <button key={l} type="button" onClick={() => onLang(l)} className={`rounded-full px-4 py-1.5 ${lang === l ? "bg-pink-600 text-white" : "text-[#7a5a6a]"}`}>{l === "ar" ? "عربي" : "English"}</button>
            ))}
          </div>
        </div>
        <button type="button" onClick={onLogout} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-red-50 py-3 text-sm font-bold text-red-700"><LogOut size={16} />{t("logout")}</button>
      </Card>
    </div>
  );
}
