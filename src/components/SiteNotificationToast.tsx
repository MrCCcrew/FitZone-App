"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/lib/language";

type Item = { id: string; title: string; body: string; type: string; url?: string | null; isRead: boolean; createdAt: string };

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The newest unread message sent from the admin's push screen, shown once as a small card when the customer
 * opens the site. It reaches those who never turned notifications on; it stays in her account's notifications.
 * Skipped on a device that already gets push (she saw it there).
 */
export default function SiteNotificationToast() {
  const { lang } = useLang();
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [item, setItem] = useState<Item | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        if (typeof Notification !== "undefined" && Notification.permission === "granted") return;
        const r = await fetch("/api/notifications", { cache: "no-store" });
        if (!r.ok) return;
        const list = (await r.json()) as Item[];
        if (!Array.isArray(list)) return;
        const now = Date.now();
        const next = list.find((n) => n.type === "campaign" && !n.isRead && now - Date.parse(n.createdAt) < MAX_AGE_MS);
        if (next && !cancelled) {
          setItem(next);
          requestAnimationFrame(() => setShown(true));
        }
      } catch {
        /* not signed in or offline: nothing to show */
      }
    }, 4000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (!item) return null;

  const markRead = () =>
    fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId: item.id }),
      keepalive: true,
    }).catch(() => null);

  const close = () => {
    void markRead();
    setShown(false);
    setTimeout(() => setItem(null), 300);
  };
  const open = () => {
    void markRead();
    const url = item.url && item.url.startsWith("/") ? item.url : "/";
    setItem(null);
    window.location.href = url;
  };

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} className={`fz-snt${shown ? " is-in" : ""}`} role="status" aria-live="polite">
      <div className="fz-snt-icon">🔔</div>
      <div className="fz-snt-text">
        <b>{item.title}</b>
        <span>{item.body}</span>
        <div className="fz-snt-actions">
          {item.url && item.url !== "/" ? (
            <button type="button" className="fz-snt-open" onClick={open}>{t("شوفي التفاصيل", "See details")}</button>
          ) : null}
          <button type="button" className="fz-snt-later" onClick={close}>{t("تمام", "OK")}</button>
        </div>
      </div>
      <button type="button" className="fz-snt-x" onClick={close} aria-label={t("إغلاق", "Close")}>✕</button>
      <style jsx>{`
        .fz-snt{position:fixed;z-index:950;left:12px;right:12px;bottom:calc(84px + env(safe-area-inset-bottom));margin:0 auto;max-width:440px;display:flex;gap:12px;align-items:flex-start;padding:14px 14px 12px;border-radius:18px;background:#fff;border:1px solid #f5d0e0;box-shadow:0 14px 40px rgba(122,16,72,.18);font-family:var(--fz-font, inherit);transform:translateY(24px);opacity:0;transition:transform .35s cubic-bezier(.22,.85,.36,1),opacity .35s}
        .fz-snt.is-in{transform:none;opacity:1}
        .fz-snt-icon{flex-shrink:0;width:40px;height:40px;border-radius:12px;background:#fff0f6;display:flex;align-items:center;justify-content:center;font-size:20px}
        .fz-snt-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
        .fz-snt-text b{font-size:14px;color:#2a0a1c;font-weight:800}
        .fz-snt-text span{font-size:13px;color:#5b3a4c;line-height:1.6;white-space:pre-line;max-height:4.8em;overflow:hidden}
        .fz-snt-actions{display:flex;gap:8px;margin-top:8px}
        .fz-snt-open{border:0;border-radius:10px;padding:8px 14px;background:#e0156f;color:#fff;font-weight:800;font-size:13px;cursor:pointer;font-family:inherit}
        .fz-snt-later{border:1px solid #f5d0e0;border-radius:10px;padding:8px 14px;background:#fff;color:#7a5a6a;font-weight:700;font-size:13px;cursor:pointer;font-family:inherit}
        .fz-snt-x{flex-shrink:0;border:0;background:none;color:#b09aa6;font-size:14px;cursor:pointer;padding:2px}
        @media(min-width:900px){.fz-snt{bottom:24px;left:auto;right:24px;margin:0}}
        @media(prefers-reduced-motion:reduce){.fz-snt{transition:none}}
      `}</style>
    </div>
  );
}
