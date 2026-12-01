"use client";
import { useCallback, useEffect, useState } from "react";
import { useLang } from "@/lib/language";
import { cairoCalendarDateKey, scheduleSlotInstant } from "@/lib/fitzone-time";
import { formatTime12Hour } from "@/lib/time-format";

type FriendRight = {
  id: string;
  status: "active" | "pending_settlement";
  title: string;
  titleEn: string | null;
  startDate: string;
  endDate: string;
  totalSessions: number | null;
  usedSessions: number;
  remainingSessions: number | null;
  allowedClassIds: string[];
  bookings: Array<{ id: string; status: string; date: string; time: string; className: string }>;
};

type Slot = { id: string; className: string; date: string; time: string; availableSpots: number; startsAt: number };

const ERRORS: Record<string, string> = {
  FRIEND_RIGHT_SESSIONS_EXHAUSTED: "خلصتي كل حصص العرض.",
  FRIEND_RIGHT_DATE_OUT_OF_RANGE: "الموعد ده برا مدة العرض.",
  FRIEND_CLASS_NOT_ELIGIBLE: "الكلاس ده مش ضمن العرض.",
  DAILY_SESSION_LIMIT_REACHED: "وصلتي للحد الأقصى من الحصص في اليوم ده.",
  DISTINCT_CLASS_REQUIRED: "مينفعش تحجزي نفس الكلاس مرتين في نفس اليوم.",
  BOOKING_TIME_CONFLICT: "عندك حجز تاني في نفس المعاد.",
  SCHEDULE_FULL: "الموعد ده اكتمل.",
  SCHEDULE_UNAVAILABLE: "الموعد ده مبقاش متاح.",
  HEALTH_RESTRICTION_BLOCKED: "الكلاس ده مش مناسب حسب بياناتك الصحية. كلمي الإدارة.",
  FRIEND_RIGHT_NOT_SETTLED: "الاشتراك لسه بيتفعّل، جربي بعد دقايق.",
};

function dateLabel(iso: string, lang: string) {
  return new Date(iso).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long" });
}

function nowMs() {
  return Date.now();
}

function shortDate(iso: string, lang: string) {
  return new Date(iso).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "long", year: "numeric" });
}

