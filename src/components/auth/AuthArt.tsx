"use client";

import { useEffect, useState } from "react";
import "./auth-2027.css";

type Props = {
  lang?: string;
  variant?: "member" | "admin";
};

const WORDS = {
  member: {
    ar: ["طاقتك", "ثقتك", "قوّتك", "صحتك"],
    en: ["energy", "confidence", "strength", "health"],
  },
  admin: {
    ar: ["الاشتراكات", "الكلاسات", "المدفوعات", "التقارير"],
    en: ["memberships", "classes", "payments", "reports"],
  },
};

/** Animated brand panel shown beside every login / register form (2027 design). */
export default function AuthArt({ lang = "ar", variant = "member" }: Props) {
  const isAr = lang !== "en";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const words = WORDS[variant][isAr ? "ar" : "en"];
  const [wordIndex, setWordIndex] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setWordIndex((i) => (i + 1) % words.length), 2400);
    return () => window.clearInterval(id);
  }, [words.length]);

  const chips =
    variant === "admin"
      ? [
          { icon: "📊", text: t("تقارير لحظية", "Live reports") },
          { icon: "🗓️", text: t("الجدول والحجوزات", "Schedule & bookings") },
          { icon: "💳", text: t("المدفوعات والمحفظة", "Payments & wallet") },
        ]
      : [
          { icon: "🔥", text: t("كلاسات كل يوم", "Classes every day") },
          { icon: "💪", text: t("+500 مشتركة", "500+ members") },
          { icon: "⭐", text: t("مدربات محترفات", "Pro coaches") },
        ];

  return (
    <aside className="fz-auth-art" aria-hidden="true">
      <div className="fz-auth-mesh">
        <span className="b1" />
        <span className="b2" />
        <span className="b3" />
      </div>
      <div className="fz-auth-grid" />

      <div className="fz-auth-art-inner">

        {/* The real logo stays fixed; only the girl walks out, trains in the empty space and walks back. */}
        <div className="fz-brand" dir="ltr">
          <img className="fz-brand-text" src="/brand/logo-white-text.png" alt="FIT ZONE" />
          <div className="fz-brand-girl">
            <span className="fz-brand-spot" />
            <img className="fz-brand-raster" src="/brand/logo-white-girl.png" alt="" />
            <svg className="fz-brand-fig" viewBox="0 0 200 240" aria-hidden="true">
            <g className="fzm-body" fill="#fff" stroke="#fff" strokeLinecap="round">
              <g className="fzm-tL">
                <line x1="94" y1="124" x2="94" y2="170" strokeWidth="15" />
                <path d="M88 132 q6 6 12 0 M88 150 q6 6 12 0" stroke="#FF2D87" strokeWidth="2.5" fill="none" />
                <g className="fzm-sL">
                  <line x1="94" y1="170" x2="94" y2="210" strokeWidth="12" />
                  <ellipse cx="89" cy="214" rx="10" ry="5" stroke="none" />
                </g>
              </g>
              <g className="fzm-tR">
                <line x1="106" y1="124" x2="106" y2="170" strokeWidth="15" />
                <path d="M100 140 q6 6 12 0 M100 158 q6 6 12 0" stroke="#FF2D87" strokeWidth="2.5" fill="none" />
                <g className="fzm-sR">
                  <line x1="106" y1="170" x2="106" y2="210" strokeWidth="12" />
                  <ellipse cx="111" cy="214" rx="10" ry="5" stroke="none" />
                </g>
              </g>
              <g className="fzm-tor">
                <path d="M86 64 Q100 57 114 64 L108 104 Q112 116 111 129 L89 129 Q88 116 92 104 Z" stroke="none" />
                <rect x="95.5" y="50" width="9" height="14" rx="3" stroke="none" />
                <ellipse cx="100" cy="39" rx="12" ry="14" stroke="none" />
                <circle cx="100" cy="21" r="8" stroke="none" />
                <g className="fzm-aL">
                  <line x1="88" y1="66" x2="88" y2="100" strokeWidth="9" />
                  <g className="fzm-fL">
                    <line x1="88" y1="100" x2="88" y2="127" strokeWidth="8" />
                    <circle cx="88" cy="131" r="5" stroke="none" />
                  </g>
                </g>
                <g className="fzm-aR">
                  <line x1="112" y1="66" x2="112" y2="100" strokeWidth="9" />
                  <g className="fzm-fR">
                    <line x1="112" y1="100" x2="112" y2="127" strokeWidth="8" />
                    <circle cx="112" cy="131" r="5" stroke="none" />
                  </g>
                </g>
              </g>
            </g>
          </svg>
          </div>
        </div>

        <div className="fz-auth-headline">
          <span className="fz-auth-kicker">
            {variant === "admin" ? t("لوحة تحكم FIT ZONE", "FIT ZONE control panel") : t("نادي السيدات الأول في بني سويف", "Beni Suef's first women-only club")}
          </span>
          <h2>
            {variant === "admin" ? t("كل", "All your") : t("رحلتك لـ", "Your journey to")}
            <br />
            <span className="fz-auth-word" key={wordIndex}>
              {words[wordIndex]}
            </span>
            {variant === "admin" ? (
              <>
                <br />
                {t("في مكان واحد", "in one place")}
              </>
            ) : (
              <>
                <br />
                {t("تبدأ من هنا", "starts here")}
              </>
            )}
          </h2>
        </div>

        <div className="fz-auth-chips">
          {chips.map((c, i) => (
            <span key={c.text} className="fz-auth-chip" style={{ animationDelay: `${i * -1.6}s` }}>
              <i>{c.icon}</i>
              {c.text}
            </span>
          ))}
        </div>
      </div>

      <div className="fz-auth-marquee">
        <div>
          {Array.from({ length: 2 }).map((_, k) => (
            <span key={k}>
              FIT ZONE ✦ {t("رقص", "DANCE")} ✦ {t("يوجا", "YOGA")} ✦ {t("زومبا", "ZUMBA")} ✦ {t("بيلاتس", "PILATES")} ✦ {t("كارديو", "CARDIO")} ✦{" "}
            </span>
          ))}
        </div>
      </div>
    </aside>
  );
}
