"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/language";
import { G } from "./gameTheme";

const CSS = `
@keyframes sbc-shake {
  0%,100%{transform:rotate(0deg) scale(1)}
  15%{transform:rotate(-8deg) scale(1.05)}
  30%{transform:rotate(8deg) scale(1.08)}
  45%{transform:rotate(-6deg) scale(1.06)}
  60%{transform:rotate(6deg) scale(1.04)}
  75%{transform:rotate(-3deg) scale(1.02)}
  90%{transform:rotate(3deg) scale(1.01)}
}
@keyframes sbc-lid-open {
  from{transform:rotateX(0deg);transform-origin:bottom center}
  to{transform:rotateX(-120deg);transform-origin:bottom center}
}
@keyframes sbc-sparkle {
  0%{opacity:0;transform:scale(0) translate(0,0)}
  50%{opacity:1}
  100%{opacity:0;transform:scale(1.5) translate(var(--tx),var(--ty))}
}
@keyframes sbc-glow {
  0%,100%{filter:drop-shadow(0 0 8px rgba(251,191,36,.4))}
  50%{filter:drop-shadow(0 0 24px rgba(251,191,36,.9))}
}
@media(prefers-reduced-motion:reduce){
  .sbc-chest{animation:none!important}
  .sbc-sparkle{animation:none!important}
}
`;

const SPARKLE_POSITIONS = [
  { tx: "-40px", ty: "-60px" }, { tx: "0px", ty: "-70px" }, { tx: "40px", ty: "-60px" },
  { tx: "-60px", ty: "-30px" }, { tx: "60px", ty: "-30px" }, { tx: "-50px", ty: "10px" },
  { tx: "50px", ty: "10px" }, { tx: "0px", ty: "-50px" },
];

type Props = { labelAr: string; labelEn?: string; onDone: () => void };

export function StoreBonusChest({ labelAr, labelEn, onDone }: Props) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const label = lang === "en" && labelEn ? labelEn : labelAr;

  const [phase, setPhase] = useState<"shake" | "open" | "done">("shake");

  useEffect(() => {
    const t1 = setTimeout(() => setPhase("open"), 1800);
    const t2 = setTimeout(() => setPhase("done"), 3200);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  return (
    <>
      <style>{CSS}</style>
      <div style={{ textAlign: "center", padding: "32px 0" }}>
        <p style={{ fontSize: 14, color: G.sub, fontWeight: 700, marginBottom: 24, fontFamily: "var(--fz-font, Cairo, sans-serif)" }}>
          {t("📦 عندك صندوق مكافآت إضافي!", "📦 You have a bonus rewards chest!")}
        </p>

        <div style={{ position: "relative", display: "inline-block" }}>
          {phase === "open" && SPARKLE_POSITIONS.map((sp, i) => (
            <div
              key={i}
              className="sbc-sparkle"
              style={{
                position: "absolute",
                top: "40%", left: "50%",
                width: 10, height: 10,
                borderRadius: "50%",
                background: i % 2 === 0 ? "#fbbf24" : "#f97316",
                // @ts-expect-error CSS custom property
                "--tx": sp.tx, "--ty": sp.ty,
                animation: `sbc-sparkle .8s ease-out ${i * 0.08}s both`,
                pointerEvents: "none",
              }}
            />
          ))}

          <div
            className="sbc-chest"
            style={{
              fontSize: 96,
              animation: phase === "shake"
                ? "sbc-shake .5s ease-in-out infinite, sbc-glow 1s ease-in-out infinite"
                : phase === "open"
                ? "sbc-glow .4s ease-in-out infinite"
                : "none",
              display: "inline-block",
              cursor: "default",
            }}
          >
            {phase === "open" || phase === "done" ? "📭" : "📦"}
          </div>
        </div>

        {phase === "done" && (
          <div style={{ marginTop: 24 }}>
            <div style={{
              display: "inline-block",
              background: G.card,
              border: `1px solid ${G.border}`,
              boxShadow: G.shadow,
              borderRadius: 12,
              padding: "10px 24px",
              fontSize: 17,
              fontWeight: 900,
              color: G.pinkText,
              fontFamily: "var(--fz-font, Cairo, sans-serif)",
              marginBottom: 20,
            }}>
              {label}
            </div>
            <br />
            <button
              onClick={onDone}
              style={{
                padding: "12px 36px",
                borderRadius: 999,
                border: "none",
                background: G.primaryBtn,
                color: "#fff",
                fontSize: 15,
                fontWeight: 900,
                cursor: "pointer",
                fontFamily: "var(--fz-font, Cairo, sans-serif)",
                boxShadow: "0 8px 22px rgba(224,21,111,.3)",
              }}
            >
              {t("تقدمي للأمام ←", "Proceed →")}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
