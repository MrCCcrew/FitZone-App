"use client";
import { useLang } from "@/lib/language";
import { G } from "./gameTheme";

const CSS = `
@keyframes sgrm-in {
  from{opacity:0;transform:translateY(24px) scale(.96)}
  to{opacity:1;transform:translateY(0) scale(1)}
}
`;

const RULES_AR = [
  { icon: "🎮", text: "اختاري لعبة واحدة: تلفّي العجلة أو تقلبي كارت من 3." },
  { icon: "🏆", text: "اللي تكسبيه بيتضاف لهداياكي على طول." },
  { icon: "🎁", text: "اختاري منتجاتك المجانية بعدد الهدايا المتاح ليكي." },
  { icon: "✅", text: "بعد التأكيد الهدايا بتتضاف للسلة، وبتنزل مع أوردر متجر واحد." },
  { icon: "⏱", text: "الجلسة صالحة لمدة محدودة، واللعبة مرة واحدة كل 30 يوم." },
  { icon: "📦", text: "كل هدية قطعة واحدة، ومش قابلة للتحويل." },
];

const RULES_EN = [
  { icon: "🎮", text: "Choose one game: spin the wheel or turn one of 3 cards." },
  { icon: "🏆", text: "What you win is added to your gifts right away." },
  { icon: "🎁", text: "Pick your free products up to your number of gifts." },
  { icon: "✅", text: "After confirming, the gifts go to your cart and ship with one store order." },
  { icon: "⏱", text: "The session lasts a limited time, and you can play once every 30 days." },
  { icon: "📦", text: "Each gift is one piece and cannot be transferred." },
];

export function StoreGiftRulesModal({ onClose }: { onClose: () => void }) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const RULES = lang === "ar" ? RULES_AR : RULES_EN;

  return (
    <>
      <style>{CSS}</style>
      <div
        style={{
          position: "fixed", inset: 0,
          background: G.overlay,
          backdropFilter: "blur(6px)",
          zIndex: 1000,
          display: "flex", alignItems: "center", justifyContent: "center",
          padding: 20,
        }}
      >
        <div
          onClick={e => e.stopPropagation()}
          style={{
            background: G.card,
            border: `1px solid ${G.border}`,
            boxShadow: G.shadow,
            borderRadius: 22,
            padding: "28px 24px",
            maxWidth: 380,
            width: "100%",
            animation: "sgrm-in .35s cubic-bezier(.4,0,.2,1) both",
          }}
        >
          <h2 style={{ textAlign: "center", fontSize: 20, fontWeight: 900, color: G.text, marginBottom: 20, fontFamily: G.font }}>
            📋 {t("قواعد لعبة الهدايا", "Gift Game Rules")}
          </h2>

          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 24 }}>
            {RULES.map((r, i) => (
              <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                <span style={{ fontSize: 18, flexShrink: 0, marginTop: 1 }}>{r.icon}</span>
                <p style={{ margin: 0, fontSize: 13, color: G.sub, lineHeight: 1.6, fontFamily: "var(--fz-font, Cairo, sans-serif)" }}>
                  {r.text}
                </p>
              </div>
            ))}
          </div>

          <button
            onClick={onClose}
            style={{
              width: "100%",
              padding: "12px",
              borderRadius: 999,
              border: "none",
              background: G.primaryBtn,
              color: "#fff",
              fontSize: 15,
              fontWeight: 900,
              cursor: "pointer",
              fontFamily: "var(--fz-font, Cairo, sans-serif)",
            }}
          >
            {t("فهمت ✓", "Got it ✓")}
          </button>
        </div>
      </div>
    </>
  );
}
