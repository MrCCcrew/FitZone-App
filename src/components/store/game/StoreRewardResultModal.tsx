"use client";
import { useLang } from "@/lib/language";
import { G } from "./gameTheme";

const CSS = `
@keyframes srm-in {
  from{transform:scale(.7) translateY(40px);opacity:0}
  to{transform:scale(1) translateY(0);opacity:1}
}
@keyframes srm-glow {
  0%,100%{box-shadow:0 20px 50px rgba(176,16,90,.18)}
  50%{box-shadow:0 20px 60px rgba(224,21,111,.32)}
}
@keyframes srm-crown {
  0%,100%{transform:translateY(0) rotate(-5deg)}
  50%{transform:translateY(-8px) rotate(5deg)}
}
@media(prefers-reduced-motion:reduce){
  .srm-card{animation:none!important}
  .srm-crown{animation:none!important}
}
`;

type Reward = { type: string; value: number; labelAr: string; labelEn?: string };

const REWARD_ICONS: Record<string, string> = {
  wallet: "💳", points: "⭐", discount: "🏷️",
  free_shipping: "🚚", free_product: "🎁", bonus_chest: "📦",
};

export function StoreRewardResultModal({
  reward, onNext,
}: {
  reward: Reward | null;
  onNext: () => void;
}) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  if (!reward) return null;
  const label = lang === "en" && reward.labelEn ? reward.labelEn : reward.labelAr;

  return (
    <>
      <style>{CSS}</style>
      <div style={{ position: "fixed", inset: 0, background: G.overlay, backdropFilter: "blur(6px)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div
          className="srm-card"
          style={{
            background: G.card,
            border: `1px solid ${G.border}`,
            borderRadius: 24,
            padding: "32px 26px 26px",
            maxWidth: 340,
            width: "100%",
            textAlign: "center",
            animation: "srm-in .5s cubic-bezier(.4,0,.2,1) both, srm-glow 2s ease-in-out 0.5s infinite",
          }}
        >
          <div className="srm-crown" style={{ fontSize: 48, marginBottom: 8, animation: "srm-crown 2s ease-in-out infinite" }}>
            {REWARD_ICONS[reward.type] ?? "🎁"}
          </div>
          <div style={{ fontSize: 16, letterSpacing: 6, color: G.pink, marginBottom: 12 }}>★ ★ ★</div>
          <h2 style={{ fontSize: 24, fontWeight: 900, color: G.text, marginBottom: 6, fontFamily: G.font }}>
            {t("مبروك! 🎉", "Congrats! 🎉")}
          </h2>
          <p style={{ fontSize: 15, color: G.sub, fontWeight: 700, marginBottom: 10, fontFamily: G.font }}>
            {t("حصلتِ على:", "You won:")}
          </p>
          <div style={{
            background: G.blush,
            border: `1px solid ${G.border}`,
            borderRadius: 12,
            padding: "10px 20px",
            marginBottom: 28,
            fontSize: 18,
            fontWeight: 900,
            color: G.pinkText,
            fontFamily: G.font,
          }}>
            {label}
          </div>
          <p style={{ fontSize: 13, color: G.sub, margin: "-16px 0 22px", lineHeight: 1.7, fontFamily: G.font }}>
            {reward.type === "free_product" || reward.type === "bonus_chest"
              ? t("اتضافت هدايا زيادة تختاريها دلوقتي 🎁", "Extra gifts were added for you to pick now 🎁")
              : reward.type === "points" || reward.type === "wallet"
              ? t("بتنزل في حسابك أول ما تأكدي هداياكي", "Added to your account when you confirm your gifts")
              : t("بتتطبق على أوردر الهدايا", "Applied to your gifts order")}
          </p>
          <button
            onClick={onNext}
            style={{
              width: "100%", padding: "14px", borderRadius: 999,
              border: "none", background: G.primaryBtn,
              color: "#fff", fontSize: 16, fontWeight: 900,
              cursor: "pointer", fontFamily: "var(--fz-font, Cairo, sans-serif)",
              boxShadow: "0 8px 22px rgba(224,21,111,.32)",
            }}
          >
            {t("اختاري هداياكي 🎁", "Pick your gifts 🎁")}
          </button>
        </div>
      </div>
    </>
  );
}
