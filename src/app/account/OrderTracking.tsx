"use client";

import { useState } from "react";

type Order = {
  id: string;
  status: string;
  createdAt: string;
  deliveredAt?: string | null;
  shippedAt?: string | null;
  trackingNumber?: string | null;
  courierName?: string | null;
  courierOnWay?: boolean;
  trackingUrl?: string | null;
  isClubPickup: boolean;
  history?: { status: string; at: string }[];
  returns?: { id: string; number: string; status: string; reason: string; refundMethod: string | null; refundAmount: number; adminNote: string | null; createdAt: string; items: { orderItemId: string; quantity: number }[] }[];
  items: { id?: string; name: string; quantity: number; price: number; size: string }[];
};

const RETURN_WINDOW_DAYS = 14;

const STEPS = [
  { key: "created", ar: "اتعمل الطلب", en: "Order placed", statuses: ["pending"] },
  { key: "confirmed", ar: "اتأكد", en: "Confirmed", statuses: ["confirmed"] },
  { key: "preparing", ar: "بيتجهّز", en: "Being prepared", statuses: ["preparing", "ready_to_ship"] },
  { key: "shipped", ar: "مع شركة الشحن", en: "With the courier", statuses: ["shipped_to_courier", "in_transit"] },
  { key: "delivered", ar: "وصل", en: "Delivered", statuses: ["delivered"] },
] as const;

const ORDER_RANK: Record<string, number> = {
  pending: 0,
  confirmed: 1,
  preparing: 2,
  ready_to_ship: 2,
  shipped_to_courier: 3,
  in_transit: 3,
  delivered: 4,
  returned: 4,
};

const REASONS = [
  { key: "wrong_size", ar: "المقاس مش مظبوط", en: "Wrong size" },
  { key: "damaged", ar: "وصل فيه عيب أو مكسور", en: "Damaged or defective" },
  { key: "not_as_described", ar: "مش زي الصور أو الوصف", en: "Not as described" },
  { key: "wrong_item", ar: "وصلني منتج غلط", en: "Wrong item" },
  { key: "changed_mind", ar: "غيّرت رأيي", en: "Changed my mind" },
  { key: "other", ar: "سبب تاني", en: "Other" },
];

const RETURN_STATUS: Record<string, { ar: string; en: string; tone: string }> = {
  requested: { ar: "مستني مراجعة", en: "Under review", tone: "is-wait" },
  approved: { ar: "اتوافق — هنكلمك للاستلام", en: "Approved — we will arrange pickup", tone: "is-ok" },
  rejected: { ar: "اترفض", en: "Rejected", tone: "is-no" },
  received: { ar: "استلمنا المرتجع", en: "Return received", tone: "is-ok" },
  refunding: { ar: "بنرجّعلك الفلوس", en: "Refund in progress", tone: "is-ok" },
  refunded: { ar: "رجعنالك الفلوس", en: "Refunded", tone: "is-done" },
  closed: { ar: "خلص", en: "Closed", tone: "is-done" },
};

function fmt(at: string | null | undefined, lang: "ar" | "en") {
  if (!at) return "";
  return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(at));
}

