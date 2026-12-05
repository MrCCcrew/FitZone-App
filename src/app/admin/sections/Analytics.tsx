"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Area, AreaChart, Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, ArrowDownRight, ArrowUpRight, Download, Flame, Globe2, Laptop, MapPin, Monitor, Radio, Smartphone, Sparkles, Tablet, Target, Users } from "lucide-react";
import { analyticsDisplayNumber, analyticsQuery, analyticsSectionErrorLabels, loadAdminAnalytics, normalizeAnalyticsFilters, resolveAdminAnalyticsLoad, type AnalyticsFilters } from "@/lib/analytics/admin-client";
import { AdminCard, AdminEmptyState, AdminSectionShell } from "./shared";

type Overview = {
  traffic: {
    visitors: number;
    sessions: number;
    pageViews: number;
    bounceRate: number;
    averageSessionDuration: number;
  };
  business: {
    checkoutStarted: number;
    paymentSucceeded: number;
    membershipActivated: number;
  };
  aiCoach: {
    opens: number;
    uniqueVisitorsOpened: number;
    messages: number;
    uniqueVisitorsMessaged: number;
    responses: number;
    errors: number;
    responseSuccessRate: number;
    voice: {
      available: boolean;
      sessionsStarted: number;
      sessionsConnected: number;
      uniqueUsers: number;
      sessionsFinalized: number;
      totalBillableSeconds: number;
      averageBillableSeconds: number;
      connectionRate: number;
      terminationReasons: {
        reason: string;
        count: number;
      }[];
    };
  };
  revenue: {
    successfulPaymentValue: number | null;
    averageSuccessfulPaymentValue: number | null;
    currencyBreakdown: {
      currency: string;
      value: number;
      payments: number;
      averageValue: number;
    }[];
  };
};
type TrafficBreakdown = {
  name: string;
  visitors: number;
};

type Traffic = {
  daily: {
    date: string;
    visitors: number;
    sessions: number;
    pageViews: number;
    averageDuration: number;
    bounceRate: number;
  }[];
  topPages: {
    path: string;
    views: number;
    uniqueVisitors: number;
    averageDuration: number;
    exits: number;
  }[];
  landingPages: { path: string; count: number }[];
  exitPages: { path: string; count: number }[];
  topReferrers: { referrer: string; count: number }[];
  deviceBreakdown: TrafficBreakdown[];
  browserBreakdown: TrafficBreakdown[];
  platformBreakdown?: TrafficBreakdown[];
  countryBreakdown: TrafficBreakdown[];
};
type Events = { totalsByEventName: { eventName: string; count: number }[]; topEntities: { entityType: string | null; entityName: string | null; count: number; successfulValue: number }[]; paymentMethodBreakdown: { paymentMethodType: string; count: number }[]; failureCategoryBreakdown: { failureCategory: string; count: number }[] };
type Conversions = { definition: string; membershipFunnel: { views: number; checkoutStarted: number; paymentSucceeded: number; membershipActivated: number; viewToCheckoutRate: number; checkoutToPaymentRate: number; paymentToActivationRate: number }; storeFunnel: { checkoutStarted: number; paymentSucceeded: number; totalRate: number }; storeOrders?: { placed: number; confirmed: number; delivered: number; cancelled: number } };

const dateInput = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
const today = () => dateInput(new Date());
const daysAgo = (days: number) => dateInput(new Date(Date.now() - days * 86400000));
const initialFilters = (): AnalyticsFilters => {
  if (typeof window === "undefined") return { from: daysAgo(29), to: today(), timezone: "Africa/Cairo" };
  const params = new URLSearchParams(window.location.search);
  return normalizeAnalyticsFilters({ from: params.get("from") ?? daysAgo(29), to: params.get("to") ?? today(), timezone: params.get("timezone") ?? "Africa/Cairo", source: params.get("source") ?? undefined });
};
const count = (value: number) => value.toLocaleString("ar-EG");
const duration = (value: number) => `${Math.floor(value / 60)} د ${Math.round(value % 60)} ث`;
const rate = (value: number) => `${Number.isFinite(value) ? Math.min(value, 100).toFixed(2).replace(/\.00$/, "") : "0"}%`;

const eventLabel = (eventName: string) => ({
  subscription_viewed: "مشاهدة الاشتراك",
  package_viewed: "مشاهدة الباقة",
  offer_viewed: "مشاهدة العرض",
  checkout_started: "بدء الدفع",
  payment_succeeded: "الدفع الناجح",
  payment_failed: "فشل الدفع",
  membership_activated: "تفعيل العضوية",
  ai_coach_open: "فتح AI Coach",
  ai_coach_message: "رسالة إلى AI Coach",
  ai_coach_response: "رد AI Coach",
  ai_coach_error: "خطأ AI Coach",
}[eventName] ?? eventName);

const entityTypeLabel = (entityType: string | null) => ({
  subscription: "اشتراك",
  package: "باقة",
  offer: "عرض",
  order: "طلب متجر",
  ai_coach: "AI Coach",
}[entityType ?? ""] ?? "—");

const paymentMethodLabel = (paymentMethod: string) => ({
  card: "بطاقة",
  wallet: "محفظة",
  bnpl: "اشترِ الآن وادفع لاحقًا",
  cash: "نقدًا",
  unknown: "غير معروف",
}[paymentMethod] ?? paymentMethod);

const voiceTerminationLabel = (reason: string) => ({
  user_ended: "إنهاء بواسطة المستخدم",
  quota_exhausted: "انتهاء الرصيد الصوتي",
  max_duration: "الحد الأقصى للمدة",
  expired: "انتهاء الجلسة",
  heartbeat_timeout: "انقطاع الاتصال",
  connection_failed: "فشل الاتصال",
  authorization_failed: "فشل التحقق",
  cleanup: "تنظيف تلقائي",
  active: "ما زالت نشطة",
}[reason] ?? reason);

const failureCategoryLabel = (category: string) => ({
  cancelled: "ملغي",
  expired: "منتهي",
  unknown: "غير معروف",
}[category] ?? category);


