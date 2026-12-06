"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Pencil, Plus, ShieldCheck, UserCheck, UserX, X } from "lucide-react";
import { STORE_PERMISSION_GROUPS } from "@/lib/storefitzone/features";

/**
 * Settings → store team: who works from the store dashboard and what each one can open.
 * Accounts made here are staff accounts with store permissions only.
 */

type Member = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  jobTitle: string | null;
  isActive: boolean;
  storePermissions: string[];
  otherAccess: boolean;
  isAdmin: boolean;
  isMe: boolean;
  canEdit: boolean;
  createdAt: string;
};

type Draft = { id?: string; name: string; email: string; phone: string; jobTitle: string; password: string; permissions: string[]; isActive: boolean };

const EMPTY: Draft = { name: "", email: "", phone: "", jobTitle: "", password: "", permissions: [], isActive: true };

const LABEL = new Map(STORE_PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => [i.key as string, { label: i.label, color: g.color }])));

/** Ready-made sets for the usual jobs. */
const PRESETS: Array<{ label: string; perms: string[] }> = [
  { label: "موظف طلبات", perms: ["orders"] },
  { label: "مسؤول توصيل", perms: ["orders", "delivery-companies", "store-ops-shops"] },
  { label: "مسؤول محلات", perms: ["store-ops", "store-ops-shops", "suppliers"] },
  { label: "أمين مخزن", perms: ["inventory", "products"] },
  { label: "محاسب المتجر", perms: ["store-ops-finance", "store-ops-returns"] },
  { label: "مدير المتجر", perms: ["orders", "delivery-companies", "store-ops", "store-ops-shops", "suppliers", "products", "inventory", "store-campaigns", "store-free-gifts", "store-ops-returns", "store-ops-finance", "store-team"] },
];

const input =
  "w-full rounded-xl border border-[var(--sfz-line)] bg-[rgba(13,4,18,0.7)] px-3 py-2.5 text-sm text-white outline-none placeholder:text-[#8f6a7d] focus:border-[var(--sfz-pink-2)]";