export default function OrderTracking({ order, lang, onChange }: { order: Order; lang: "ar" | "en"; onChange: (order: Order) => void }) {
  const t = (a: string, e: string) => (lang === "ar" ? a : e);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancelled = order.status === "cancelled";
  const rank = ORDER_RANK[order.status] ?? 0;
  const steps = order.isClubPickup ? STEPS.filter((s) => s.key !== "shipped") : STEPS;
  const when = (statuses: readonly string[], key: string) => {
    if (key === "created") return order.createdAt;
    if (key === "delivered" && order.deliveredAt) return order.deliveredAt;
    if (key === "shipped" && order.shippedAt) return order.shippedAt;
    const hit = (order.history ?? []).find((h) => statuses.includes(h.status));
    return hit?.at ?? null;
  };

  const returned = new Map<string, number>();
  for (const r of order.returns ?? []) {
    if (r.status === "rejected") continue;
    for (const i of r.items) returned.set(i.orderItemId, (returned.get(i.orderItemId) ?? 0) + i.quantity);
  }
  const deliveredAgo = order.deliveredAt ? (Date.now() - new Date(order.deliveredAt).getTime()) / 86400000 : null;
  const canReturn = order.status === "delivered" && deliveredAgo !== null && deliveredAgo <= RETURN_WINDOW_DAYS && order.items.some((i) => i.id && i.quantity - (returned.get(i.id) ?? 0) > 0);

  const submit = async () => {
    setError(null);
    const items = Object.entries(qty).filter(([, q]) => q > 0).map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
    if (!items.length) return setError(t("اختاري المنتجات والكمية", "Choose the items and quantity"));
    if (!reason) return setError(t("اختاري سبب الإرجاع", "Choose a reason"));
    setBusy(true);
    try {
      const res = await fetch("/api/me/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, reason, note, items }),
      });
      const data = (await res.json()) as { error?: string; id?: string; number?: string; status?: string };
      if (!res.ok || !data.id) throw new Error(data.error || t("تعذر إرسال الطلب", "Could not send the request"));
      onChange({
        ...order,
        returns: [
          { id: data.id, number: data.number ?? "", status: data.status ?? "requested", reason, refundMethod: null, refundAmount: 0, adminNote: null, createdAt: new Date().toISOString(), items },
          ...(order.returns ?? []),
        ],
      });
      setOpen(false);
      setQty({});
      setReason("");
      setNote("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fz-track">
      <div className="fz-track-head">
        <b>{t("تتبّع الطلب", "Order tracking")}</b>
        {order.trackingNumber ? (
          <span className="fz-track-no">
            {order.courierName ? `${order.courierName} · ` : ""}
            <span dir="ltr">{order.trackingNumber}</span>
            {order.trackingUrl ? (
              <a href={order.trackingUrl} target="_blank" rel="noopener noreferrer">{t("تتبّعي الشحنة ↗", "Track parcel ↗")}</a>
            ) : null}
          </span>
        ) : null}
      </div>

      {!cancelled && order.courierOnWay ? (
        <div className="fz-track-cancel" style={{ background: "rgba(34,211,238,.12)", color: "#0e7490" }}>
          {t("🛵 المندوب قبل طلبك وفي الطريق يستلمه من المحل", "🛵 A courier accepted your order and is on the way to pick it up")}
        </div>
      ) : null}
      {cancelled ? (
        <div className="fz-track-cancel">{t("الطلب ده اتلغى", "This order was cancelled")}</div>
      ) : (
        <ol className="fz-track-steps">
          {steps.map((step, index) => {
            const stepRank = STEPS.findIndex((s) => s.key === step.key);
            const reached = rank >= stepRank;
            const current = reached && (stepRank === rank || (rank === 4 && step.key === "delivered"));
            const at = reached ? when(step.statuses, step.key) : null;
            return (
              <li key={step.key} className={`${reached ? "is-done" : ""}${current ? " is-now" : ""}`}>
                <span className="fz-track-dot" aria-hidden="true">{reached ? "✓" : index + 1}</span>
                <span className="fz-track-label">{t(step.ar, step.en)}</span>
                {at ? <small>{fmt(at, lang)}</small> : null}
              </li>
            );
          })}
        </ol>
      )}
      {order.status === "returned" ? <div className="fz-track-cancel">{t("الطلب ده اترجع", "This order was returned")}</div> : null}

      {(order.returns ?? []).length ? (
        <div className="fz-returns">
          {(order.returns ?? []).map((r) => (
            <div key={r.id} className={`fz-return ${RETURN_STATUS[r.status]?.tone ?? ""}`}>
              <div>
                <b>{t("طلب إرجاع", "Return")} {r.number}</b>
                <small>{fmt(r.createdAt, lang)}</small>
              </div>
              <span className="fz-return-status">{t(RETURN_STATUS[r.status]?.ar ?? r.status, RETURN_STATUS[r.status]?.en ?? r.status)}</span>
              {r.status === "refunded" && r.refundAmount > 0 ? (
                <small>
                  {t("المبلغ", "Amount")}: {r.refundAmount} {t("ج.م", "EGP")} · {r.refundMethod === "wallet" ? t("على المحفظة", "to your wallet") : r.refundMethod === "cash" ? t("كاش", "cash") : t("لنفس طريقة الدفع", "to the original payment")}
                </small>
              ) : null}
              {r.adminNote ? <small>{r.adminNote}</small> : null}
            </div>
          ))}
        </div>
      ) : null}

      {canReturn && !open ? (
        <button type="button" className="fz-return-btn" onClick={() => setOpen(true)}>
          {t("↩ عايزة أرجّع منتج", "↩ Return an item")}
        </button>
      ) : null}
      {canReturn && deliveredAgo !== null ? (
        <small className="fz-return-hint">
          {t(`ممكن ترجعي خلال ${RETURN_WINDOW_DAYS} يوم من الاستلام (فاضل ${Math.max(0, Math.ceil(RETURN_WINDOW_DAYS - deliveredAgo))} يوم)`, `Returns are possible within ${RETURN_WINDOW_DAYS} days of delivery (${Math.max(0, Math.ceil(RETURN_WINDOW_DAYS - deliveredAgo))} days left)`)}
        </small>
      ) : null}

      {open ? (
        <div className="fz-return-form">
          <b>{t("اختاري اللي عايزة ترجّعيه", "Choose what to return")}</b>
          {order.items.map((item) => {
            if (!item.id) return null;
            const left = item.quantity - (returned.get(item.id) ?? 0);
            if (left <= 0) return null;
            const value = qty[item.id] ?? 0;
            return (
              <div key={item.id} className="fz-return-item">
                <span>
                  {item.name}
                  {item.size ? ` · ${item.size}` : ""}
                </span>
                <div className="fz-return-qty">
                  <button type="button" onClick={() => setQty((q) => ({ ...q, [item.id!]: Math.max(0, value - 1) }))} aria-label={t("أقل", "Less")}>−</button>
                  <b>{value}</b>
                  <button type="button" onClick={() => setQty((q) => ({ ...q, [item.id!]: Math.min(left, value + 1) }))} aria-label={t("أكتر", "More")}>+</button>
                </div>
              </div>
            );
          })}
          <div className="fz-return-reasons">
            {REASONS.map((r) => (
              <button key={r.key} type="button" className={reason === r.key ? "is-on" : ""} onClick={() => setReason(r.key)}>
                {t(r.ar, r.en)}
              </button>
            ))}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} placeholder={t("تفاصيل تساعدنا (اختياري)", "Anything that helps us (optional)")} />
          {error ? <div className="fz-return-error">{error}</div> : null}
          <div className="fz-return-actions">
            <button type="button" className="fz-return-send" disabled={busy} onClick={() => void submit()}>
              {busy ? t("جارٍ الإرسال…", "Sending…") : t("ابعتي طلب الإرجاع", "Send return request")}
            </button>
            <button type="button" className="fz-return-cancel" onClick={() => setOpen(false)}>
              {t("إلغاء", "Cancel")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