type Insights = {
  live: Live;
  channels: { channel: string; sessions: number; visitors: number; bounceRate: number; averageDuration: number }[];
  campaigns: { source: string; medium: string; campaign: string; sessions: number }[];
  cities: { city: string; count: number }[];
  newVsReturning: { new: number; returning: number };
  heatmap: number[][];
  daily: { date: string; signups: number; activations: number; revenue: number; sessions: number }[];
  revenueByPurpose: { membership: number; order: number };
  comparison: {
    previousFrom: string;
    previousTo: string;
    current: Record<"sessions" | "pageViews" | "visitors" | "signups" | "activations" | "revenue" | "payments", number>;
    previous: Record<"sessions" | "pageViews" | "visitors" | "signups" | "activations" | "revenue" | "payments", number>;
    change: Record<"sessions" | "pageViews" | "visitors" | "signups" | "activations" | "revenue" | "payments", number | null>;
    conversion: { current: number; previous: number };
  };
};
type Live = { visitors: number; pages: { path: string; visitors: number }[]; devices: { name: string; count: number }[]; at: string };

const PINK = "#ff4f93";
const PALETTE = ["#ff4f93", "#f8b94d", "#8b5cf6", "#22d3ee", "#34d399", "#fb7185", "#a78bfa", "#fbbf24", "#94a3b8"];
const CHANNEL: Record<string, { label: string; color: string }> = {
  facebook: { label: "فيسبوك", color: "#3b82f6" },
  instagram: { label: "إنستجرام", color: "#ec4899" },
  whatsapp: { label: "واتساب", color: "#22c55e" },
  google: { label: "جوجل", color: "#f59e0b" },
  tiktok: { label: "تيك توك", color: "#e5e7eb" },
  youtube: { label: "يوتيوب", color: "#ef4444" },
  direct: { label: "دخول مباشر", color: "#a78bfa" },
  internal: { label: "من داخل الموقع", color: "#64748b" },
  other: { label: "مواقع تانية", color: "#94a3b8" },
};
const DAYS = ["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "ص" : "م"}`;
const money = (n: number) => `${Math.round(n).toLocaleString("ar-EG")} ج.م`;
const shortDate = (d: string) => { const [, m, day] = d.split("-"); return `${Number(day)}/${Number(m)}`; };
/** "mobile|iOS" → iPhone with a phone icon, "desktop|Windows" → laptop/computer with a laptop icon, etc. */
function platformInfo(key: string): { label: string; icon: React.ReactNode; color: string } {
  const [device, os] = key.split("|");
  const phone = (c: string) => <Smartphone size={18} style={{ color: c }} />;
  if (device === "mobile") {
    if (os === "iOS") return { label: "آيفون", icon: phone("#e5e7eb"), color: "#e5e7eb" };
    if (os === "Android") return { label: "موبايل أندرويد", icon: phone("#34d399"), color: "#34d399" };
    return { label: "موبايل", icon: phone("#f8b94d"), color: "#f8b94d" };
  }
  if (device === "tablet") {
    const c = os === "iOS" ? "#e5e7eb" : "#a78bfa";
    return { label: os === "iOS" ? "آيباد" : os === "Android" ? "تابلت أندرويد" : "تابلت", icon: <Tablet size={18} style={{ color: c }} />, color: c };
  }
  if (device === "desktop") {
    const c = "#22d3ee";
    const label = os === "Windows" ? "لابتوب / كمبيوتر (ويندوز)" : os === "macOS" ? "ماك بوك / ماك" : os === "Linux" ? "لابتوب / كمبيوتر (لينكس)" : "لابتوب / كمبيوتر";
    return { label, icon: <Laptop size={18} style={{ color: c }} />, color: c };
  }
  return { label: "غير معروف", icon: <Monitor size={18} className="text-gray-400" />, color: "#94a3b8" };
}

function PlatformList({ rows }: { rows: TrafficBreakdown[] }) {
  const total = rows.reduce((a, r) => a + r.visitors, 0);
  if (!rows.length) return <AdminEmptyState title="لا توجد بيانات" description="لا توجد بيانات ضمن الفترة المختارة." />;
  return (
    <ul className="mt-4 space-y-2">
      {rows.map((r) => {
        const info = platformInfo(r.name);
        const share = total ? Math.round((r.visitors / total) * 100) : 0;
        return (
          <li key={r.name} className="relative overflow-hidden rounded-xl bg-white/5 px-3 py-2 text-sm">
            <div className="absolute inset-y-0 right-0 rounded-xl opacity-20" style={{ width: `${share}%`, background: info.color }} />
            <div className="relative flex items-center gap-3">
              {info.icon}
              <span className="flex-1 truncate text-[#fff4f8]">{info.label}</span>
              <span className="shrink-0 font-bold text-white">{r.visitors.toLocaleString("ar-EG")}</span>
              <span className="w-10 shrink-0 text-left text-xs text-[#d7aabd]">{share.toLocaleString("ar-EG")}%</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const deviceLabel = (name: string) => ({ mobile: "موبايل", desktop: "كمبيوتر", tablet: "تابلت", Unknown: "غير معروف", unknown: "غير معروف" }[name] ?? name);


const PAGE_NAMES: Record<string, string> = {
  home: "الرئيسية", memberships: "الاشتراكات", schedule: "الجدول", shop: "المتجر", productDetail: "صفحة منتج", cart: "السلة",
  checkout: "الدفع", trainers: "المدربات", blog: "المدونة", about: "عن النادي", contact: "تواصل معانا", classes: "الكلاسات",
  partners: "شركاء التعاقدات", offers: "العروض", nutrition: "التغذية", gallery: "المعرض", faq: "الأسئلة الشائعة",
};
const ACCOUNT_TABS: Record<string, string> = {
  profile: "الملف الشخصي", membership: "اشتراكي", bookings: "حجوزاتي", nutrition: "التغذية", orders: "طلباتي", wallet: "المحفظة",
  reviews: "تقييماتي", notifications: "الإشعارات", complaints: "الشكاوى", referral: "دعوة صاحبة",
};
/** Turns a tracked address ("/?page=shop", "/login?callbackUrl=...") into the page's name. */
function pageName(raw: string) {
  let url: URL;
  try {
    url = new URL(raw, "https://x.local");
  } catch {
    return raw;
  }
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const q = url.searchParams;
  if (path === "/") {
    const page = q.get("page");
    if (!page) return "الرئيسية";
    if (page === "blog" && q.get("article")) return "مقال في المدونة";
    return PAGE_NAMES[page] ?? page;
  }
  if (path === "/login") return "تسجيل الدخول";
  if (path === "/register" || path === "/signup") return "إنشاء حساب";
  if (path.startsWith("/account")) {
    const tab = q.get("tab");
    return tab ? `حسابي · ${ACCOUNT_TABS[tab] ?? tab}` : "حسابي";
  }
  if (path.startsWith("/admin")) return "لوحة الإدارة";
  if (path.startsWith("/o/")) return "لينك عرض متشارك";
  if (path.startsWith("/m/")) return "لينك اشتراك متشارك";
  if (path.startsWith("/p/")) return "لينك منتج متشارك";
  if (path.startsWith("/blog/")) return "مقال في المدونة";
  if (path.startsWith("/payment") || path.startsWith("/checkout")) return "صفحة الدفع";
  if (path.startsWith("/reset") || path.startsWith("/forgot")) return "استرجاع كلمة المرور";
  const seg = path.split("/").filter(Boolean)[0] ?? "";
  return PAGE_NAMES[seg] ?? seg;
}
/** Same page under different addresses (e.g. login with different return links) becomes one row. */
function byPageName<T>(rows: T[], path: (row: T) => string, merge: (a: T, b: T) => T): (T & { name: string })[] {
  const map = new Map<string, T & { name: string }>();
  for (const row of rows) {
    const name = pageName(path(row));
    const cur = map.get(name);
    map.set(name, cur ? { ...merge(cur, row), name } : { ...row, name });
  }
  return [...map.values()];
}
const referrerName = (ref: string) => {
  try {
    const host = new URL(ref.startsWith("http") ? ref : `https://${ref}`).hostname.replace(/^www\./, "");
    if (/facebook|fb\./.test(host)) return "فيسبوك";
    if (/instagram/.test(host)) return "إنستجرام";
    if (/google/.test(host)) return "جوجل";
    if (/whatsapp|wa\.me/.test(host)) return "واتساب";
    if (/tiktok/.test(host)) return "تيك توك";
    if (/youtube|youtu\.be/.test(host)) return "يوتيوب";
    return host;
  } catch {
    return ref;
  }
};
const tooltipStyle = { contentStyle: { background: "#1b0b13", border: "1px solid rgba(255,79,147,.35)", borderRadius: 12, color: "#fff4f8", direction: "rtl" as const }, labelStyle: { color: "#ffb2d0", fontWeight: 800 } };

function Delta({ value }: { value: number | null | undefined }) {
  if (value === undefined) return null;
  if (value === null) return <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">جديد</span>;
  const up = value > 0, flat = value === 0;
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${flat ? "bg-white/10 text-[#d7aabd]" : up ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`} dir="ltr">
      {flat ? null : up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
      {Math.abs(value).toLocaleString("en-US")}%
    </span>
  );
}

function Kpi({ label, value, delta, hint, series, color = PINK, icon }: { label: string; value: string; delta?: number | null; hint?: string; series?: number[]; color?: string; icon?: React.ReactNode }) {
  const data = (series ?? []).map((v, i) => ({ i, v }));
  const id = `spark-${label.replace(/\s+/g, "")}`;
  return (
    <AdminCard className="relative overflow-hidden">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-[#fff4f8]">{icon}{label}</div>
        <Delta value={delta} />
      </div>
      <div className="mt-2 text-[26px] font-black leading-tight" style={{ color }}>{value}</div>
      {hint ? <div className="mt-1 text-xs text-[#d7aabd]">{hint}</div> : null}
      {data.length > 1 ? (
        <div className="-mx-2 mt-2 h-12" dir="ltr">
          <ResponsiveContainer>
            <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
              <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.45} /><stop offset="100%" stopColor={color} stopOpacity={0} /></linearGradient></defs>
              <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2} fill={`url(#${id})`} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : null}
    </AdminCard>
  );
}

function Panel({ title, subtitle, icon, children, actions }: { title: string; subtitle?: string; icon?: React.ReactNode; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <AdminCard>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-black text-[#fff4f8]">{icon}{title}</h3>
          {subtitle ? <p className="mt-1 text-xs text-[#d7aabd]">{subtitle}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </AdminCard>
  );
}

function Donut({ data, center, sub }: { data: { name: string; value: number; color: string }[]; center: string; sub: string }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  if (!total) return <AdminEmptyState title="لا توجد بيانات" description="لا توجد بيانات ضمن الفترة المختارة." />;
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[180px_1fr]">
      <div className="relative h-44" dir="ltr">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={52} outerRadius={80} paddingAngle={2} stroke="none">
              {data.map((d) => <Cell key={d.name} fill={d.color} />)}
            </Pie>
            <Tooltip {...tooltipStyle} formatter={(v) => [Number(v).toLocaleString("ar-EG"), ""]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div><div className="text-xl font-black text-white">{center}</div><div className="text-[11px] text-[#d7aabd]">{sub}</div></div>
        </div>
      </div>
      <ul className="space-y-2">
        {data.map((d) => (
          <li key={d.name} className="text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[#fff4f8]"><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: d.color }} />{d.name}</span>
              <span className="font-bold text-white">{d.value.toLocaleString("ar-EG")} <span className="text-xs font-normal text-[#d7aabd]">({rate((d.value / total) * 100)})</span></span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full" style={{ width: `${(d.value / total) * 100}%`, background: d.color }} /></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BarList({ rows, color = PINK, empty = "لا توجد بيانات ضمن الفترة المختارة." }: { rows: { label: string; value: number; extra?: string }[]; color?: string; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <AdminEmptyState title="لا توجد بيانات" description={empty} />;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="relative overflow-hidden rounded-xl bg-white/5 px-3 py-2 text-sm">
          <div className="absolute inset-y-0 right-0 rounded-xl opacity-25" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
          <div className="relative flex items-center justify-between gap-3">
            <span className="truncate text-[#fff4f8]" dir="auto">{r.label}</span>
            <span className="shrink-0 font-bold text-white">{r.value.toLocaleString("ar-EG")}{r.extra ? <span className="mr-2 text-xs font-normal text-[#d7aabd]">{r.extra}</span> : null}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Heatmap({ grid }: { grid: number[][] }) {
  const max = Math.max(1, ...grid.flat());
  const best = grid.flatMap((row, d) => row.map((v, h) => ({ d, h, v }))).sort((a, b) => b.v - a.v)[0];
  return (
    <div>
      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          <div className="grid grid-cols-[64px_repeat(24,1fr)] gap-1 text-[10px] text-[#d7aabd]">
            <span />
            {Array.from({ length: 24 }, (_, h) => <span key={h} className="text-center">{h % 3 === 0 ? hourLabel(h) : ""}</span>)}
            {grid.map((row, d) => (
              <Fragment key={d}>
                <span className="self-center text-xs font-bold text-[#fff4f8]">{DAYS[d]}</span>
                {row.map((v, h) => (
                  <span key={h} title={`${DAYS[d]} ${hourLabel(h)} — ${v} جلسة`} className="aspect-square rounded-[5px]" style={{ background: v ? `rgba(255,79,147,${0.12 + (v / max) * 0.88})` : "rgba(255,255,255,.05)" }} />
                ))}
              </Fragment>
            ))}
          </div>
        </div>
      </div>
      {best && best.v > 0 ? <p className="mt-3 text-xs text-[#d7aabd]">🔥 أكتر وقت زحمة: <b className="text-white">{DAYS[best.d]} الساعة {hourLabel(best.h)}</b> — أحسن وقت تنزل فيه بوست أو إعلان.</p> : null}
    </div>
  );
}

function Funnel({ steps }: { steps: { name: string; count: number }[] }) {
  const top = Math.max(1, steps[0]?.count ?? 1);
  return (
    <div className="space-y-2">
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1].count : 0;
        const drop = i && prev ? Math.round((1 - s.count / prev) * 100) : 0;
        return (
          <div key={s.name}>
            {i ? <div className="my-1 text-center text-[11px] text-[#d7aabd]">↓ {prev ? `${rate((s.count / prev) * 100)} كمّلوا` : "—"}{drop > 0 ? ` · ${drop}% وقفوا هنا` : ""}</div> : null}
            <div className="mx-auto flex h-12 items-center justify-between rounded-2xl px-4 text-sm font-bold text-white" style={{ width: `${Math.max(28, (s.count / top) * 100)}%`, background: `linear-gradient(135deg, ${PALETTE[i % PALETTE.length]}, ${PALETTE[i % PALETTE.length]}aa)` }}>
              <span>{s.name}</span><span>{count(s.count)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SimpleTable({ title, columns, rows }: { title: string; columns: string[]; rows: (string | number)[][] }) {
  return <AdminCard><h3 className="mb-4 font-black text-[#fff4f8]">{title}</h3>{rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[440px] text-right text-sm"><thead className="border-b border-white/10 text-[#d7aabd]"><tr>{columns.map((column) => <th className="px-2 py-2" key={column}>{column}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr className="border-b border-white/5 text-[#fff4f8]" key={index}>{row.map((cell, cellIndex) => <td className="px-2 py-3" key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div> : <AdminEmptyState title="لا توجد بيانات" description="لا توجد بيانات ضمن الفترة المختارة." />}</AdminCard>;
}

function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = "﻿" + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const TABS = [
  { key: "overview", label: "نظرة عامة" },
  { key: "audience", label: "الجمهور والمصادر" },
  { key: "content", label: "الصفحات والمحتوى" },
  { key: "sales", label: "المبيعات والتحويل" },
  { key: "coach", label: "AI Coach" },
] as const;

export default function Analytics() {
  const [draft, setDraft] = useState<AnalyticsFilters>(initialFilters);
  const [filters, setFilters] = useState<AnalyticsFilters>(initialFilters);
  const [data, setData] = useState<{ overview?: Overview; traffic?: Traffic; events?: Events; conversions?: Conversions }>({});
  const [insights, setInsights] = useState<Insights | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("overview");
  const [metric, setMetric] = useState<"visitors" | "sessions" | "pageViews">("visitors");
  const loadVersion = useRef(0);
  const load = useCallback(async (next = filters) => {
    const normalized = normalizeAnalyticsFilters(next);
    if (!normalized.from || !normalized.to || normalized.from > normalized.to) { setErrors(["يرجى اختيار نطاق تاريخ صحيح."]); return; }
    const version = ++loadVersion.current; setLoading(true); setErrors([]);
    try {
      const [result, extra] = await Promise.all([
        loadAdminAnalytics(normalized),
        fetch(`/api/admin/analytics/insights?${analyticsQuery(normalized)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (version !== loadVersion.current) return;
      const { payload, failedSections } = resolveAdminAnalyticsLoad(result);
      setData(payload as typeof data);
      setInsights(extra as Insights | null);
      if (extra) setLive((extra as Insights).live);
      setErrors([...failedSections.map((section) => analyticsSectionErrorLabels[section]), ...(extra ? [] : ["تعذر تحميل التحليلات الإضافية"])]);
    } catch { if (version === loadVersion.current) { setData({}); setErrors(["تعذر تحميل بيانات التحليلات. حاول مرة أخرى."]); } }
    finally { if (version === loadVersion.current) setLoading(false); }
  }, [filters]);
  useEffect(() => { void load(filters); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Live visitors refresh on their own every 30 seconds.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/admin/analytics/insights?live=1", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((v) => { if (v) setLive(v as Live); }).catch(() => {});
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);
  const apply = () => { const normalized = normalizeAnalyticsFilters(draft); setDraft(normalized); setFilters(normalized); const query = analyticsQuery(normalized); window.history.replaceState(null, "", `${window.location.pathname}?${query}`); void load(normalized); };
  const preset = (days: number) => { const next = { ...draft, from: daysAgo(days - 1), to: today() }; setDraft(next); setFilters(next); void load(next); };
  const thisMonth = () => { const now = new Date(); const next = { ...draft, from: dateInput(new Date(now.getFullYear(), now.getMonth(), 1)), to: today() }; setDraft(next); setFilters(next); void load(next); };
  const overview = data.overview, traffic = data.traffic, events = data.events, conversions = data.conversions;
  const cmp = insights?.comparison;
  const dailyTraffic = traffic?.daily ?? [];
  const dailyBiz = insights?.daily ?? [];
  const funnel = useMemo(() => conversions ? [{ name: "شافوا اشتراك أو عرض", count: conversions.membershipFunnel.views }, { name: "بدأوا الدفع", count: conversions.membershipFunnel.checkoutStarted }, { name: "دفعوا بنجاح", count: conversions.membershipFunnel.paymentSucceeded }, { name: "اتفعلت عضويتهم", count: conversions.membershipFunnel.membershipActivated }] : [], [conversions]);
  const channels = (insights?.channels ?? []).filter((c) => c.channel !== "internal");
  const topPagesByName = useMemo(
    () =>
      byPageName(traffic?.topPages ?? [], (p) => p.path, (a, b) => ({
        ...a,
        averageDuration: a.views + b.views ? Math.round((a.averageDuration * a.views + b.averageDuration * b.views) / (a.views + b.views)) : 0,
        views: a.views + b.views,
        uniqueVisitors: a.uniqueVisitors + b.uniqueVisitors,
        exits: a.exits + b.exits,
      })).sort((a, b) => b.views - a.views),
    [traffic],
  );
  const exportDaily = () => {
    const byDate = new Map<string, Record<string, number | string>>();
    for (const d of dailyTraffic) byDate.set(d.date, { date: d.date, visitors: d.visitors, sessions: d.sessions, pageViews: d.pageViews, bounceRate: d.bounceRate });
    for (const d of dailyBiz) byDate.set(d.date, { ...(byDate.get(d.date) ?? { date: d.date }), signups: d.signups, activations: d.activations, revenue: d.revenue });
    const rows = [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    downloadCsv(`fitzone-analytics-${filters.from}-${filters.to}.csv`, [["التاريخ", "الزوار", "الجلسات", "مشاهدات الصفحات", "معدل الارتداد %", "تسجيلات جديدة", "اشتراكات اتفعلت", "الإيراد"], ...rows.map((r) => [r.date, r.visitors ?? 0, r.sessions ?? 0, r.pageViews ?? 0, r.bounceRate ?? 0, r.signups ?? 0, r.activations ?? 0, r.revenue ?? 0])]);
  };

  return <AdminSectionShell title="تحليلات الموقع" subtitle="الزيارات والجمهور والمبيعات في مكان واحد، ومقارنة تلقائية بالفترة اللي قبلها." actions={<div className="flex gap-2">{errors.length ? <button onClick={() => void load(filters)} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-bold text-white">إعادة المحاولة</button> : null}<button onClick={exportDaily} disabled={!dailyTraffic.length && !dailyBiz.length} className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-sm font-bold text-[#fff4f8] disabled:opacity-40"><Download size={16} /> تصدير Excel</button></div>}>
    <AdminCard><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5"><label className="text-sm text-[#d7aabd]">من<input type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} className="mt-1 w-full rounded-lg bg-black/20 p-2 text-white" /></label><label className="text-sm text-[#d7aabd]">إلى<input type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} className="mt-1 w-full rounded-lg bg-black/20 p-2 text-white" /></label><label className="text-sm text-[#d7aabd]">المنطقة الزمنية<select value={draft.timezone} onChange={(e) => setDraft({ ...draft, timezone: e.target.value })} className="mt-1 w-full rounded-lg bg-black/20 p-2 text-white"><option value="Africa/Cairo">القاهرة – مصر</option><option value="Asia/Kuwait">الكويت</option><option value="UTC">UTC</option></select></label><label className="text-sm text-[#d7aabd]">المصدر (اختياري)<input value={draft.source ?? ""} onChange={(e) => setDraft({ ...draft, source: e.target.value || undefined })} className="mt-1 w-full rounded-lg bg-black/20 p-2 text-white" /></label><div className="flex items-end gap-2"><button onClick={apply} className="rounded-xl bg-pink-600 px-4 py-2 font-bold text-white">تطبيق</button><button onClick={() => setDraft({ from: daysAgo(29), to: today(), timezone: "Africa/Cairo" })} className="rounded-xl border border-white/15 px-3 py-2">إعادة ضبط</button></div></div><div className="mt-3 flex flex-wrap gap-2">{[[1,"اليوم"],[7,"آخر 7 أيام"],[30,"آخر 30 يومًا"],[90,"آخر 3 شهور"]].map(([days, label]) => <button key={String(days)} onClick={() => preset(Number(days))} className="rounded-full bg-white/10 px-3 py-1 text-xs hover:bg-white/20">{label}</button>)}<button onClick={thisMonth} className="rounded-full bg-white/10 px-3 py-1 text-xs hover:bg-white/20">هذا الشهر</button>{cmp ? <span className="mr-auto text-xs text-[#d7aabd]">النسب مقارنة بالفترة من {new Date(cmp.previousFrom).toLocaleDateString("ar-EG")} لـ {new Date(cmp.previousTo).toLocaleDateString("ar-EG")}</span> : null}</div></AdminCard>
    {errors.map((error) => <div key={error} className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-100">{error}</div>)}

    {live ? (
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-emerald-400/25 bg-gradient-to-l from-emerald-500/10 to-transparent p-4">
        <div className="flex items-center gap-3">
          <span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" /><span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-400" /></span>
          <div><div className="text-2xl font-black text-white">{count(live.visitors)}</div><div className="text-xs text-emerald-200">زائرة على الموقع دلوقتي</div></div>
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap gap-2">
          {live.pages.length ? byPageName(live.pages, (p) => p.path, (a, b) => ({ ...a, visitors: a.visitors + b.visitors })).map((p) => <span key={p.name} className="rounded-full bg-white/10 px-3 py-1 text-xs text-[#fff4f8]">{p.name} · {count(p.visitors)}</span>) : <span className="text-xs text-[#d7aabd]">مفيش حد بيتصفح في آخر 5 دقايق.</span>}
        </div>
        <div className="flex items-center gap-1 text-[11px] text-[#d7aabd]"><Radio size={13} /> بيتحدث كل 30 ثانية</div>
      </div>
    ) : null}

    <nav className="flex gap-2 overflow-x-auto pb-1">
      {TABS.map((t) => <button key={t.key} type="button" onClick={() => setTab(t.key)} className={`shrink-0 rounded-xl px-4 py-2 text-sm font-bold ${tab === t.key ? "bg-pink-600 text-white" : "bg-white/10 text-[#fff4f8] hover:bg-white/15"}`}>{t.label}</button>)}
    </nav>

    {loading && !overview ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <AdminCard key={i} className="h-36 animate-pulse bg-white/10"><span className="sr-only">جارٍ التحميل</span></AdminCard>)}</div> : <>
      {tab === "overview" ? <>
        {overview ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="الزوار" icon={<Users size={16} className="text-[#ff97bf]" />} value={count(overview.traffic.visitors)} delta={cmp?.change.visitors} series={dailyTraffic.map((d) => d.visitors)} />
          <Kpi label="الجلسات" icon={<Activity size={16} className="text-[#f8b94d]" />} value={count(overview.traffic.sessions)} delta={cmp?.change.sessions} series={dailyTraffic.map((d) => d.sessions)} color="#f8b94d" hint={`متوسط الجلسة ${duration(overview.traffic.averageSessionDuration)} · ارتداد ${rate(overview.traffic.bounceRate)}`} />
          <Kpi label="تسجيلات جديدة" icon={<Sparkles size={16} className="text-[#a78bfa]" />} value={count(cmp?.current.signups ?? 0)} delta={cmp?.change.signups} series={dailyBiz.map((d) => d.signups)} color="#a78bfa" />
          <Kpi label="اشتراكات اتفعلت" icon={<Target size={16} className="text-[#34d399]" />} value={count(cmp?.current.activations ?? overview.business.membershipActivated)} delta={cmp?.change.activations} series={dailyBiz.map((d) => d.activations)} color="#34d399" hint={cmp ? `معدل التحويل ${rate(cmp.conversion.current)} من الزوار` : undefined} />
          <Kpi label="الإيراد المدفوع" icon={<Flame size={16} className="text-[#fb7185]" />} value={money(cmp?.current.revenue ?? 0)} delta={cmp?.change.revenue} series={dailyBiz.map((d) => d.revenue)} color="#fb7185" hint={insights ? `اشتراكات ${money(insights.revenueByPurpose.membership)} · متجر ${money(insights.revenueByPurpose.order)}` : undefined} />
          <Kpi label="مشاهدات الصفحات" icon={<Globe2 size={16} className="text-[#22d3ee]" />} value={count(overview.traffic.pageViews)} delta={cmp?.change.pageViews} series={dailyTraffic.map((d) => d.pageViews)} color="#22d3ee" hint={overview.traffic.sessions ? `${(overview.traffic.pageViews / overview.traffic.sessions).toFixed(1)} صفحة في الجلسة` : undefined} />
          <Kpi label="بدأوا الدفع" value={count(overview.business.checkoutStarted)} color="#fbbf24" hint={`نجح منهم ${count(overview.business.paymentSucceeded)}`} />
          <Kpi label="زوار جداد / راجعين" value={insights ? `${count(insights.newVsReturning.new)} / ${count(insights.newVsReturning.returning)}` : "—"} color="#c4b5fd" hint="جديدة = أول مرة تدخل الموقع في الفترة دي" />
        </div> : null}

        {dailyTraffic.length ? <Panel title="الزيارات يوم بيوم" icon={<Activity size={18} className="text-[#ff97bf]" />} actions={<div className="flex gap-1">{([["visitors", "الزوار"], ["sessions", "الجلسات"], ["pageViews", "المشاهدات"]] as const).map(([k, l]) => <button key={k} onClick={() => setMetric(k)} className={`rounded-full px-3 py-1 text-xs font-bold ${metric === k ? "bg-pink-600 text-white" : "bg-white/10 text-[#fff4f8]"}`}>{l}</button>)}</div>}>
          <div className="h-72" dir="ltr"><ResponsiveContainer><AreaChart data={dailyTraffic} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}><defs><linearGradient id="trafficFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={PINK} stopOpacity={0.5} /><stop offset="100%" stopColor={PINK} stopOpacity={0} /></linearGradient></defs><CartesianGrid strokeDasharray="3 3" stroke="#ffffff14" vertical={false} /><XAxis dataKey="date" tickFormatter={shortDate} stroke="#d7aabd" fontSize={11} /><YAxis stroke="#d7aabd" fontSize={11} allowDecimals={false} /><Tooltip {...tooltipStyle} labelFormatter={(l) => String(l)} /><Area type="monotone" dataKey={metric} name={{ visitors: "الزوار", sessions: "الجلسات", pageViews: "المشاهدات" }[metric]} stroke={PINK} strokeWidth={2.5} fill="url(#trafficFill)" activeDot={{ r: 5 }} /></AreaChart></ResponsiveContainer></div>
        </Panel> : null}

        {dailyBiz.length ? <Panel title="المبيعات يوم بيوم" subtitle="الأعمدة: تسجيلات جديدة واشتراكات اتفعلت · الخط: الإيراد المدفوع" icon={<Target size={18} className="text-[#34d399]" />}>
          <div className="h-72" dir="ltr"><ResponsiveContainer><ComposedChart data={dailyBiz} margin={{ top: 10, right: 0, left: -10, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" stroke="#ffffff14" vertical={false} /><XAxis dataKey="date" tickFormatter={shortDate} stroke="#d7aabd" fontSize={11} /><YAxis yAxisId="n" stroke="#d7aabd" fontSize={11} allowDecimals={false} /><YAxis yAxisId="m" orientation="right" stroke="#fb7185" fontSize={11} /><Tooltip {...tooltipStyle} /><Bar yAxisId="n" dataKey="signups" name="تسجيلات" fill="#a78bfa" radius={[6, 6, 0, 0]} /><Bar yAxisId="n" dataKey="activations" name="اشتراكات" fill="#34d399" radius={[6, 6, 0, 0]} /><Line yAxisId="m" type="monotone" dataKey="revenue" name="الإيراد" stroke="#fb7185" strokeWidth={2.5} dot={false} /></ComposedChart></ResponsiveContainer></div>
        </Panel> : null}

        {insights ? <Panel title="أوقات الزحمة على الموقع" subtitle="كل مربع = عدد الجلسات في اليوم والساعة دي. كل ما يغمق كل ما الزيارات أكتر." icon={<Flame size={18} className="text-[#ff97bf]" />}><Heatmap grid={insights.heatmap} /></Panel> : null}
      </> : null}

      {tab === "audience" ? <>
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="الزوار جايين منين" subtitle="مصدر كل جلسة: من الإعلان أو اللينك اللي دخلت منه" icon={<Target size={18} className="text-[#ff97bf]" />}>
            <Donut center={count(channels.reduce((a, c) => a + c.sessions, 0))} sub="جلسة" data={channels.map((c) => ({ name: CHANNEL[c.channel]?.label ?? c.channel, value: c.sessions, color: CHANNEL[c.channel]?.color ?? "#94a3b8" }))} />
          </Panel>
          <Panel title="الأجهزة" icon={<Smartphone size={18} className="text-[#f8b94d]" />}>
            <Donut center={count(traffic?.deviceBreakdown.reduce((a, d) => a + d.visitors, 0) ?? 0)} sub="زائرة" data={(traffic?.deviceBreakdown ?? []).map((d, i) => ({ name: deviceLabel(d.name), value: d.visitors, color: PALETTE[i % PALETTE.length] }))} />
            {traffic?.platformBreakdown ? <PlatformList rows={traffic.platformBreakdown} /> : null}
          </Panel>
        </div>
        {channels.length ? <SimpleTable title="جودة كل مصدر" columns={["المصدر", "الجلسات", "الزوار", "الارتداد", "متوسط المدة"]} rows={channels.map((c) => [CHANNEL[c.channel]?.label ?? c.channel, count(c.sessions), count(c.visitors), rate(c.bounceRate), duration(c.averageDuration)])} /> : null}
        <div className="grid gap-4 xl:grid-cols-3">
          <Panel title="زوار جداد وراجعين" icon={<Users size={18} className="text-[#a78bfa]" />}>
            <Donut center={count((insights?.newVsReturning.new ?? 0) + (insights?.newVsReturning.returning ?? 0))} sub="زائرة" data={[{ name: "جديدة", value: insights?.newVsReturning.new ?? 0, color: "#ff4f93" }, { name: "راجعة تاني", value: insights?.newVsReturning.returning ?? 0, color: "#8b5cf6" }]} />
          </Panel>
          <Panel title="المدن" icon={<MapPin size={18} className="text-[#22d3ee]" />}><BarList color="#22d3ee" rows={(insights?.cities ?? []).map((c) => ({ label: c.city, value: c.count }))} /></Panel>
          <Panel title="الدول" icon={<Globe2 size={18} className="text-[#34d399]" />}><BarList color="#34d399" rows={(traffic?.countryBreakdown ?? []).map((c) => ({ label: c.name === "Unknown" ? "غير معروف" : c.name, value: c.visitors }))} /></Panel>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          <SimpleTable title="الحملات الإعلانية (UTM)" columns={["المصدر", "الوسيلة", "الحملة", "الجلسات"]} rows={(insights?.campaigns ?? []).map((c) => [c.source, c.medium, c.campaign, count(c.sessions)])} />
          <Panel title="المتصفحات"><BarList color="#f8b94d" rows={(traffic?.browserBreakdown ?? []).map((b) => ({ label: b.name === "Unknown" ? "غير معروف" : b.name, value: b.visitors }))} /></Panel>
        </div>
        <p className="text-xs text-[#d7aabd]">💡 عشان تعرف أنهي إعلان جاب زوار، حط في آخر لينك الإعلان: <span dir="ltr" className="rounded bg-white/10 px-1">?utm_source=facebook&amp;utm_campaign=pink-friday</span></p>
      </> : null}

      {tab === "content" ? <>
        {traffic ? <Panel title="أكتر الصفحات زيارة" icon={<Globe2 size={18} className="text-[#ff97bf]" />}><BarList rows={topPagesByName.slice(0, 12).map((p) => ({ label: p.name, value: p.views, extra: `${count(p.uniqueVisitors)} زائرة · ${duration(p.averageDuration)}` }))} /></Panel> : null}
        {traffic ? <div className="grid gap-4 xl:grid-cols-2"><SimpleTable title="أول صفحة بيدخلوا عليها" columns={["الصفحة","العدد"]} rows={byPageName(traffic.landingPages, (e) => e.path, (a, b) => ({ ...a, count: a.count + b.count })).sort((a, b) => b.count - a.count).map((entry) => [entry.name, count(entry.count)])} /><SimpleTable title="آخر صفحة قبل ما يخرجوا" columns={["الصفحة","العدد"]} rows={byPageName(traffic.exitPages, (e) => e.path, (a, b) => ({ ...a, count: a.count + b.count })).sort((a, b) => b.count - a.count).map((entry) => [entry.name, count(entry.count)])} /><SimpleTable title="جايين من مواقع إيه" columns={["الموقع","العدد"]} rows={Object.entries(traffic.topReferrers.reduce<Record<string, number>>((acc, e) => { const k = referrerName(e.referrer); acc[k] = (acc[k] ?? 0) + e.count; return acc; }, {})).sort((a, b) => b[1] - a[1]).map(([name, n]) => [name, count(n)])} /><SimpleTable title="كل الصفحات" columns={["الصفحة","المشاهدات","زوار فريدون","متوسط المدة","الخروج"]} rows={topPagesByName.map((entry) => [entry.name, count(entry.views), count(entry.uniqueVisitors), duration(entry.averageDuration), count(entry.exits)])} /></div> : null}
      </> : null}

      {tab === "sales" ? <>
        <div className="grid gap-4 xl:grid-cols-2">
          {conversions ? <Panel title="رحلة الاشتراك" subtitle="من أول ما تشوف الاشتراك لحد ما يتفعّل، وفين بتقف" icon={<Target size={18} className="text-[#ff97bf]" />}><Funnel steps={funnel} /></Panel> : null}
          <div className="space-y-4">
            {conversions ? <Panel title="رحلة المتجر" subtitle="الطلبات اللي اتعملت في الفترة دي (أونلاين ودفع عند الاستلام)"><Funnel steps={conversions.storeOrders ? [{ name: "عملوا طلب", count: conversions.storeOrders.placed }, { name: "اتأكد", count: conversions.storeOrders.confirmed }, { name: "اتسلّم", count: conversions.storeOrders.delivered }] : [{ name: "بدأوا طلب", count: conversions.storeFunnel.checkoutStarted }, { name: "دفعوا بنجاح", count: conversions.storeFunnel.paymentSucceeded }]} /></Panel> : null}
            {overview ? <div className="grid gap-4 sm:grid-cols-2">{overview.revenue.currencyBreakdown.length ? overview.revenue.currencyBreakdown.map((entry) => <Kpi key={entry.currency} label={`إيراد ناجح (${entry.currency})`} value={`${count(analyticsDisplayNumber(entry.value))} ${entry.currency}`} hint={`${count(entry.payments)} دفعة · المتوسط ${count(analyticsDisplayNumber(entry.averageValue))}`} />) : <AdminCard><AdminEmptyState title="لا توجد إيرادات" description="لا توجد مدفوعات ناجحة ضمن الفترة." /></AdminCard>}</div> : null}
          </div>
        </div>
        {events ? <div className="grid gap-4 xl:grid-cols-2"><SimpleTable title="أكتر الاشتراكات والعروض اتشافت" columns={["النوع","الاسم","العدد","قيمة ناجحة"]} rows={events.topEntities.map((entry) => [entityTypeLabel(entry.entityType), entry.entityName ?? "—", count(entry.count), count(entry.successfulValue)])} /><Panel title="طرق الدفع"><Donut center={count(events.paymentMethodBreakdown.reduce((a, m) => a + m.count, 0))} sub="عملية" data={events.paymentMethodBreakdown.map((m, i) => ({ name: paymentMethodLabel(m.paymentMethodType), value: m.count, color: PALETTE[i % PALETTE.length] }))} /></Panel><SimpleTable title="إجمالي الأحداث" columns={["الحدث","العدد"]} rows={events.totalsByEventName.map((entry) => [eventLabel(entry.eventName), count(entry.count)])} /><SimpleTable title="أسباب فشل الدفع" columns={["الفئة","العدد"]} rows={events.failureCategoryBreakdown.map((entry) => [failureCategoryLabel(entry.failureCategory), count(entry.count)])} /></div> : null}
      </> : null}

      {tab === "coach" ? <>
        {overview?.aiCoach ? <Panel title="استخدام AI Coach" subtitle="فتح المساعد، الرسائل الفعلية، الردود والأخطاء ضمن الفترة المختارة.">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="مرات فتح المساعد" value={count(overview.aiCoach.opens)} hint={`${count(overview.aiCoach.uniqueVisitorsOpened)} مستخدم/جلسة فريدة`} />
            <Kpi label="الرسائل المرسلة" value={count(overview.aiCoach.messages)} hint={`${count(overview.aiCoach.uniqueVisitorsMessaged)} مستخدم/جلسة أرسلوا فعليًا`} color="#a78bfa" />
            <Kpi label="ردود AI" value={count(overview.aiCoach.responses)} hint={`نسبة نجاح الردود ${rate(overview.aiCoach.responseSuccessRate)}`} color="#34d399" />
            <Kpi label="أخطاء AI" value={count(overview.aiCoach.errors)} hint="أخطاء فعلية أثناء توليد الرد" color="#fb7185" />
          </div>
        </Panel> : null}
        {overview?.aiCoach.voice.available ? <>
          <Panel title="المحادثة الصوتية المباشرة" subtitle="مبنية على جلسات Realtime الفعلية المسجلة على السيرفر.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi label="جلسات بدأت" value={count(overview.aiCoach.voice.sessionsStarted)} hint={`${count(overview.aiCoach.voice.uniqueUsers)} مستخدم فريد`} />
              <Kpi label="اتصال فعلي" value={count(overview.aiCoach.voice.sessionsConnected)} hint={`نسبة الاتصال ${rate(overview.aiCoach.voice.connectionRate)}`} color="#34d399" />
              <Kpi label="جلسات منتهية" value={count(overview.aiCoach.voice.sessionsFinalized)} color="#f8b94d" />
              <Kpi label="إجمالي الوقت الصوتي" value={duration(overview.aiCoach.voice.totalBillableSeconds)} hint={`المتوسط ${duration(overview.aiCoach.voice.averageBillableSeconds)}`} color="#22d3ee" />
            </div>
          </Panel>
          <SimpleTable title="أسباب انتهاء المحادثات الصوتية" columns={["السبب", "العدد"]} rows={overview.aiCoach.voice.terminationReasons.map((entry) => [voiceTerminationLabel(entry.reason), count(entry.count)])} />
        </> : overview?.aiCoach.voice ? <AdminCard><h3 className="font-black text-[#fff4f8]">المحادثة الصوتية المباشرة</h3><p className="mt-2 text-sm text-[#d7aabd]">إحصائيات الصوت غير معروضة أثناء استخدام فلتر المصدر لأن جلسات Realtime لا تحمل مصدرًا تسويقيًا موثوقًا.</p></AdminCard> : null}
      </> : null}
    </>}
  </AdminSectionShell>;
}
