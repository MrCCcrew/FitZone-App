"use client";
import { useLang } from "@/lib/language";

/** Two steps: play one game, then pick the gifts. */
export function StoreGiftStepProgress({ step }: { step: number }) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const playDone = step >= 3;
  const items = [
    { icon: "🎮", label: t("العبي", "Play"), done: playDone, active: !playDone },
    { icon: "🎁", label: t("اختاري هداياكي", "Pick your gifts"), done: false, active: playDone },
  ];
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "6px 0 8px" }}>
      <style>{`@keyframes sgspGlow{0%,100%{box-shadow:0 4px 12px rgba(224,21,111,.3),0 0 0 0 rgba(224,21,111,.25)}50%{box-shadow:0 4px 12px rgba(224,21,111,.3),0 0 0 7px rgba(224,21,111,0)}}
        @media (prefers-reduced-motion: reduce){.sgsp-active{animation:none !important}}`}</style>
      {items.map((s, i) => (
        <div key={s.label} style={{ display: "flex", alignItems: "center" }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}>
            <div className={s.active ? "sgsp-active" : ""} style={{
              width: 38, height: 38, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 900,
              background: s.done ? "linear-gradient(135deg,#22C55E,#15803D)" : s.active ? "linear-gradient(135deg,#FF4D97,#E0156F 60%,#B0105A)" : "#FFFFFF",
              border: s.done || s.active ? "2px solid #FFFFFF" : "2px solid #F5D0E0", color: "#fff",
              animation: s.active ? "sgspGlow 2s ease-in-out infinite" : "none",
            }}>{s.done ? "✓" : s.icon}</div>
            <span style={{ fontSize: 11, fontWeight: 800, fontFamily: "var(--fz-font, Cairo, sans-serif)", color: s.active ? "#B0105A" : s.done ? "#15803D" : "#9C7A8C" }}>{s.label}</span>
          </div>
          {i === 0 && (
            <div style={{ width: 64, height: 3, marginBottom: 20, borderRadius: 4, background: playDone ? "#22C55E" : "#F5D0E0", transition: "background .4s" }} />
          )}
        </div>
      ))}
    </div>
  );
}