export default function AccountFriendEntitlements() {
  const { lang } = useLang();
  const t = useCallback((ar: string, en: string) => (lang === "ar" ? ar : en), [lang]);
  const [items, setItems] = useState<FriendRight[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch("/api/me/friend-entitlements", { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: FriendRight[] }) => { if (alive) setItems(Array.isArray(d.items) ? d.items : []); })
      .catch(() => null);
    return () => { alive = false; };
  }, [refresh]);

  const openPicker = async (right: FriendRight) => {
    if (openId === right.id) { setOpenId(null); return; }
    setOpenId(right.id);
    setMessage(null);
    setLoadingSlots(true);
    try {
      const r = await fetch(`/api/public?lang=${lang}`, { cache: "no-store" });
      const data = (await r.json()) as { classes?: Array<{ id: string; name: string; schedules?: Array<{ id: string; date: string; time: string; availableSpots: number }> }> };
      const allowed = new Set(right.allowedClassIds);
      const from = cairoCalendarDateKey(new Date(right.startDate));
      const to = cairoCalendarDateKey(new Date(right.endDate));
      const now = nowMs();
      const booked = new Set(right.bookings.map((b) => b.date + b.time));
      const out: Slot[] = [];
      for (const c of data.classes ?? []) {
        if (!allowed.has(c.id)) continue;
        for (const s of c.schedules ?? []) {
          let startsAt: Date;
          try { startsAt = scheduleSlotInstant(new Date(s.date), s.time); } catch { continue; }
          const day = cairoCalendarDateKey(startsAt);
          if (startsAt.getTime() <= now || day < from || day > to || booked.has(s.date + s.time)) continue;
          out.push({ id: s.id, className: c.name, date: s.date, time: s.time, availableSpots: s.availableSpots, startsAt: startsAt.getTime() });
        }
      }
      out.sort((a, b) => a.startsAt - b.startsAt);
      setSlots(out.slice(0, 60));
    } catch {
      setMessage({ ok: false, text: t("تعذر تحميل المواعيد. حاولي تاني.", "Could not load schedules.") });
    } finally {
      setLoadingSlots(false);
    }
  };

  const book = async (right: FriendRight, slot: Slot) => {
    if (busyId) return;
    if (!window.confirm(t(`تأكيد حجز ${slot.className} يوم ${dateLabel(slot.date, lang)} الساعة ${formatTime12Hour(slot.time)}؟`, `Book ${slot.className}?`))) return;
    setBusyId(slot.id);
    setMessage(null);
    try {
      const r = await fetch("/api/bookings", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleId: slot.id, friendOfferEntitlementId: right.id }),
      });
      const d = (await r.json().catch(() => ({}))) as { success?: boolean; code?: string; error?: string };
      if (!r.ok || !d.success) {
        setMessage({ ok: false, text: (d.code && ERRORS[d.code]) || d.error || t("تعذر الحجز.", "Booking failed.") });
        return;
      }
      setMessage({ ok: true, text: t("تم الحجز بنجاح.", "Booked.") });
      setOpenId(null);
      setRefresh((x) => x + 1);
    } catch {
      setMessage({ ok: false, text: t("تعذر الاتصال. حاولي تاني.", "Connection failed.") });
    } finally {
      setBusyId(null);
    }
  };

  if (items.length === 0) return null;

  return (
    <div className="mb-5 space-y-4" dir={lang === "ar" ? "rtl" : "ltr"}>
      {items.map((right) => {
        const active = right.status === "active";
        const canBook = active && (right.remainingSessions === null || right.remainingSessions > 0);
        const upcoming = right.bookings.filter((b) => b.status === "confirmed");
        return (
          <div key={right.id} className="rounded-2xl border border-pink-200 bg-white p-5 text-slate-900 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-black">{lang === "en" && right.titleEn ? right.titleEn : right.title}</h3>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${active ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                {active ? t("اشتراك فعال", "Active") : t("جاري التفعيل", "Activating")}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">{t("اشتراك عرض الصحاب", "Friends offer plan")}</p>
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-pink-50 p-3">
                <div className="text-xs text-slate-500">{t("الحصص المتبقية", "Sessions left")}</div>
                <div className="text-xl font-black text-pink-600">{right.remainingSessions ?? t("مفتوح", "Unlimited")}</div>
                {right.totalSessions !== null && <div className="text-[11px] text-slate-400">{t(`من ${right.totalSessions}`, `of ${right.totalSessions}`)}</div>}
              </div>
              <div className="rounded-xl bg-pink-50 p-3">
                <div className="text-xs text-slate-500">{t("من", "From")}</div>
                <div className="text-sm font-bold">{shortDate(right.startDate, lang)}</div>
              </div>
              <div className="rounded-xl bg-pink-50 p-3">
                <div className="text-xs text-slate-500">{t("لحد", "Until")}</div>
                <div className="text-sm font-bold">{shortDate(right.endDate, lang)}</div>
              </div>
            </div>

            {upcoming.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 text-sm font-bold">{t("حجوزاتك", "Your bookings")}</div>
                <ul className="space-y-1 text-sm">
                  {upcoming.map((b) => (
                    <li key={b.id} className="rounded-lg bg-slate-50 px-3 py-2">
                      {b.className} — {dateLabel(b.date, lang)} — {formatTime12Hour(b.time)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {canBook && (
              <button
                type="button"
                onClick={() => void openPicker(right)}
                className="mt-4 w-full rounded-xl bg-pink-600 px-4 py-3 text-sm font-bold text-white hover:bg-pink-700"
              >
                {openId === right.id ? t("إخفاء المواعيد", "Hide schedules") : t("احجزي حصة", "Book a class")}
              </button>
            )}

            {message && openId !== right.id && (
              <p className={`mt-3 text-sm ${message.ok ? "text-emerald-600" : "text-red-600"}`}>{message.text}</p>
            )}

            {openId === right.id && (
              <div className="mt-3 space-y-2">
                {message && <p className={`text-sm ${message.ok ? "text-emerald-600" : "text-red-600"}`}>{message.text}</p>}
                {loadingSlots ? (
                  <p className="text-sm text-slate-500">{t("جاري تحميل المواعيد...", "Loading...")}</p>
                ) : slots.length === 0 ? (
                  <p className="text-sm text-slate-500">{t("مفيش مواعيد متاحة دلوقتي ضمن العرض.", "No available schedules.")}</p>
                ) : (
                  slots.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
                      <div className="text-sm">
                        <div className="font-bold">{s.className}</div>
                        <div className="text-xs text-slate-500">{dateLabel(s.date, lang)} — {formatTime12Hour(s.time)}</div>
                      </div>
                      <button
                        type="button"
                        disabled={s.availableSpots <= 0 || busyId !== null}
                        onClick={() => void book(right, s)}
                        className="shrink-0 rounded-lg bg-pink-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                      >
                        {s.availableSpots <= 0 ? t("مكتمل", "Full") : busyId === s.id ? "..." : t("احجزي", "Book")}
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
