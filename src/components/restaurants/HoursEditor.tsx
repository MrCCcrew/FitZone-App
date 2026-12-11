"use client";

import { WEEKDAYS_AR, minutesToTime, type WeekHours } from "@/lib/restaurants/hours";

/** Form value: per weekday a list of [open, close] "HH:MM" pairs (empty list = closed). */
export type HoursForm = Record<string, string[][]>;

export function hoursToForm(hours: WeekHours | null | undefined): HoursForm {
  const out: HoursForm = {};
  for (let d = 0; d < 7; d += 1) {
    out[String(d)] = (hours?.[d] ?? []).map(([o, c]) => [minutesToTime(o), c >= 24 * 60 ? "00:00" : minutesToTime(c)]);
  }
  return out;
}

/** Weekly opening hours: one row per day, a closed switch and up to two open windows. */
export default function HoursEditor({ value, onChange, inputClass }: { value: HoursForm; onChange: (v: HoursForm) => void; inputClass: string }) {
  const setDay = (d: number, list: string[][]) => onChange({ ...value, [String(d)]: list });
  return (
    <div className="space-y-2">
      {WEEKDAYS_AR.map((label, d) => {
        const list = value[String(d)] ?? [];
        const closed = list.length === 0;
        return (
          <div key={d} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/5 p-2">
            <b className="w-16 text-sm text-white">{label}</b>
            <label className="flex items-center gap-1 text-xs text-gray-300">
              <input type="checkbox" checked={!closed} onChange={(e) => setDay(d, e.target.checked ? [["10:00", "21:00"]] : [])} /> فاتح
            </label>
            {closed ? <span className="text-xs text-gray-500">مقفول</span> : null}
            {list.map((win, i) => (
              <span key={i} className="flex items-center gap-1 text-xs text-gray-300">
                من <input type="time" className={`${inputClass} !w-28`} value={win[0]} onChange={(e) => setDay(d, list.map((w, j) => (j === i ? [e.target.value, w[1]] : w)))} />
                لـ <input type="time" className={`${inputClass} !w-28`} value={win[1]} onChange={(e) => setDay(d, list.map((w, j) => (j === i ? [w[0], e.target.value] : w)))} />
                {list.length > 1 ? (
                  <button type="button" className="rounded bg-red-500/15 px-2 text-red-200" onClick={() => setDay(d, list.filter((_, j) => j !== i))}>×</button>
                ) : null}
              </span>
            ))}
            {!closed && list.length < 2 ? (
              <button type="button" className="rounded-lg bg-white/5 px-2 py-1 text-[11px] text-gray-300" onClick={() => setDay(d, [...list, ["18:00", "23:00"]])}>+ فترة تانية</button>
            ) : null}
            {d === 0 && !closed ? (
              <button type="button" className="rounded-lg bg-white/5 px-2 py-1 text-[11px] text-gray-300" onClick={() => { const all: HoursForm = {}; for (let k = 0; k < 7; k += 1) all[String(k)] = list.map((w) => [...w]); onChange(all); }}>
                نفس المواعيد لكل الأيام
              </button>
            ) : null}
          </div>
        );
      })}
      <p className="text-[11px] text-gray-500">«00:00» في ميعاد القفل = لحد نص الليل. برا المواعيد دي الوجبات بتظهر «غير متوفرة دلوقتي»، والطلب المسبق بيفضل متاح.</p>
    </div>
  );
}
