"use client";
import { useEffect } from "react";
import { useLang } from "@/lib/language";

/** Game moments. Names kept from the old bear mascot so the game logic did not change. */
export type MascotState =
  | "idle_chubby"
  | "spinning_excited"
  | "reward_happy"
  | "workout_transition"
  | "fit_success"
  | "pick_gifts";

type Props = { state: MascotState; size?: "xs" | "sm" | "md" | "lg"; layout?: "stack" | "row" };

const POSE: Record<MascotState, "idle" | "excited" | "happy" | "cheer" | "win"> = {
  idle_chubby: "idle",
  spinning_excited: "excited",
  reward_happy: "happy",
  workout_transition: "cheer",
  fit_success: "win",
  pick_gifts: "happy",
};

const SPEECH_AR: Record<MascotState, string> = {
  idle_chubby: "أهلًا! أنا فيتي 💖 يلا نلف العجلة ونكسب هدية؟",
  spinning_excited: "يلااا! العجلة بتلف… 🤞",
  reward_happy: "الله! كسبتي! 🎉",
  workout_transition: "كمّلي يا بطلة، فاضل خطوة! 💪",
  fit_success: "مبروك! هداياكي جاهزة 🏆",
  pick_gifts: "قربنا! اختاري هداياكي المجانية 🎁",
};
const SPEECH_EN: Record<MascotState, string> = {
  idle_chubby: "Hi! I'm Fitty 💖 Ready to spin for a gift?",
  spinning_excited: "Here we go… fingers crossed! 🤞",
  reward_happy: "Yay! You won! 🎉",
  workout_transition: "Keep going, champ — one more step! 💪",
  fit_success: "Congrats! Your gifts are ready 🏆",
  pick_gifts: "Almost there! Pick your free gifts 🎁",
};

const HEIGHT = { xs: 118, sm: 150, md: 230, lg: 300 } as const;
const ALL_POSES = ["idle", "excited", "happy", "cheer", "win"] as const;

/**
 * "Fitty" — the FitZone coach mascot (3D illustration, hijab version).
 * Each game moment shows its own pose with a soft pop, she gently floats, and a speech bubble talks to the customer.
 * Images are small WebP files with transparent background in /public/game/fitty.
 */
export function FittyMascot({ state, size = "md", layout = "stack" }: Props) {
  const { lang } = useLang();
  const pose = POSE[state];

  // Preload every pose once so switching never flashes.
  useEffect(() => {
    for (const p of ALL_POSES) {
      const img = new Image();
      img.src = `/game/fitty/fitty-hijab-${p}.webp`;
    }
  }, []);

  const h = HEIGHT[size];
  const text = lang === "en" ? SPEECH_EN[state] : SPEECH_AR[state];

  return (
    <div className={`fitty${layout === "row" ? " fitty-row" : ""}`} style={{ height: layout === "row" ? h : h + (size === "sm" ? 34 : 46) }} aria-live="polite">
      <style>{`
        .fitty{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;user-select:none;}
        .fitty-bubble{position:relative;max-width:280px;margin-bottom:6px;padding:8px 14px;border-radius:18px;background:#fff;border:1px solid #F5D0E0;
          color:#7A1048;font-weight:800;font-family:var(--fz-font,Cairo,sans-serif);text-align:center;line-height:1.5;
          box-shadow:0 8px 24px rgba(224,21,111,.25);backdrop-filter:blur(6px);animation:fittyBubble .35s ease-out both;}
        .fitty-bubble::after{content:"";position:absolute;bottom:-7px;left:50%;transform:translateX(-50%) rotate(45deg);width:14px;height:14px;background:#fff;border-radius:3px;}
        .fitty-stage{position:relative;display:flex;align-items:flex-end;justify-content:center;}
        .fitty-glow{position:absolute;bottom:2%;left:50%;width:70%;height:12%;transform:translateX(-50%);border-radius:50%;
          background:radial-gradient(closest-side,rgba(224,21,111,.35),transparent);filter:blur(4px);animation:fittyShadow 3.2s ease-in-out infinite;}
        .fitty-img{position:relative;height:100%;width:auto;filter:drop-shadow(0 14px 22px rgba(122,16,72,.28));animation:fittyFloat 3.2s ease-in-out infinite;will-change:transform;}
        .fitty-pop{animation:fittyPop .45s cubic-bezier(.2,1.4,.4,1) both;}
        .fitty-win .fitty-img{animation:fittyJump 1.1s ease-in-out infinite;}
        .fitty-row{flex-direction:row;align-items:center;justify-content:center;gap:4px;}
        .fitty-row .fitty-bubble{order:2;margin:0;max-width:min(58vw,260px);text-align:start;}
        .fitty-row .fitty-bubble::after{bottom:auto;top:50%;left:auto;inset-inline-start:-6px;transform:translateY(-50%) rotate(45deg);}
        @keyframes fittyFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
        @keyframes fittyJump{0%,100%{transform:translateY(0)}35%{transform:translateY(-14px)}55%{transform:translateY(0)}}
        @keyframes fittyShadow{0%,100%{opacity:.9;transform:translateX(-50%) scale(1)}50%{opacity:.6;transform:translateX(-50%) scale(.9)}}
        @keyframes fittyPop{0%{transform:scale(.86);opacity:.4}100%{transform:scale(1);opacity:1}}
        @keyframes fittyBubble{0%{transform:translateY(6px) scale(.95);opacity:0}100%{transform:none;opacity:1}}
        @media (prefers-reduced-motion: reduce){.fitty-img,.fitty-glow,.fitty-pop,.fitty-bubble{animation:none !important;}}
      `}</style>
      <div key={`b-${state}`} className="fitty-bubble" style={{ fontSize: size === "sm" || size === "xs" ? 12 : 13 }}>{text}</div>
      <div key={`p-${pose}`} className={`fitty-stage fitty-pop ${pose === "win" ? "fitty-win" : ""}`} style={{ height: h }}>
        <span className="fitty-glow" aria-hidden="true" />
        <img
          className="fitty-img"
          src={`/game/fitty/fitty-hijab-${pose}.webp`}
          alt={lang === "en" ? "Fitty, the FitZone coach" : "فيتي، مدربة فيت زون"}
          draggable={false}
          decoding="async"
        />
      </div>
    </div>
  );
}
