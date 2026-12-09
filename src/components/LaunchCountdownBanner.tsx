"use client";

import { useEffect, useState } from "react";

type Banner = {
  title: string;
  titleEn: string | null;
  subtitle: string | null;
  subtitleEn: string | null;
  launchAt: string;
};

/**
 * Countdown strip under the announcements bar (admin: Popup → countdown banner).
 * Disappears the moment the countdown ends; the linked item is then released by the server.
 */
export default function LaunchCountdownBanner({ lang }: { lang: "ar" | "en" | string }) {
  const [banner, setBanner] = useState<Banner | null>(null);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    fetch("/api/launch-banner", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { enabled?: boolean; banner?: Banner | null; serverNow?: string } | null) => {
        if (!alive || !d?.enabled || !d.banner) return;
        const server = d.serverNow ? Date.parse(d.serverNow) : NaN;
        setOffset(Number.isFinite(server) ? server - Date.now() : 0);
        setBanner(d.banner);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const end = banner ? Date.parse(banner.launchAt) : 0;
  const remaining = banner ? Math.max(0, end - (now + offset)) : 0;
  const finished = Boolean(banner) && remaining <= 0;

  useEffect(() => {
    if (!banner || finished) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [banner, finished]);

  useEffect(() => {
    if (!finished) return;
    // Ask the server to release the item now, then tell the pages it is available.
    const timer = window.setTimeout(() => {
      fetch("/api/launch-banner", { cache: "no-store" })
        .catch(() => null)
        .finally(() => window.dispatchEvent(new Event("fitzone-launch-released")));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [finished]);

  if (!banner || finished) return null;

  const en = lang === "en";
  const title = en ? banner.titleEn || banner.title : banner.title;
  const subtitle = en ? banner.subtitleEn || banner.subtitle : banner.subtitle;
  const s = Math.floor(remaining / 1000);
  const parts: Array<[number, string]> = [
    [Math.floor(s / 86400), en ? "d" : "يوم"],
    [Math.floor((s % 86400) / 3600), en ? "h" : "ساعة"],
    [Math.floor((s % 3600) / 60), en ? "m" : "دقيقة"],
    [s % 60, en ? "s" : "ثانية"],
  ];
  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div className="fz-launch" dir={en ? "ltr" : "rtl"} role="timer" aria-live="off">
      <div className="fz-launch-text">
        <b>⏳ {title}</b>
        {subtitle && <span>{subtitle}</span>}
      </div>
      <div className="fz-launch-clock" aria-label={en ? "Time left" : "الوقت المتبقي"}>
        {parts.map(([value, label], i) => (
          <div key={label} className="fz-launch-cell">
            <b>{pad(value)}</b>
            <small>{label}</small>
            {i < parts.length - 1 && <i>:</i>}
          </div>
        ))}
      </div>
      <style jsx>{`
        .fz-launch{display:flex;align-items:center;justify-content:center;gap:14px;flex-wrap:wrap;padding:7px 12px;background:linear-gradient(90deg,#fff0f6,#ffe1ee 50%,#fff0f6);border-bottom:1px solid #f5d0e0;font-family:var(--fz-font)}
        .fz-launch-text{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;justify-content:center;min-width:0}
        .fz-launch-text b{font-size:14px;font-weight:800;color:#b0105a}
        .fz-launch-text span{font-size:12px;color:#7a4a60}
        .fz-launch-clock{display:flex;align-items:center;gap:4px}
        .fz-launch-cell{position:relative;display:flex;flex-direction:column;align-items:center;min-width:40px;padding:3px 4px;border-radius:10px;background:#fff;border:1px solid #f5d0e0;box-shadow:0 2px 8px rgba(224,21,111,.08)}
        .fz-launch-cell b{font-size:16px;line-height:1.1;font-weight:800;color:#e0156f;font-variant-numeric:tabular-nums}
        .fz-launch-cell small{font-size:10px;color:#8a6274}
        .fz-launch-cell i{display:none}
        @media(max-width:600px){
          .fz-launch{gap:6px;padding:6px 8px}
          .fz-launch-text b{font-size:13px}
          .fz-launch-text span{display:none}
          .fz-launch-cell{min-width:34px;padding:2px 3px}
          .fz-launch-cell b{font-size:14px}
        }
      `}</style>
    </div>
  );
}
