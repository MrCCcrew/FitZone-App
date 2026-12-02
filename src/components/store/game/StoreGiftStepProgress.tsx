"use client";
import { useLang } from "@/lib/language";

export function StoreGiftStepProgress({ step }: { step: number }) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  const STEPS = [
    { n: 1, icon: "🎰", label: t("اللفة", "Spin") },
    { n: 2, icon: "🃏", label: t("الكروت", "Cards") },
    { n: 3, icon: "🎁", label: t("الهدايا", "Gifts") },
  ];

  return (
    <>
      <style>{`
        @keyframes sgsp-glow {
          0%,100% { box-shadow: 0 4px 12px rgba(224,21,111,0.3), 0 0 0 0 rgba(224,21,111,0.25); }
          50%     { box-shadow: 0 4px 12px rgba(224,21,111,0.3), 0 0 0 7px rgba(224,21,111,0); }
        }
        @media (prefers-reduced-motion: reduce) {
          .sgsp-active { animation: none !important; }
        }
      `}</style>

      <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "6px 0 8px",
        gap: 0,
      }}>
        {STEPS.map((s, i) => {
          const done    = step > s.n;
          const active  = step === s.n;
          return (
            <div key={s.n} style={{ display: "flex", alignItems: "center" }}>
              {/* Circle */}
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}>
                <div
                  className={active ? "sgsp-active" : ""}
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: "50%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: done ? 16 : 18,
                    fontWeight: 900,
                    background: done
                      ? "linear-gradient(135deg,#22C55E,#15803D)"
                      : active
                      ? "linear-gradient(135deg,#FF4D97,#E0156F 60%,#B0105A)"
                      : "#FFFFFF",
                    border: active
                      ? "2px solid #FFFFFF"
                      : done
                      ? "2px solid #FFFFFF"
                      : "2px solid #F5D0E0",
                    color: done || active ? "#fff" : "#9C7A8C",
                    transition: "all 0.35s",
                    animation: active ? "sgsp-glow 2s ease-in-out infinite" : "none",
                    position: "relative",
                    overflow: "hidden",
                  }}
                >
                  {(active || done) && (
                    <div style={{
                      position: "absolute",
                      top: 0, left: 0, right: 0,
                      height: "48%",
                      background: "linear-gradient(180deg, rgba(255,255,255,0.18) 0%, transparent 100%)",
                      borderRadius: "50% 50% 0 0",
                      pointerEvents: "none",
                    }} />
                  )}
                  {done ? "✓" : s.icon}
                </div>
                <span style={{
                  fontSize: 11,
                  fontWeight: 800,
                  fontFamily: "var(--fz-font, Cairo, sans-serif)",
                  color: active ? "#B0105A"
                       : done   ? "#15803D"
                       : "#9C7A8C",
                  transition: "color 0.3s",
                  letterSpacing: "0.3px",
                }}>
                  {s.label}
                </span>
              </div>

              {/* Connector line */}
              {i < STEPS.length - 1 && (
                <div style={{
                  position: "relative",
                  width: 48,
                  height: 3,
                  marginBottom: 20,
                  borderRadius: 4,
                  background: "#F5D0E0",
                  overflow: "hidden",
                }}>
                  <div style={{
                    position: "absolute",
                    inset: 0,
                    borderRadius: 4,
                    background: "linear-gradient(90deg,#22C55E,#15803D)",
                    transform: `scaleX(${step > s.n ? 1 : step === s.n ? 0.5 : 0})`,
                    transformOrigin: "right",
                    transition: "transform 0.5s ease",
                  }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
