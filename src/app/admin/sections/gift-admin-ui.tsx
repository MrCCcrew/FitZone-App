"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Shared pieces for the gift campaign and gift game admin pages (dark admin theme). */

export const card = "rounded-2xl border border-[#ffbcdb]/15 bg-[#1a0912] p-5";
export const input =
  "w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white placeholder:text-gray-500 outline-none transition-colors focus:border-pink-500";
export const label = "mb-1.5 block text-xs font-bold text-gray-400";
export const hint = "mt-1 text-[11px] leading-5 text-gray-500";

const CAIRO = "Africa/Cairo";

/** 12-hour Cairo date and time, e.g. "٥ ديسمبر ٢٠٢٦، ٩:٣٠ م". */
export function cairoDateTime(at: string | null | undefined) {
  if (!at) return "—";
  return new Intl.DateTimeFormat("ar-EG", {
    timeZone: CAIRO, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
  }).format(new Date(at));
}

function cairoParts(d: Date) {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: CAIRO, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return { y: g("year"), m: g("month"), d: g("day"), h: g("hour"), mi: g("minute") };
}

/** ISO -> value for <input type="datetime-local"> in Cairo time. */
export function isoToCairoInput(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const x = cairoParts(d);
  return `${x.y}-${x.m}-${x.d}T${x.h}:${x.mi}`;
}

/** <input type="datetime-local"> value read as Cairo time -> ISO (handles Egypt summer time). */
export function cairoInputToIso(v: string) {
  if (!v) return null;
  const [date, time = "00:00"] = v.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wantUtc = Date.UTC(y, m - 1, d, h, mi);
  let guess = wantUtc;
  for (let i = 0; i < 3; i++) {
    const x = cairoParts(new Date(guess));
    const shown = Date.UTC(+x.y, +x.m - 1, +x.d, +x.h, +x.mi);
    guess += wantUtc - shown;
  }
  return new Date(guess).toISOString();
}

export function money(n: number | null | undefined) {
  return `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(Number(n ?? 0))} ج.م`;
}

