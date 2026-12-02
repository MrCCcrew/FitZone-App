"use client";
import { useLang } from "@/lib/language";
import { G } from "./gameTheme";

const CSS = `
@keyframes sgsb-slot-pop {
  0%{transform:scale(0);opacity:0}
  60%{transform:scale(1.2)}
  100%{transform:scale(1);opacity:1}
}
@keyframes sgsb-confirm-glow {
  0%,100%{box-shadow:0 0 0 0 rgba(224,21,111,0)}
  50%{box-shadow:0 0 0 8px rgba(224,21,111,.25)}
}
@media(prefers-reduced-motion:reduce){
  .sgsb-slot{animation:none!important}
  .sgsb-btn-ready{animation:none!important}
}
`;

type Product = { id: string; name: string; images: string | null };

type Props = {
  slots: number;
  selected: string[];
  products: Product[];
  onConfirm: () => void;
  confirming: boolean;
};

export function StoreGiftSlotsBar({ slots, selected, products, onConfirm, confirming }: Props) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const ready = selected.length >= slots;
  const remaining = slots - selected.length;

  const getImg = (id: string) => {
    const p = products.find(p => p.id === id);
    if (!p?.images) return null;
    try { const imgs = JSON.parse(p.images); return Array.isArray(imgs) ? imgs[0] : null; } catch { return null; }
  };

  const btnLabel = confirming
    ? t("⏳ جارٍ التأكيد...", "⏳ Confirming...")
    : ready
    ? `✅ ${t(`تأكيد ${slots} هدايا`, `Confirm ${slots} ${slots === 1 ? "Gift" : "Gifts"}`)}`
    : lang === "ar"
      ? `اختاري ${remaining} ${remaining === 1 ? "هدية" : "هدايا"} أخرى`
      : `Pick ${remaining} more ${remaining === 1 ? "gift" : "gifts"}`;

  return (
    <>
      <style>{CSS}</style>
      <div style={{
        position: "sticky",
        bottom: 0,
        left: 0,
        right: 0,
        background: "rgba(255,255,255,.92)",
        padding: "16px 16px 20px",
        zIndex: 100,
        backdropFilter: "blur(12px)",
        borderTop: `1px solid ${G.border}`,
        boxShadow: "0 -10px 30px rgba(176,16,90,.10)",
        borderRadius: "22px 22px 0 0",
      }}>
        <div style={{ display: "flex", gap: 8, justifyContent: "center", marginBottom: 14, flexWrap: "wrap" }}>
          {Array.from({ length: slots }, (_, i) => {
            const pid = selected[i];
            const img = pid ? getImg(pid) : null;
            const filled = !!pid;
            return (
              <div
                key={i}
                className={filled ? "sgsb-slot" : ""}
                style={{
                  width: 52, height: 52, borderRadius: 10,
                  border: filled ? `2px solid ${G.pink}` : `2px dashed ${G.border}`,
                  background: filled ? G.blush : G.cardSoft,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  overflow: "hidden", flexShrink: 0,
                  animation: filled ? "sgsb-slot-pop .4s ease-out both" : "none",
                  position: "relative",
                }}
              >
                {filled ? (
                  img
                    ? <img src={img} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    : <span style={{ fontSize: 22 }}>🎁</span>
                ) : (
                  <span style={{ fontSize: 11, color: G.muted, fontWeight: 700 }}>#{i + 1}</span>
                )}
                {filled && (
                  <div style={{ position: "absolute", top: 2, right: 2, width: 14, height: 14, borderRadius: "50%", background: "#16A34A", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 8 }}>✓</div>
                )}
              </div>
            );
          })}
        </div>

        <button
          onClick={onConfirm}
          disabled={!ready || confirming}
          className={ready && !confirming ? "sgsb-btn-ready" : ""}
          style={{
            width: "100%", maxWidth: 400, display: "block", margin: "0 auto",
            padding: "14px", borderRadius: 999, border: "none",
            background: ready && !confirming
              ? G.primaryBtn
              : G.border,
            color: ready && !confirming ? "#fff" : G.berry,
            fontSize: 16, fontWeight: 900, cursor: ready && !confirming ? "pointer" : "not-allowed",
            fontFamily: "var(--fz-font, Cairo, sans-serif)",
            boxShadow: ready ? "0 6px 24px rgba(224,21,111,.4)" : "none",
            animation: ready && !confirming ? "sgsb-confirm-glow 2s ease-in-out infinite" : "none",
            transition: "all .25s",
          }}
        >
          {btnLabel}
        </button>
        <p style={{ textAlign: "center", fontSize: 11, color: G.muted, marginTop: 8, fontFamily: "var(--fz-font, Cairo, sans-serif)" }}>
          {t("يمكنك إكمال طلب المتجر بدون المشاركة في الهدايا", "You can complete your order without participating in gifts")}
        </p>
      </div>
    </>
  );
}
