"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/language";
import { G } from "./gameTheme";

const SESSION_KEY = "fitzone-gift-game-popup-dismissed";

const CSS = `
@keyframes sgep-in {
  from{opacity:0;transform:translateY(60px) scale(.93)}
  to{opacity:1;transform:translateY(0) scale(1)}
}
@keyframes sgep-gift-bounce {
  0%,100%{transform:translateY(0)}
  50%{transform:translateY(-6px)}
}
@keyframes sgep-shine {
  0%{background-position:-200% center}
  100%{background-position:200% center}
}
@media(prefers-reduced-motion:reduce){
  .sgep-card{animation:none!important}
  .sgep-gift{animation:none!important}
}
`;

export function StoreGiftGameEntryPopup() {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [show, setShow] = useState(false);
  // Guest and signed-in visits are remembered separately, so a guest who was
  // sent to sign in still gets the invitation once she is signed in.
  const [key, setKey] = useState(SESSION_KEY);

  useEffect(() => {
    const check = async () => {
      try {
        const res = await fetch("/api/store/free-gifts/check", { cache: "no-store" });
        const { enabled, loggedIn } = await res.json() as { enabled: boolean; loggedIn?: boolean };
        const k = `${SESSION_KEY}:${loggedIn ? "member" : "guest"}`;
        setKey(k);
        let seen = false;
        try { seen = Boolean(sessionStorage.getItem(k)); } catch { /* storage blocked */ }
        if (enabled && !seen) setTimeout(() => setShow(true), 1500);
      } catch { /* ignore */ }
    };

    void check();
  }, []);

  const remember = () => {
    try { sessionStorage.setItem(key, "1"); } catch { /* storage blocked */ }
  };

  const dismiss = () => {
    remember();
    setShow(false);
  };

  const goPlay = () => {
    remember();
    window.location.href = "/store/free-gifts";
  };

  if (!show) return null;

  return (
    <>
      <style>{CSS}</style>
      <div
        onClick={dismiss}
        style={{
          position: "fixed", inset: 0,
          background: "rgba(43,15,30,.45)",
          backdropFilter: "blur(4px)",
          zIndex: 1200,
          display: "flex", alignItems: "flex-end", justifyContent: "center",
          padding: "0 0 24px",
        }}
      >
        <div
          className="sgep-card"
          onClick={e => e.stopPropagation()}
          style={{
            width: "100%", maxWidth: 420,
            background: "#FFFFFF",
            border: `1px solid ${G.border}`,
            boxShadow: "0 -10px 40px rgba(176,16,90,.18)",
            borderRadius: "24px 24px 20px 20px",
            padding: "28px 24px 24px",
            animation: "sgep-in .45s cubic-bezier(.4,0,.2,1) both",
            position: "relative",
            overflow: "hidden",
          }}
        >
          {/* Shimmer strip */}
          <div style={{
            position: "absolute", top: 0, left: 0, right: 0, height: 3,
            background: "linear-gradient(90deg,#E0156F,#c2185b,#f06292,#E0156F)",
            backgroundSize: "200% auto",
            animation: "sgep-shine 2s linear infinite",
          }} />

          <div style={{ display: "flex", justifyContent: "center", marginBottom: 6 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="sgep-gift"
              src="/game/fitty/fitty-hijab-idle.webp"
              alt={t("فيتي", "Fitty")}
              style={{ height: 150, width: "auto", animation: "sgep-gift-bounce 2.4s ease-in-out infinite", filter: "drop-shadow(0 10px 16px rgba(122,16,72,.25))" }}
            />
          </div>

          <h2 style={{
            textAlign: "center", fontSize: 20, fontWeight: 900,
            color: G.text, margin: "0 0 8px",
            fontFamily: "var(--fz-font, Cairo, sans-serif)",
          }}>
            {t("عندك هدايا مجانية في انتظارك!", "You have free gifts waiting for you!")}
          </h2>
          <p style={{
            textAlign: "center", fontSize: 14,
            color: G.sub, margin: "0 0 22px",
            fontFamily: "var(--fz-font, Cairo, sans-serif)", lineHeight: 1.7,
          }}>
            {t("العبي عجلة الحظ، اختاري كارت، وخدي منتجات مجانية مع طلبك 🎰", "Spin the wheel, pick a card, and get free products with your order 🎰")}
          </p>

          <button
            onClick={goPlay}
            style={{
              width: "100%", padding: "14px",
              borderRadius: 999, border: "none",
              background: G.primaryBtn,
              color: "#fff", fontSize: 16, fontWeight: 900,
              cursor: "pointer", fontFamily: "var(--fz-font, Cairo, sans-serif)",
              boxShadow: "0 6px 24px rgba(224,21,111,.45)",
              marginBottom: 10,
            }}
          >
            🎰 {t("ابدئي اللعبة الآن", "Play Now")}
          </button>

          <button
            onClick={dismiss}
            style={{
              width: "100%", padding: "10px",
              borderRadius: 999, border: `1px solid ${G.border}`,
              background: "transparent",
              color: G.pinkText, fontSize: 13, fontWeight: 700,
              cursor: "pointer", fontFamily: "var(--fz-font, Cairo, sans-serif)",
            }}
          >
            {t("لاحقاً", "Maybe later")}
          </button>
        </div>
      </div>
    </>
  );
}
