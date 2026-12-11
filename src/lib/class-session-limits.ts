/**
 * Per-class session limits of a membership (e.g. a package of 12 sessions: 6 self-defence + 6
 * kickboxing). Frozen on the membership at purchase (UserMembership.classSessionLimits), so later
 * edits to the package never change what a customer bought. Memberships bought before this
 * existed have no limits stored and keep working as before (only the total counts).
 *
 * Limits are stored only when the package's class sessions add up to at least its total sessions:
 * if they add up to less, the numbers were not meant as a split (enforcing them would make the
 * total unreachable), so only the total applies.
 */

export type ClassSessionLimit = {
  classTypeId: string | null;
  classType: string | null;
  classId: string | null;
  sessions: number;
};

type ClassLike = { id: string; classTypeId?: string | null; type?: string | null };

const norm = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

function parseEntries(value: unknown): ClassSessionLimit[] {
  let raw: unknown = value;
  if (typeof value === "string") {
    try {
      raw = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: ClassSessionLimit[] = [];
  for (const item of raw) {
    const e = item as Record<string, unknown>;
    const sessions = Math.floor(Number(e?.sessions));
    if (!Number.isFinite(sessions) || sessions <= 0) continue;
    const classTypeId = typeof e.classTypeId === "string" && e.classTypeId.trim() ? e.classTypeId.trim() : null;
    const classId = typeof e.classId === "string" && e.classId.trim() ? e.classId.trim() : null;
    const classType = typeof e.classType === "string" && e.classType.trim() ? e.classType.trim() : null;
    if (!classTypeId && !classId && !classType) continue;
    out.push({ classTypeId, classType, classId, sessions });
  }
  return out;
}

/** The limits to freeze on a new membership, as JSON, or null when nothing should be enforced. */
export function buildClassSessionLimits(packageClassSessions: unknown, totalSessions: number | null): string | null {
  const entries = parseEntries(packageClassSessions);
  if (!entries.length) return null;
  const sum = entries.reduce((n, e) => n + e.sessions, 0);
  if (totalSessions != null && totalSessions > 0 && sum < totalSessions) return null;
  return JSON.stringify(entries);
}

export function parseClassSessionLimits(value: unknown): ClassSessionLimit[] {
  return parseEntries(value);
}

/** The limit that applies to this class, if any (by class type id, then class id, then type name). */
export function limitForClass(limits: ClassSessionLimit[], gymClass: ClassLike): ClassSessionLimit | null {
  return (
    limits.find((l) => l.classTypeId && gymClass.classTypeId && l.classTypeId === gymClass.classTypeId) ??
    limits.find((l) => l.classId && l.classId === gymClass.id) ??
    limits.find((l) => !l.classTypeId && !l.classId && l.classType && norm(l.classType) === norm(gymClass.type)) ??
    null
  );
}

/** Same limit entry → the two classes share one quota. */
export function sameLimit(a: ClassSessionLimit | null, b: ClassSessionLimit | null) {
  return Boolean(a && b && a === b);
}

/**
 * Is there room for one more session of this class? `bookedClasses` are the classes of the
 * membership's bookings that still count (confirmed / attended).
 */
export function classLimitCheck(
  limitsJson: unknown,
  gymClass: ClassLike,
  bookedClasses: Array<ClassLike & { units?: number | null }>,
): { ok: true } | { ok: false; limit: number } {
  const limits = parseClassSessionLimits(limitsJson);
  if (!limits.length) return { ok: true };
  const limit = limitForClass(limits, gymClass);
  if (!limit) return { ok: true };
  const used = bookedClasses
    .filter((c) => limitForClass(limits, c) === limit)
    .reduce((n, c) => n + Math.max(1, Math.floor(Number(c.units ?? 1)) || 1), 0);
  return used < limit.sessions ? { ok: true } : { ok: false, limit: limit.sessions };
}

export function classLimitMessage(limit: number) {
  return `خلصتي حصص الكلاس ده في اشتراكك (${limit} حصص). احجزي من الكلاسات التانية في باقتك.`;
}

/**
 * Programs with ordered levels whose package splits its sessions between two or more class types
 * (e.g. الطاووس: 6 self-defence + 6 kickboxing). The customer picks this many days a week, and every
 * picked day must hold one session of EACH type: kickboxing alone or self-defence alone is not a day
 * of the program. 2 days × (one of each) a week finishes 12 sessions in three weeks, inside the month.
 */
export const PROGRAM_DAYS_PER_WEEK = 2;

/** The split that the day rule applies to, or null when the package is not split between 2+ types. */
export function programDayRule(packageClassSessions: unknown): ClassSessionLimit[] | null {
  const limits = parseEntries(packageClassSessions);
  return limits.length >= 2 ? limits : null;
}

const limitLabel = (l: ClassSessionLimit) => l.classType ?? "الكلاس";

/** Days (by the caller's day key) on which every type of the program has at least one slot. */
export function programDaysWithAllTypes<T extends { day: string } & ClassLike>(limits: ClassSessionLimit[], rows: T[]): Set<string> {
  const byDay = new Map<string, Set<ClassSessionLimit>>();
  for (const r of rows) {
    const l = limitForClass(limits, r);
    if (!l) continue;
    const set = byDay.get(r.day) ?? new Set<ClassSessionLimit>();
    set.add(l);
    byDay.set(r.day, set);
  }
  return new Set([...byDay.entries()].filter(([, set]) => set.size === limits.length).map(([day]) => day));
}

/** Checks the picked times of a program: exactly `daysPerWeek` days, each with one session of every type. */
export function checkProgramDays(
  limits: ClassSessionLimit[],
  picks: Array<{ day: string; gymClass: ClassLike }>,
  daysPerWeek = PROGRAM_DAYS_PER_WEEK,
): { ok: true } | { ok: false; message: string } {
  const all = limits.map(limitLabel).join(" + ");
  const byDay = new Map<string, ClassSessionLimit[]>();
  for (const p of picks) {
    const l = limitForClass(limits, p.gymClass);
    if (!l) return { ok: false, message: `المواعيد لازم تكون من كلاسات البرنامج بس (${all}).` };
    byDay.set(p.day, [...(byDay.get(p.day) ?? []), l]);
  }
  for (const [day, got] of byDay) {
    for (const l of limits) {
      const n = got.filter((x) => x === l).length;
      if (n === 0) return { ok: false, message: `يوم ${day}: لازم تختاري حصة ${limitLabel(l)} كمان — كل يوم في البرنامج فيه ${all} مع بعض.` };
      if (n > 1) return { ok: false, message: `يوم ${day}: اختاري حصة ${limitLabel(l)} واحدة بس.` };
    }
  }
  if (byDay.size !== daysPerWeek) {
    return { ok: false, message: `البرنامج ${daysPerWeek === 2 ? "يومين" : `${daysPerWeek} أيام`} في الأسبوع: اختاري ${daysPerWeek === 2 ? "يومين" : `${daysPerWeek} أيام`}، وكل يوم فيه ${all} مع بعض.` };
  }
  return { ok: true };
}
