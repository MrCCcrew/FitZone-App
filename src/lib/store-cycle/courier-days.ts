/**
 * Calendar days for the courier app, counted in Cairo time (the courier's day, whatever the server clock).
 */

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_RANGE_DAYS = 366;

/** Minutes Cairo is ahead of UTC at a moment (handles summer time). */
export function cairoOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** "YYYY-MM-DD" of a moment in Cairo. */
export function cairoDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** The moment a Cairo day starts, or null for a bad day string. */
export function cairoDayStart(day: string): Date | null {
  const m = DAY.exec(day);
  if (!m) return null;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const check = new Date(guess);
  if (check.getUTCFullYear() !== Number(m[1]) || check.getUTCMonth() !== Number(m[2]) - 1 || check.getUTCDate() !== Number(m[3])) return null;
  const first = new Date(guess - cairoOffsetMinutes(new Date(guess)) * 60000);
  // Re-check at the found moment in case summer time starts or ends that night.
  return new Date(guess - cairoOffsetMinutes(first) * 60000);
}

/**
 * The period the history screens ask for: from the start of `from` to the end of `to` (Cairo days).
 * Missing or bad values give the last 30 days; the span is capped at a year.
 */
export function courierRange(from: string | null, to: string | null, now = new Date()): { from: string; to: string; start: Date; end: Date } {
  const today = cairoDay(now);
  let toDay = to && cairoDayStart(to) ? to : today;
  if (toDay > today) toDay = today;
  const toStart = cairoDayStart(toDay)!;
  let fromDay = from && cairoDayStart(from) ? from : cairoDay(new Date(toStart.getTime() - 29 * DAY_MS + DAY_MS / 2));
  if (fromDay > toDay) fromDay = toDay;
  let start = cairoDayStart(fromDay)!;
  if (toStart.getTime() - start.getTime() > (MAX_RANGE_DAYS - 1) * DAY_MS) {
    fromDay = cairoDay(new Date(toStart.getTime() - (MAX_RANGE_DAYS - 1) * DAY_MS + DAY_MS / 2));
    start = cairoDayStart(fromDay)!;
  }
  const nextDay = cairoDay(new Date(toStart.getTime() + DAY_MS + DAY_MS / 2));
  return { from: fromDay, to: toDay, start, end: cairoDayStart(nextDay)! };
}
