"use client";
import { useLang } from "@/lib/language";
import { StoreGiftCountdown } from "./StoreGiftCountdown";
import { G } from "./gameTheme";

type Props = {
  expiresAt: string | null;
  onRulesClick: () => void;
};

export function StoreGiftGameHeader({ expiresAt, onRulesClick }: Props) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  return (
    <>
    <style>{`@media (max-width: 420px){.fzg-hide-xs{display:none}}`}</style>
    <div style={{
      display: "flex",
      minWidth: 0,
      alignItems: "center",
      justifyContent: "space-between",
      padding: "12px 16px 6px",
      flexWrap: "nowrap",
      gap: 8,
    }}>
      {/* Brand */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ width: 34, height: 34, borderRadius: 12, display: "inline-flex", alignItems: "center", justifyContent: "center", background: G.primaryBtn, color: "#fff", fontSize: 18, boxShadow: "0 6px 14px rgba(224,21,111,.3)" }}>🎁</span>
        <div>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 900, color: G.text, lineHeight: 1.2, fontFamily: G.font }}>
            FitZone
          </p>
          <p style={{ margin: 0, fontSize: 11, color: G.pinkText, fontWeight: 700, fontFamily: G.font }}>
            {t("هدايا مجانية", "Free Gifts")}
          </p>
        </div>
      </div>

      {/* Right side */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
        <StoreGiftCountdown expiresAt={expiresAt} />
        <button
          onClick={onRulesClick}
          aria-label={t("القواعد", "Rules")}
          style={{
            padding: "6px 10px",
            borderRadius: 999,
            border: `1px solid ${G.border}`,
            background: G.card,
            color: G.pinkText,
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
            fontFamily: "var(--fz-font, Cairo, sans-serif)",
          }}
        >
          <span aria-hidden="true">📋</span><span className="fzg-hide-xs"> {t("القواعد", "Rules")}</span>
        </button>
        <a
          href="/?page=shop"
          style={{
            padding: "6px 10px",
            borderRadius: 999,
            border: `1px solid ${G.border}`,
            background: G.card,
            color: G.pinkText,
            fontSize: 12,
            fontWeight: 700,
            textDecoration: "none",
            fontFamily: "var(--fz-font, Cairo, sans-serif)",
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          <span className="fzg-hide-xs">{t("المتجر", "Store")}</span><span aria-hidden="true">🛍️</span>
        </a>
      </div>
    </div>
    </>
  );
}
