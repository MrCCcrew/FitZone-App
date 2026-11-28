"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/lib/language";

const STORAGE_KEY = "fitzone_push_prompt_last_day";

function cairoDay(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${value("year")}-${value("month")}-${value("day")}`;
}
const hydrationDebugEnabled = process.env.NODE_ENV === "production" && process.env.HYDRATION_AUTH_DEBUG === "true";

function urlBase64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const base64 = (b64 + pad).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

async function swReady(ms = 8000): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("sw-timeout")), ms)
    ),
  ]);
}

export default function PushPromptModal() {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  const [visible, setVisible]   = useState(false);
  const [animIn, setAnimIn]     = useState(false);
  const [loading, setLoading]   = useState(false);
  const [done, setDone]         = useState(false);
  const [vapidKey, setVapidKey] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      hydrationDebugEnabled &&
      new URL(window.location.href).searchParams.get("hydrationDisable") === "push-prompt"
    ) return;

    if (!("Notification" in window)) return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;

    if (localStorage.getItem(STORAGE_KEY) === cairoDay()) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const showPrompt = () => {
      if (cancelled) return;
      timer = setTimeout(() => {
        if (cancelled) return;
        if (localStorage.getItem(STORAGE_KEY) === cairoDay()) return;
        localStorage.setItem(STORAGE_KEY, cairoDay());
        setVisible(true);
        requestAnimationFrame(() => setAnimIn(true));
      }, 3000);
    };

    if (!navigator.serviceWorker.controller) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    fetch("/api/push/subscribe")
      .then((response) => response.json())
      .then((data: { vapidPublicKey?: string }) => {
        if (!cancelled && data.vapidPublicKey) setVapidKey(data.vapidPublicKey);
      })
      .catch(() => {});

    swReady(5000)
      .then((reg) => reg.pushManager.getSubscription())
      .then((subscription) => {
        if (cancelled) return;
        if (subscription && Notification.permission === "granted") return;
        showPrompt();
      })
      .catch(() => {
        if (!cancelled) showPrompt();
      });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  function dismiss() {
    localStorage.setItem(STORAGE_KEY, cairoDay());
    setAnimIn(false);
    setTimeout(() => setVisible(false), 350);
  }

  async function enable() {
    setLoading(true);
    const killTimer = setTimeout(dismiss, 20000);
    try {
      let key = vapidKey;
      if (!key) {
        const ac = new AbortController();
        setTimeout(() => ac.abort(), 5000);
        const keyRes = await fetch("/api/push/subscribe", { signal: ac.signal });
        const data = (await keyRes.json()) as { vapidPublicKey?: string };
        key = data.vapidPublicKey ?? null;
      }
      if (!key) { dismiss(); return; }

      const perm = await Notification.requestPermission();
      if (perm !== "granted") { dismiss(); return; }

      const reg = await swReady(6000);

      const sub = await Promise.race([
        reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(key),
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("subscribe-timeout")), 8000)
        ),
      ]);

      const postAc = new AbortController();
      setTimeout(() => postAc.abort(), 5000);
      const saveResponse = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
        signal: postAc.signal,
      });
      if (!saveResponse.ok) {
        throw new Error("PUSH_SUBSCRIPTION_SAVE_FAILED");
      }

      clearTimeout(killTimer);
      setDone(true);
      localStorage.setItem(STORAGE_KEY, cairoDay());
      setTimeout(dismiss, 1800);
    } catch {
      dismiss();
    } finally {
      clearTimeout(killTimer);
      setLoading(false);
    }
  }

  if (!visible) return null;

  const benefits = lang === "ar"
    ? [["🎁", "عروض حصرية"], ["📅", "مواعيد الكلاسات"], ["⚡", "أخبار فورية"]]
    : [["🎁", "Exclusive Deals"], ["📅", "Class Schedules"], ["⚡", "Instant News"]];

  return (
    <>
      <div
        onClick={dismiss}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 1000,
          background: "rgba(0,0,0,.45)",
          opacity: animIn ? 1 : 0,
          transition: "opacity .35s ease",
        }}
      />

      <div
        style={{
          position: "fixed",
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 1001,
          display: "flex",
          justifyContent: "center",
          padding: "0 16px 24px",
          transform: animIn ? "translateY(0)" : "translateY(110%)",
          transition: "transform .4s cubic-bezier(.22,.85,.36,1)",
        }}
      >
        <div style={{
          background: "linear-gradient(160deg,#7A1048,#3A0B24)",
          border: "1px solid rgba(224,21,111,.35)",
          borderRadius: 22,
          padding: "26px 24px 22px",
          maxWidth: 440,
          width: "100%",
          boxShadow: "0 -8px 40px rgba(224,21,111,.18), 0 24px 60px rgba(0,0,0,.5)",
          textAlign: "center",
          fontFamily: "var(--fz-font, Cairo, sans-serif)",
        }}>

          {done ? (
            <div style={{ padding: "8px 0" }}>
              <div style={{ fontSize: 48, marginBottom: 10 }}>🎉</div>
              <div style={{ color: "#fff", fontWeight: 900, fontSize: 18 }}>
                {t("تم تفعيل الإشعارات!", "Notifications enabled!")}
              </div>
              <div style={{ color: "#c9b8c2", fontSize: 14, marginTop: 6 }}>
                {t("هتوصلك أول بأول كل العروض والمواعيد 🔔", "You'll get all deals and schedules instantly 🔔")}
              </div>
            </div>
          ) : (
            <>
              <div style={{
                width: 66,
                height: 66,
                borderRadius: "50%",
                background: "rgba(224,21,111,.15)",
                border: "1.5px solid rgba(224,21,111,.35)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 16px",
                fontSize: 30,
                boxShadow: "0 0 24px rgba(224,21,111,.2)",
              }}>
                🔔
              </div>

              <h3 style={{ color: "#fff", fontWeight: 900, fontSize: 19, marginBottom: 8, lineHeight: 1.3 }}>
                {t("فعّلي إشعارات FitZone", "Enable FitZone Notifications")}
              </h3>
              <p style={{ color: "#c9b8c2", fontSize: 14, lineHeight: 1.7, marginBottom: 22 }}>
                {lang === "ar" ? (
                  <>اعرفي أول بأول بـ<strong style={{ color: "#f5c542" }}> العروض الحصرية</strong>، مواعيد الكلاسات، وآخر الأخبار — مباشرة على جهازك.</>
                ) : (
                  <>Be the first to know about <strong style={{ color: "#f5c542" }}>exclusive deals</strong>, class schedules, and the latest news — straight to your device.</>
                )}
              </p>

              <div style={{ display: "flex", justifyContent: "center", gap: 20, marginBottom: 24 }}>
                {benefits.map(([icon, label]) => (
                  <div key={label} style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 20 }}>{icon}</div>
                    <div style={{ color: "#9ca3af", fontSize: 11, marginTop: 3, fontWeight: 600 }}>{label}</div>
                  </div>
                ))}
              </div>

              {Notification.permission === "denied" && (
                <p style={{
                  color: "#fbbf24",
                  fontSize: 13,
                  lineHeight: 1.7,
                  marginBottom: 14,
                }}>
                  {t(
                    "الإشعارات محظورة من إعدادات المتصفح. فعّلي الإذن من إعدادات الموقع ثم ارجعي لتفعيل الإشعارات.",
                    "Notifications are blocked. Allow them in your browser's site settings, then return to enable notifications."
                  )}
                </p>
              )}
              <button
                onClick={enable}
                disabled={loading || Notification.permission === "denied"}
                style={{
                  width: "100%",
                  padding: "13px",
                  borderRadius: 12,
                  border: "none",
                  background: "linear-gradient(135deg,#E0156F,#c2185b)",
                  color: "#fff",
                  fontWeight: 900,
                  fontSize: 15,
                  cursor: loading ? "wait" : "pointer",
                  opacity: loading ? 0.75 : 1,
                  boxShadow: "0 8px 24px rgba(224,21,111,.35)",
                  marginBottom: 10,
                  fontFamily: "inherit",
                  transition: "opacity .2s",
                }}
              >
                {loading ? t("⏳ جاري التفعيل...", "⏳ Enabling...") : t("🔔 فعّلي الإشعارات", "🔔 Enable Notifications")}
              </button>

              <button
                onClick={dismiss}
                disabled={loading}
                style={{
                  width: "100%",
                  padding: "10px",
                  borderRadius: 12,
                  border: "1px solid rgba(255,255,255,.1)",
                  background: "transparent",
                  color: "#9ca3af",
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                {t("ربما لاحقاً", "Maybe later")}
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
