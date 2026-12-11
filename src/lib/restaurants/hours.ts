import { addCairoCalendarDays, cairoCalendarDateKey, cairoDateStartInstant, cairoWeekday, getCairoOffsetMs } from "@/lib/fitzone-time";

/**
 * Opening hours of a healthy restaurant, in Cairo time.
 * Stored as JSON: { "0": [["10:00","22:00"]], "1": [...], ... } — 0 = Sunday … 6 = Saturday.
 * A day with no windows is closed. A window closes the same day (latest 23:59).
 * Pure functions (no database) so the rules are tested on their own and run in the browser too.
 */

export type WeekHours = Record<number, Array<[number, number]>>; // minutes from midnight [open, close)

export const WEEKDAYS_AR = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
export const DEFAULT_INSTANT_MINUTES = 45;
export const DEFAULT_SCHEDULE_DAYS = 7;
export const SLOT_STEP_MINUTES = 30;

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

function toMinutes(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = TIME_RE.exec(value.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** 12-hour Arabic label, e.g. 9:30 م. */
export function minutesToLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`;
}

/** Reads stored hours; anything broken is dropped (that day counts as closed). */
export function parseHours(raw: unknown): WeekHours {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }
  const out: WeekHours = {};
  for (let d = 0; d < 7; d += 1) out[d] = [];
  if (!data || typeof data !== "object") return out;
  for (let d = 0; d < 7; d += 1) {
    const list = (data as Record<string, unknown>)[String(d)];
    if (!Array.isArray(list)) continue;
    for (const win of list.slice(0, 4)) {
      if (!Array.isArray(win)) continue;
      const open = toMinutes(win[0]);
      let close = toMinutes(win[1]);
      if (close === 0 && win[1] === "00:00") close = 24 * 60; // "until midnight"
      if (open === null || close === null || close <= open) continue;
      out[d].push([open, close]);
    }
    out[d].sort((a, b) => a[0] - b[0]);
  }
  return out;
}

/** Hours as stored (clean JSON string), or an error for the form. */
export function normalizeHoursInput(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "مواعيد غير صالحة" };
  const out: Record<string, string[][]> = {};
  let any = false;
  for (let d = 0; d < 7; d += 1) {
    const list = (raw as Record<string, unknown>)[String(d)];
    out[String(d)] = [];
    if (!Array.isArray(list)) continue;
    for (const win of list.slice(0, 4)) {
      if (!Array.isArray(win)) continue;
      const open = toMinutes(win[0]);
      const closeRaw = typeof win[1] === "string" && win[1].trim() === "00:00" ? 24 * 60 : toMinutes(win[1]);
      if (open === null || closeRaw === null) return { ok: false, error: `ميعاد غير صحيح يوم ${WEEKDAYS_AR[d]}` };
      if (closeRaw <= open) return { ok: false, error: `يوم ${WEEKDAYS_AR[d]}: ميعاد القفل لازم يكون بعد ميعاد الفتح` };
      out[String(d)].push([minutesToTime(open), closeRaw === 24 * 60 ? "00:00" : minutesToTime(closeRaw)]);
      any = true;
    }
  }
  if (!any) return { ok: false, error: "حدّد يوم واحد على الأقل المطعم فاتح فيه" };
  return { ok: true, value: JSON.stringify(out) };
}

/** Cairo weekday + minutes of the day of an instant. */
export function cairoClock(at: Date): { weekday: number; minutes: number; dateKey: string } {
  const local = new Date(at.getTime() + getCairoOffsetMs(at));
  return { weekday: cairoWeekday(at), minutes: local.getUTCHours() * 60 + local.getUTCMinutes(), dateKey: cairoCalendarDateKey(at) };
}

/** The instant of minutes-from-midnight on a Cairo calendar date. */
export function cairoInstant(dateKey: string, minutes: number): Date {
  const start = cairoDateStartInstant(dateKey);
  const guess = new Date(start.getTime() + minutes * 60_000);
  // A clock change inside the day moves the wall clock; correct by the offset difference.
  const drift = getCairoOffsetMs(start) - getCairoOffsetMs(guess);
  return new Date(guess.getTime() + drift);
}

export function isOpenAt(hours: WeekHours, at: Date): boolean {
  const { weekday, minutes } = cairoClock(at);
  return (hours[weekday] ?? []).some(([o, c]) => minutes >= o && minutes < c);
}

/** When the restaurant next opens (now if open), within the next 8 days. */
export function nextOpening(hours: WeekHours, from: Date): Date | null {
  if (isOpenAt(hours, from)) return from;
  const { dateKey, minutes } = cairoClock(from);
  for (let offset = 0; offset < 8; offset += 1) {
    const day = offset === 0 ? dateKey : cairoCalendarDateKey(addCairoCalendarDays(cairoDateStartInstant(dateKey), offset));
    const weekday = cairoWeekday(cairoInstant(day, 12 * 60));
    for (const [o] of hours[weekday] ?? []) {
      if (offset === 0 && o <= minutes) continue;
      return cairoInstant(day, o);
    }
  }
  return null;
}

/** When the open window around `at` closes (null when closed). */
export function closingAt(hours: WeekHours, at: Date): Date | null {
  const { weekday, minutes, dateKey } = cairoClock(at);
  const win = (hours[weekday] ?? []).find(([o, c]) => minutes >= o && minutes < c);
  return win ? cairoInstant(dateKey, win[1]) : null;
}

export type ScheduleDay = { dateKey: string; weekday: number; times: Array<{ at: string; minutes: number; label: string }> };

/**
 * Times a customer may pick for a pre-order: every 30 minutes inside the opening windows,
 * from (now + preparation time) up to `daysAhead` days. A time slot is the delivery time.
 */
export function scheduleSlots(
  hours: WeekHours,
  now: Date,
  opts: { leadMinutes?: number; daysAhead?: number; stepMinutes?: number } = {},
): ScheduleDay[] {
  const lead = Math.max(0, opts.leadMinutes ?? DEFAULT_INSTANT_MINUTES);
  const daysAhead = Math.min(30, Math.max(0, opts.daysAhead ?? DEFAULT_SCHEDULE_DAYS));
  const step = Math.max(5, opts.stepMinutes ?? SLOT_STEP_MINUTES);
  const earliest = now.getTime() + lead * 60_000;
  const today = cairoClock(now).dateKey;
  const out: ScheduleDay[] = [];
  for (let offset = 0; offset <= daysAhead; offset += 1) {
    const dateKey = offset === 0 ? today : cairoCalendarDateKey(addCairoCalendarDays(cairoDateStartInstant(today), offset));
    const weekday = cairoWeekday(cairoInstant(dateKey, 12 * 60));
    const times: ScheduleDay["times"] = [];
    for (const [o, c] of hours[weekday] ?? []) {
      // Deliveries from the first half hour after opening until the closing time.
      for (let m = Math.ceil((o + step) / step) * step; m <= c; m += step) {
        const at = cairoInstant(dateKey, m);
        if (at.getTime() < earliest) continue;
        times.push({ at: at.toISOString(), minutes: m, label: minutesToLabel(m % (24 * 60)) });
      }
    }
    if (times.length > 0) out.push({ dateKey, weekday, times });
  }
  return out;
}

/** Why a pre-order time is not allowed, or null when it is. */
export function scheduledTimeProblem(
  hours: WeekHours,
  when: Date,
  now: Date,
  opts: { leadMinutes?: number; daysAhead?: number } = {},
): string | null {
  if (!Number.isFinite(when.getTime())) return "اختاري ميعاد التوصيل";
  const lead = Math.max(0, opts.leadMinutes ?? DEFAULT_INSTANT_MINUTES);
  const daysAhead = opts.daysAhead ?? DEFAULT_SCHEDULE_DAYS;
  if (when.getTime() < now.getTime() + lead * 60_000 - 60_000) return `الطلب المسبق لازم يكون بعد ${lead} دقيقة على الأقل من دلوقتي`;
  if (when.getTime() > now.getTime() + (daysAhead + 1) * 24 * 3600_000) return `الطلب المسبق متاح لحد ${daysAhead} أيام قدام`;
  const { weekday, minutes } = cairoClock(when);
  const ok = (hours[weekday] ?? []).some(([o, c]) => minutes > o && minutes <= c);
  return ok ? null : "الميعاد ده برا مواعيد المطعم. اختاري ميعاد من المواعيد المتاحة";
}

/** Short Arabic summary of a week, e.g. «كل يوم 10:00 ص – 9:00 م» or one line per day. */
export function hoursSummary(hours: WeekHours): Array<{ day: string; text: string }> {
  return Array.from({ length: 7 }, (_, d) => {
    const wins = hours[d] ?? [];
    return {
      day: WEEKDAYS_AR[d],
      text:
        wins.length === 0
          ? "مقفول"
          : wins.length === 1 && wins[0][0] === 0 && wins[0][1] >= 24 * 60
            ? "طول اليوم"
            : wins.map(([o, c]) => `${minutesToLabel(o)} – ${minutesToLabel(c % (24 * 60))}`).join("، "),
    };
  });
}
