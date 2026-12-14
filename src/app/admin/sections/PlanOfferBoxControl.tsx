"use client";

import { useEffect, useState } from "react";

type BoxState = { enabled: boolean; extraDiscountPct: number; sold: number; pending: number };

let cache: Promise<Record<string, BoxState>> | null = null;
function loadBoxes(force = false) {
  if (!cache || force) {
    cache = fetch("/api/admin/plan-box", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => (d?.boxes ?? {}) as Record<string, BoxState>)
      .catch(() => ({}));
  }
  return cache;
}

/** Offer Box switch of one custom plan (عرض تخصيص): she buys it now from the plan's card and
 *  activates it later; the admin can add an extra discount on her price inside the Box. */
export default function PlanOfferBoxControl({ planId, birthYear }: { planId: string; birthYear: boolean }) {
  const [state, setState] = useState<BoxState | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [pct, setPct] = useState("0");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void loadBoxes().then((boxes) => {
      if (!alive) return;
      const s = boxes[planId] ?? { enabled: false, extraDiscountPct: 0, sold: 0, pending: 0 };
      setState(s);
      setEnabled(s.enabled);
      setPct(String(s.extraDiscountPct || 0));
    });
    return () => { alive = false; };
  }, [planId]);

  const dirty = state != null && (enabled !== state.enabled || Number(pct || 0) !== state.extraDiscountPct);

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/plan-box", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, enabled, extraDiscountPct: Number(pct || 0) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ ok: false, text: d?.error ?? "تعذر الحفظ." });
        return;
      }
      const next = { ...(state ?? { sold: 0, pending: 0 }), enabled: d.enabled, extraDiscountPct: d.extraDiscountPct } as BoxState;
      setState(next);
      void loadBoxes(true);
      setMsg({ ok: true, text: d.enabled ? "اتفعّل: زرار «احفظيه في صندوق العروض» ظاهر على الكارت." : "اتقفل صندوق العروض للعرض ده." });
    } finally {
      setSaving(false);
    }
  };

  if (!state) return null;
  const n = Number(pct || 0);

  return (
    <div className="mt-3 rounded-xl border border-[rgba(255,188,219,0.16)] bg-black/20 p-3">
      <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#fff4f8]">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 accent-[#ff4f93]" />
        إتاحة الشراء في Offer Box
      </label>
      {enabled && (
        <div className="mt-2 space-y-1 text-xs text-[#d7aabd]">
          <label className="flex items-center gap-2">
            خصم إضافي داخل الصندوق
            <input
              type="number"
              min={0}
              max={90}
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              className="w-16 rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-white"
            />
            %
          </label>
          <p className="leading-5">
            العميلة {birthYear ? "تكتب رقمها القومي و" : ""}تختار الشهور، وسعرها بيتحسب زي الاشتراك العادي
            {n > 0 ? ` وبعدين يتخصم ${n}%` : ""}، وتفعّله بعدين وتختار مواعيدها.
          </p>
        </div>
      )}
      {(state.sold > 0 || state.pending > 0) && (
        <p className="mt-1 text-xs text-[#d7aabd]">اتفعّل من الصندوق: {state.sold.toLocaleString("ar-EG")} — محجوز: {state.pending.toLocaleString("ar-EG")}</p>
      )}
      {dirty && (
        <button
          onClick={() => void save()}
          disabled={saving}
          className="mt-2 w-full rounded-lg bg-[#ff4f93] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
        >
          {saving ? "جاري الحفظ..." : "حفظ إعداد الصندوق"}
        </button>
      )}
      {msg && <p className={`mt-1 text-xs ${msg.ok ? "text-[#4ade80]" : "text-rose-300"}`}>{msg.text}</p>}
    </div>
  );
}
