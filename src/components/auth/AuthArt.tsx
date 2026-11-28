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
            <img className="fz-brand-raster" src="/brand/logo-white-girl.png" alt="" draggable={false} />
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