export default function StoreTeam() {
  const [team, setTeam] = useState<Member[]>([]);
  const [grantable, setGrantable] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/storefitzone/team", { cache: "no-store" }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      setError((body as { error?: string }).error || "تعذر تحميل فريق المتجر");
    } else {
      const b = body as { team: Member[]; grantable: string[] };
      setTeam(b.team);
      setGrantable(b.grantable);
      setError("");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const openNew = () => {
    setFormError("");
    setDraft({ ...EMPTY });
  };
  const openEdit = (m: Member) => {
    setFormError("");
    setDraft({ id: m.id, name: m.name, email: m.email, phone: m.phone ?? "", jobTitle: m.jobTitle ?? "", password: "", permissions: m.storePermissions, isActive: m.isActive });
  };

  const toggle = (key: string) => {
    if (!draft || !grantable.includes(key)) return;
    setDraft({ ...draft, permissions: draft.permissions.includes(key) ? draft.permissions.filter((p) => p !== key) : [...draft.permissions, key] });
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setFormError("");
    const isNew = !draft.id;
    const payload = isNew
      ? { name: draft.name, email: draft.email, phone: draft.phone, jobTitle: draft.jobTitle, password: draft.password, permissions: draft.permissions }
      : { id: draft.id, name: draft.name, phone: draft.phone, jobTitle: draft.jobTitle, permissions: draft.permissions, isActive: draft.isActive, ...(draft.password ? { password: draft.password } : {}) };
    const res = await fetch("/api/admin/storefitzone/team", {
      method: isNew ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    const body = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
    setSaving(false);
    if (!res || !res.ok) {
      setFormError(body.error || "تعذر الحفظ، جرّب تاني");
      return;
    }
    setDraft(null);
    setNotice(isNew ? "اتعمل الحساب. ابعت للموظف الإيميل وكلمة المرور ولينك الدخول." : "اتحفظت التعديلات. هتشتغل عند الموظف من أول دخول جديد له.");
    void load();
  };

  const quickActive = async (m: Member, isActive: boolean) => {
    const res = await fetch("/api/admin/storefitzone/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: m.id, isActive }),
    }).catch(() => null);
    if (res?.ok) {
      setNotice(isActive ? `اتفعّل حساب ${m.name}` : `اتوقف حساب ${m.name}، ومش هيقدر يدخل تاني`);
      void load();
    } else {
      const body = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
      setNotice(body.error || "تعذر التعديل");
    }
  };

  const shown = team.filter((m) => showInactive || m.isActive);
  const inactiveCount = team.filter((m) => !m.isActive).length;

  if (loading) return <div className="p-6 text-center text-sm text-[var(--sfz-muted)]">جاري التحميل…</div>;
  if (error) return <div className="rounded-2xl border border-red-400/30 bg-red-950/30 p-5 text-sm text-red-200">{error}</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-black"><ShieldCheck size={20} className="text-[var(--sfz-pink-2)]" /> فريق المتجر والصلاحيات</h3>
          <p className="mt-1 text-xs text-[var(--sfz-muted)]">كل موظف بيشوف في اللوحة الأقسام اللي عنده صلاحيتها بس. الدخول من <b dir="ltr">fitzoneland.com/admin/login?next=/storefitzone</b></p>
        </div>
        <div className="flex items-center gap-2">
          {inactiveCount > 0 && (
            <button type="button" onClick={() => setShowInactive(!showInactive)} className="sfz-chip text-xs">
              {showInactive ? "إخفاء الموقوفين" : `الموقوفين (${inactiveCount})`}
            </button>
          )}
          <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-full bg-gradient-to-l from-[#ff2d87] to-[#c026d3] px-4 py-2.5 text-sm font-black text-white shadow-[0_10px_30px_rgba(255,45,135,0.35)]">
            <Plus size={16} /> مستخدم جديد
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/30 bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-100">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="إغلاق"><X size={14} /></button>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((m) => (
          <div key={m.id} className={`rounded-2xl border border-[var(--sfz-line)] bg-[rgba(30,8,34,0.6)] p-4 ${m.isActive ? "" : "opacity-60"}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#ff2d87] to-[#7c3aed] text-sm font-black">{m.name.trim().charAt(0) || "؟"}</span>
                <div>
                  <div className="font-black">
                    {m.name} {m.isMe && <span className="text-xs font-bold text-[var(--sfz-pink-2)]">(أنت)</span>}
                  </div>
                  <div className="text-xs text-[var(--sfz-muted)]" dir="ltr">{m.email}</div>
                  {m.jobTitle && <div className="text-xs text-[var(--sfz-muted)]">{m.jobTitle}</div>}
                </div>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-black ${m.isAdmin ? "bg-pink-500/20 text-pink-200" : m.isActive ? "bg-emerald-500/15 text-emerald-200" : "bg-zinc-500/20 text-zinc-300"}`}>
                {m.isAdmin ? "مدير الموقع" : m.isActive ? "نشط" : "موقوف"}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {m.isAdmin ? (
                <span className="rounded-full border border-pink-400/30 px-2.5 py-1 text-[11px] font-bold text-pink-100">كل الصلاحيات</span>
              ) : (
                m.storePermissions.map((p) => {
                  const l = LABEL.get(p);
                  return (
                    <span key={p} className="rounded-full border px-2.5 py-1 text-[11px] font-bold" style={{ borderColor: `${l?.color ?? "#999"}66`, color: l?.color ?? "#ddd", background: `${l?.color ?? "#999"}14` }}>
                      {l?.label ?? p}
                    </span>
                  );
                })
              )}
            </div>
            {m.otherAccess && <p className="mt-2 text-[11px] text-[var(--sfz-muted)]">عنده كمان صلاحيات في داشبورد الأدمن، ودي بتتعدل من إعدادات الأدمن.</p>}

            {m.canEdit && (
              <div className="mt-3 flex gap-2 border-t border-[var(--sfz-line)] pt-3">
                <button type="button" onClick={() => openEdit(m)} className="sfz-chip flex-1 justify-center py-2 text-xs"><Pencil size={14} /> تعديل</button>
                {m.isActive ? (
                  <button type="button" onClick={() => void quickActive(m, false)} className="sfz-chip justify-center py-2 text-xs text-red-200"><UserX size={14} /> إيقاف</button>
                ) : (
                  <button type="button" onClick={() => void quickActive(m, true)} className="sfz-chip justify-center py-2 text-xs text-emerald-200"><UserCheck size={14} /> تفعيل</button>
                )}
              </div>
            )}
          </div>
        ))}
        {shown.length === 0 && <div className="rounded-2xl border border-dashed border-[var(--sfz-line)] p-6 text-center text-sm text-[var(--sfz-muted)] md:col-span-2 xl:col-span-3">مفيش حد في فريق المتجر لسه.</div>}
      </div>

      {draft && (
        <div className="fixed inset-0 z-[3000] grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => !saving && setDraft(null)}>
          <div className="sfz-glass max-h-[92vh] w-full max-w-3xl overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h4 className="text-lg font-black">{draft.id ? `تعديل ${draft.name}` : "مستخدم جديد للوحة المتجر"}</h4>
              <button type="button" onClick={() => setDraft(null)} aria-label="إغلاق" className="sfz-chip p-2"><X size={16} /></button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-bold text-[var(--sfz-muted)]">الاسم
                <input className={input} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <label className="space-y-1 text-xs font-bold text-[var(--sfz-muted)]">الإيميل (للدخول)
                <input className={input} dir="ltr" type="email" value={draft.email} disabled={!!draft.id} onChange={(e) => setDraft({ ...draft, email: e.target.value })} placeholder="name@fitzoneland.com" />
              </label>
              <label className="space-y-1 text-xs font-bold text-[var(--sfz-muted)]">الموبايل
                <input className={input} dir="ltr" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
              </label>
              <label className="space-y-1 text-xs font-bold text-[var(--sfz-muted)]">الوظيفة
                <input className={input} value={draft.jobTitle} onChange={(e) => setDraft({ ...draft, jobTitle: e.target.value })} placeholder="مثلاً: مسؤول التوصيل" />
              </label>
              <label className="space-y-1 text-xs font-bold text-[var(--sfz-muted)] sm:col-span-2">
                <span className="flex items-center gap-1.5"><KeyRound size={13} /> {draft.id ? "كلمة مرور جديدة (سيبها فاضية لو مش هتغيّرها)" : "كلمة المرور (8 حروف على الأقل)"}</span>
                <input className={input} dir="ltr" type="password" autoComplete="new-password" value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} />
              </label>
            </div>

            <div className="mt-5">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-sm font-black">الصلاحيات</span>
                <span className="text-xs text-[var(--sfz-muted)]">اختيار سريع:</span>
                {PRESETS.filter((p) => p.perms.every((x) => grantable.includes(x))).map((p) => (
                  <button key={p.label} type="button" onClick={() => setDraft({ ...draft, permissions: p.perms })} className="rounded-full border border-[var(--sfz-line)] px-3 py-1 text-xs font-bold hover:border-[var(--sfz-pink-2)]">
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {STORE_PERMISSION_GROUPS.map((g) => (
                  <div key={g.title} className="rounded-2xl border p-3" style={{ borderColor: `${g.color}55`, background: `${g.color}0f` }}>
                    <div className="mb-2 text-sm font-black" style={{ color: g.color }}>{g.title}</div>
                    <div className="space-y-1.5">
                      {g.items.map((i) => {
                        const can = grantable.includes(i.key);
                        const on = draft.permissions.includes(i.key);
                        return (
                          <label key={i.key} className={`flex items-start gap-2.5 rounded-xl px-2 py-1.5 ${can ? "cursor-pointer hover:bg-white/5" : "cursor-not-allowed opacity-45"}`}>
                            <input type="checkbox" className="mt-1 h-4 w-4 accent-[#ff2d87]" checked={on} disabled={!can} onChange={() => toggle(i.key)} />
                            <span>
                              <span className="block text-sm font-bold">{i.label}</span>
                              <span className="block text-[11px] text-[var(--sfz-muted)]">{can ? i.hint : "مش من حقك تدي الصلاحية دي"}</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {draft.id && (
              <label className="mt-4 flex items-center gap-2 text-sm font-bold">
                <input type="checkbox" className="h-4 w-4 accent-[#ff2d87]" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} />
                الحساب نشط ويقدر يدخل
              </label>
            )}

            {formError && <div className="mt-4 rounded-xl border border-red-400/30 bg-red-950/40 px-3 py-2 text-sm text-red-200">{formError}</div>}

            <div className="mt-5 flex gap-2">
              <button type="button" disabled={saving} onClick={() => void save()} className="flex-1 rounded-xl bg-gradient-to-l from-[#ff2d87] to-[#c026d3] py-3 text-sm font-black text-white disabled:opacity-50">
                {saving ? "جاري الحفظ…" : draft.id ? "حفظ التعديلات" : "إنشاء الحساب"}
              </button>
              <button type="button" disabled={saving} onClick={() => setDraft(null)} className="sfz-chip justify-center px-6">إلغاء</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