export function Switch({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-pink-600" : "bg-white/15"}`}
    >
      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "right-1" : "right-6"}`} />
    </button>
  );
}

export function ToggleRow({ title, desc, on, onChange }: { title: string; desc?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-white/5 bg-black/20 px-4 py-3">
      <div>
        <p className="text-sm font-bold text-white">{title}</p>
        {desc && <p className={hint}>{desc}</p>}
      </div>
      <Switch on={on} onChange={onChange} />
    </div>
  );
}

export function Section({ icon, title, desc, children, action }: { icon: ReactNode; title: string; desc?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className={card}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pink-500/15 text-pink-300">{icon}</span>
          <div>
            <h3 className="text-base font-black text-white">{title}</h3>
            {desc && <p className="mt-0.5 text-xs leading-5 text-gray-400">{desc}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export function Stat({ title, value, tone = "pink", sub }: { title: string; value: ReactNode; tone?: "pink" | "green" | "amber" | "gray" | "sky"; sub?: string }) {
  const color = { pink: "text-pink-300", green: "text-emerald-300", amber: "text-amber-300", gray: "text-gray-300", sky: "text-sky-300" }[tone];
  return (
    <div className="rounded-2xl border border-white/10 bg-[#1a0912] px-4 py-3">
      <p className="text-[11px] font-bold text-gray-400">{title}</p>
      <p className={`mt-1 text-2xl font-black ${color}`}>{value}</p>
      {sub && <p className="text-[11px] text-gray-500">{sub}</p>}
    </div>
  );
}

/** Sticky bottom bar: shows when there are unsaved changes. */
export function SaveBar({ dirty, saving, onSave, onReset, message }: {
  dirty: boolean; saving: boolean; onSave: () => void; onReset: () => void;
  message: { type: "ok" | "error"; text: string } | null;
}) {
  if (!dirty && !message) return null;
  return (
    <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-pink-500/30 bg-[#24101b]/95 px-4 py-3 shadow-2xl backdrop-blur">
      <p className={`text-sm font-bold ${message?.type === "error" ? "text-red-300" : message ? "text-emerald-300" : "text-pink-200"}`}>
        {message ? message.text : "فيه تعديلات لسه ما اتحفظتش"}
      </p>
      {dirty && (
        <div className="flex gap-2">
          <button type="button" onClick={onReset} disabled={saving} className="rounded-xl border border-white/15 px-4 py-2 text-sm font-bold text-gray-300 disabled:opacity-50">
            تراجع
          </button>
          <button type="button" onClick={onSave} disabled={saving} className="rounded-xl bg-pink-600 px-5 py-2 text-sm font-black text-white hover:bg-pink-700 disabled:opacity-50">
            {saving ? "بيحفظ…" : "حفظ التعديلات"}
          </button>
        </div>
      )}
    </div>
  );
}

export type AdminProduct = { id: string; name: string; images?: string[] | string | null; price?: number; isActive?: boolean; stock?: number };

export function thumbOf(images: AdminProduct["images"]): string | null {
  if (!images) return null;
  if (Array.isArray(images)) return images[0] ?? null;
  try {
    const parsed = JSON.parse(images) as unknown;
    return Array.isArray(parsed) && typeof parsed[0] === "string" ? parsed[0] : null;
  } catch {
    return null;
  }
}

function Thumb({ p, size = 36 }: { p: AdminProduct; size?: number }) {
  const t = thumbOf(p.images);
  return t ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={t} alt="" className="shrink-0 rounded-lg object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-lg bg-white/10 text-sm" style={{ width: size, height: size }}>🛍️</span>
  );
}

/** Single product picker with search. */
export function ProductPicker({ products, value, onChange, placeholder = "اختار منتج" }: {
  products: AdminProduct[]; value: string | null; onChange: (id: string | null) => void; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const selected = products.find((p) => p.id === value);
  const list = q.trim() ? products.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())) : products;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} className={`${input} flex items-center gap-2 text-right`}>
        {selected ? <><Thumb p={selected} size={28} /><span className="flex-1 truncate">{selected.name}</span></> : <span className="flex-1 text-gray-500">{placeholder}</span>}
        <span className="text-xs text-gray-500">▾</span>
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-[#140a10] shadow-2xl">
          <div className="sticky top-0 border-b border-white/5 bg-[#140a10] p-2">
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر باسم المنتج…" className={input} />
          </div>
          {value && (
            <button type="button" onClick={() => { onChange(null); setOpen(false); }} className="w-full border-b border-white/5 px-3 py-2 text-right text-xs text-gray-400 hover:bg-white/5">
              — من غير منتج —
            </button>
          )}
          {list.map((p) => (
            <button type="button" key={p.id} onClick={() => { onChange(p.id); setOpen(false); setQ(""); }}
              className={`flex w-full items-center gap-3 border-b border-white/5 px-3 py-2 text-right hover:bg-white/5 ${p.id === value ? "bg-pink-500/10" : ""}`}>
              <Thumb p={p} />
              <span className="flex-1 text-sm text-white">{p.name}</span>
              {p.id === value && <span className="text-pink-300">✓</span>}
            </button>
          ))}
          {list.length === 0 && <p className="p-4 text-center text-xs text-gray-500">مفيش نتايج</p>}
        </div>
      )}
    </div>
  );
}

/** Multi product picker: chips + searchable list. */
export function MultiProductPicker({ products, value, onChange, lockedIds = [] }: {
  products: AdminProduct[]; value: string[]; onChange: (ids: string[]) => void; lockedIds?: string[];
}) {
  const [q, setQ] = useState("");
  const chosen = new Set(value);
  const locked = new Set(lockedIds);
  const list = (q.trim() ? products.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())) : products).slice(0, 60);
  const toggle = (id: string) => onChange(chosen.has(id) ? value.filter((x) => x !== id) : [...value, id]);
  const shown = products.filter((p) => chosen.has(p.id) || locked.has(p.id));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {shown.length === 0 && <span className="text-xs text-amber-300">لسه مفيش منتجات هدايا — العميلة مش هتلاقي حاجة تختارها.</span>}
        {shown.map((p) => (
          <span key={p.id} className="flex items-center gap-2 rounded-full border border-pink-500/30 bg-pink-500/10 py-1 pe-1 ps-3 text-xs text-pink-100">
            <Thumb p={p} size={22} />
            {p.name}
            {locked.has(p.id) && !chosen.has(p.id)
              ? <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-gray-300">من صفحة المنتجات</span>
              : <button type="button" onClick={() => toggle(p.id)} className="flex h-5 w-5 items-center justify-center rounded-full bg-black/30 text-gray-300 hover:text-white" aria-label="شيل">×</button>}
          </span>
        ))}
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر على منتج وضيفه للهدايا…" className={input} />
      {q.trim() && (
        <div className="max-h-64 overflow-y-auto rounded-xl border border-white/10">
          {list.map((p) => (
            <button type="button" key={p.id} onClick={() => toggle(p.id)}
              className={`flex w-full items-center gap-3 border-b border-white/5 px-3 py-2 text-right hover:bg-white/5 ${chosen.has(p.id) ? "bg-pink-500/10" : ""}`}>
              <Thumb p={p} />
              <span className="flex-1 text-sm text-white">{p.name}</span>
              {p.stock !== undefined && p.stock <= 0 && <span className="text-[11px] text-red-300">خلصان</span>}
              <span className={`text-sm ${chosen.has(p.id) ? "text-pink-300" : "text-gray-600"}`}>{chosen.has(p.id) ? "✓" : "+"}</span>
            </button>
          ))}
          {list.length === 0 && <p className="p-4 text-center text-xs text-gray-500">مفيش نتايج</p>}
        </div>
      )}
    </div>
  );
}

export function Pager({ page, total, perPage, onPage }: { page: number; total: number; perPage: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-center gap-3 text-xs">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-lg border border-white/10 px-3 py-1 text-gray-300 disabled:opacity-40">السابق</button>
      <span className="text-gray-400">{page} من {pages}</span>
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className="rounded-lg border border-white/10 px-3 py-1 text-gray-300 disabled:opacity-40">التالي</button>
    </div>
  );
}

export const ORDER_STATUS_AR: Record<string, string> = {
  pending: "مستني", confirmed: "متأكد", preparing: "بيتجهز", ready_to_ship: "جاهز للشحن", shipped_to_courier: "مع الشحن",
  in_transit: "في الطريق", delivered: "اتسلّم", cancelled: "ملغي", returned: "مرتجع", refunded: "اترد",
};
