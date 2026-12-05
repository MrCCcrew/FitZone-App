"use client";
import { useCallback, useEffect, useState } from "react";
import { reloadPartnerCategories } from "../partner-categories-client";
import { TranslateButton } from "./TranslateButton";

type Row = {
  id: string;
  key: string;
  nameAr: string;
  nameEn: string | null;
  isActive: boolean;
  sortOrder: number;
  partnerCount: number;
};

const INPUT = "w-full rounded-xl border border-gray-700 bg-gray-800 px-4 py-2.5 text-sm text-white outline-none focus:border-pink-500";

/** Admin: add, rename, hide/show and order the partner categories. */
export default function PartnerCategoriesModal({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [newAr, setNewAr] = useState("");
  const [newEn, setNewEn] = useState("");
  const [editing, setEditing] = useState<{ id: string; nameAr: string; nameEn: string } | null>(null);

  const apply = useCallback(async (res: Response) => {
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setError((data as { error?: string } | null)?.error ?? "حصلت مشكلة، حاول تاني.");
      return false;
    }
    setRows(Array.isArray(data) ? (data as Row[]) : []);
    setError("");
    void reloadPartnerCategories();
    return true;
  }, []);

  useEffect(() => {
    let off = false;
    fetch("/api/admin/partner-categories", { cache: "no-store" })
      .then(async (res) => {
        if (off) return;
        if (!res.ok) {
          setError("الشاشة دي محتاجة تحديث قاعدة البيانات (migration) الأول.");
          return;
        }
        const data = (await res.json()) as Row[];
        if (!off) setRows(Array.isArray(data) ? data : []);
      })
      .catch(() => !off && setError("تعذر تحميل الفئات."))
      .finally(() => !off && setLoading(false));
    return () => {
      off = true;
    };
  }, []);

  const send = async (method: "POST" | "PATCH", body: object) => {
    setBusy(true);
    try {
      return await apply(
        await fetch("/api/admin/partner-categories", {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    } catch {
      setError("تعذر الاتصال، حاول تاني.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!newAr.trim()) {
      setError("اكتب اسم الفئة بالعربي.");
      return;
    }
    if (await send("POST", { nameAr: newAr, nameEn: newEn })) {
      setNewAr("");
      setNewEn("");
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    if (await send("PATCH", { id: editing.id, nameAr: editing.nameAr, nameEn: editing.nameEn })) setEditing(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-gray-700 bg-gray-900 p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black text-white">فئات الشركاء</h3>
          <button onClick={onClose} className="text-2xl leading-none text-gray-500 hover:text-white">×</button>
        </div>

        <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4 space-y-3">
          <div className="text-sm font-bold text-white">إضافة فئة جديدة</div>
          <div className="grid gap-3 md:grid-cols-2">
            <input value={newAr} onChange={(e) => setNewAr(e.target.value)} className={INPUT} placeholder="اسم الفئة بالعربي *" />
            <div className="flex gap-2">
              <input value={newEn} onChange={(e) => setNewEn(e.target.value)} className={`${INPUT} flex-1`} placeholder="Category name in English" dir="ltr" />
              <TranslateButton from={newAr} onTranslated={(t) => setNewEn(t)} />
            </div>
          </div>
          <button disabled={busy} onClick={() => void add()} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            + إضافة الفئة
          </button>
        </div>

        {error && <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-300">{error}</div>}

        {loading ? (
          <div className="py-10 text-center text-sm text-gray-400">جارٍ التحميل...</div>
        ) : (
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={r.id} className={`rounded-xl border border-gray-800 p-3 ${r.isActive ? "bg-gray-900/60" : "bg-gray-900/30 opacity-70"}`}>
                {editing?.id === r.id ? (
                  <div className="space-y-2">
                    <div className="grid gap-2 md:grid-cols-2">
                      <input value={editing.nameAr} onChange={(e) => setEditing({ ...editing, nameAr: e.target.value })} className={INPUT} />
                      <div className="flex gap-2">
                        <input value={editing.nameEn} onChange={(e) => setEditing({ ...editing, nameEn: e.target.value })} className={`${INPUT} flex-1`} dir="ltr" />
                        <TranslateButton from={editing.nameAr} onTranslated={(t) => setEditing({ ...editing, nameEn: t })} />
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button disabled={busy} onClick={() => void saveEdit()} className="rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">حفظ</button>
                      <button onClick={() => setEditing(null)} className="rounded-lg bg-gray-800 px-3 py-1.5 text-xs font-bold text-gray-300">إلغاء</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex-1 min-w-[160px]">
                      <div className="font-bold text-white">{r.nameAr}</div>
                      <div className="text-xs text-gray-400" dir="ltr">{r.nameEn || "—"}</div>
                    </div>
                    <span className="rounded-full bg-gray-800 px-2 py-0.5 text-xs text-gray-300">{r.partnerCount} شريك</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${r.isActive ? "bg-emerald-900/30 text-emerald-300" : "bg-gray-800 text-gray-400"}`}>
                      {r.isActive ? "ظاهرة" : "مخفية"}
                    </span>
                    <div className="flex gap-1">
                      <button disabled={busy || i === 0} onClick={() => void send("PATCH", { id: r.id, move: "up" })} className="rounded-lg bg-gray-800 px-2 py-1 text-xs text-gray-300 disabled:opacity-30" title="لفوق">▲</button>
                      <button disabled={busy || i === rows.length - 1} onClick={() => void send("PATCH", { id: r.id, move: "down" })} className="rounded-lg bg-gray-800 px-2 py-1 text-xs text-gray-300 disabled:opacity-30" title="لتحت">▼</button>
                      <button onClick={() => setEditing({ id: r.id, nameAr: r.nameAr, nameEn: r.nameEn ?? "" })} className="rounded-lg bg-gray-800 px-3 py-1 text-xs font-bold text-gray-200">تعديل</button>
                      <button disabled={busy} onClick={() => void send("PATCH", { id: r.id, isActive: !r.isActive })} className="rounded-lg bg-gray-800 px-3 py-1 text-xs font-bold text-gray-200 disabled:opacity-50">
                        {r.isActive ? "إخفاء" : "إظهار"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-gray-500">الفئة المخفية مش بتظهر في اختيار الفئة للشركاء الجداد، والشركاء اللي عليها بيفضلوا زي ما هم.</p>
      </div>
    </div>
  );
}
