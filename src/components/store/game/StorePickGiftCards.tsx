"use client";
import { useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/language";
import { G } from "./gameTheme";

type Card = { type: string; icon?: string; labelAr: string; labelEn?: string };
type PickResult = { card: Card; allCards: (Card & { index: number })[] };

type Props = {
  onPick: (index: number) => Promise<PickResult>;
  onDone: (card: Card) => void;
};

const BACKS: [string, string][] = [["#FF4D97", "#B0105A"], ["#7A1048", "#3D0824"], ["#E0156F", "#7A1048"]];
const ICON: Record<string, string> = { wallet: "💳", points: "⭐", discount: "🏷️", free_shipping: "🚚", free_product: "🎁", bonus_chest: "💎" };

/**
 * The cards game: three face-down cards, she turns one and wins it.
 * The other two turn over afterwards so she sees what was there.
 */
export function StorePickGiftCards({ onPick, onDone }: Props) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [chosen, setChosen] = useState<number | null>(null);
  const [cards, setCards] = useState<(Card | null)[]>([null, null, null]);
  const [showOthers, setShowOthers] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const label = (c: Card) => (lang === "en" && c.labelEn ? c.labelEn : c.labelAr);

  const pick = async (i: number) => {
    if (chosen !== null) return;
    setChosen(i);
    setError(null);
    try { navigator.vibrate?.(15); } catch { /* not supported */ }
    try {
      const r = await onPick(i);
      const next: (Card | null)[] = [null, null, null];
      for (const c of r.allCards) next[c.index] = c;
      next[i] = r.card;
      setCards(next);
      timers.current.push(setTimeout(() => setShowOthers(true), 900));
      timers.current.push(setTimeout(() => onDone(r.card), 2000));
    } catch {
      setChosen(null);
      setError(t("حصلت مشكلة، جرّبي تاني", "Something went wrong, please try again"));
    }
  };

  return (
    <div style={{ textAlign: "center", fontFamily: G.font }}>
      <style>{`
        .spgc-card{width:min(27vw,118px);aspect-ratio:2/3;perspective:700px;cursor:pointer;-webkit-tap-highlight-color:transparent}
        .spgc-inner{position:relative;width:100%;height:100%;transform-style:preserve-3d;transition:transform .7s cubic-bezier(.3,1.3,.5,1)}
        .spgc-face{position:absolute;inset:0;border-radius:18px;backface-visibility:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:8px}
        .spgc-idle{animation:spgcFloat 2.8s ease-in-out infinite}
        .spgc-card:hover .spgc-inner{transform:translateY(-6px)}
        @keyframes spgcFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}
        @keyframes spgcWin{0%{box-shadow:0 0 0 0 rgba(224,21,111,.45)}100%{box-shadow:0 0 0 14px rgba(224,21,111,0)}}
        @media (prefers-reduced-motion: reduce){.spgc-idle{animation:none}.spgc-inner{transition:none}}
      `}</style>
      <h2 style={{ fontSize: 22, fontWeight: 900, color: G.text, margin: "4px 0 6px" }}>🃏 {t("اختاري كارت واحد", "Pick one card")}</h2>
      <p style={{ fontSize: 14, color: G.sub, margin: "0 0 22px" }}>
        {chosen === null ? t("الكارت اللي تقلبيه هو هديتك", "The card you turn is your prize") : t("بنقلب الكارت…", "Turning the card…")}
      </p>
      {error && <p style={{ margin: "0 auto 16px", maxWidth: 320, padding: "10px 14px", borderRadius: 12, background: G.dangerSoft, color: G.danger, fontWeight: 700, fontSize: 13 }}>⚠️ {error}</p>}
      <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
        {[0, 1, 2].map((i) => {
          const c = cards[i];
          const isChosen = chosen === i;
          const flipped = !!c && (isChosen || showOthers);
          const [b1, b2] = BACKS[i];
          return (
            <div key={i} className="spgc-card" onClick={() => void pick(i)} role="button" aria-label={t(`كارت ${i + 1}`, `Card ${i + 1}`)}
              style={{ opacity: chosen !== null && !isChosen && showOthers ? 0.55 : 1, cursor: chosen === null ? "pointer" : "default" }}>
              <div className={`spgc-inner${chosen === null ? " spgc-idle" : ""}`} style={{ transform: flipped ? "rotateY(180deg)" : undefined, animationDelay: `${i * 0.25}s` }}>
                <div className="spgc-face" style={{ background: `linear-gradient(150deg,${b1},${b2})`, border: "3px solid #fff", boxShadow: "0 12px 26px rgba(176,16,90,.25)", color: "#fff" }}>
                  <span style={{ fontSize: 34 }}>{isChosen && !c ? "⏳" : "❓"}</span>
                  <span style={{ fontSize: 12, fontWeight: 800 }}>{t("اقلبي", "Turn")}</span>
                </div>
                <div className="spgc-face" style={{ transform: "rotateY(180deg)", background: "#fff", border: `${isChosen ? 3 : 2}px solid ${isChosen ? G.pink : G.border}`, boxShadow: isChosen ? "0 12px 26px rgba(224,21,111,.25)" : "none", animation: isChosen && flipped ? "spgcWin 1s ease-out 0.7s 2" : undefined }}>
                  {c && <>
                    <span style={{ fontSize: 30 }}>{c.icon || ICON[c.type] || "🎁"}</span>
                    <span style={{ fontSize: 12, fontWeight: 900, color: isChosen ? G.pinkText : G.sub, lineHeight: 1.35 }}>{label(c)}</span>
                    {isChosen && <span style={{ fontSize: 10, fontWeight: 800, color: "#fff", background: G.pink, borderRadius: 999, padding: "2px 8px" }}>{t("هديتك", "Yours")}</span>}
                  </>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
