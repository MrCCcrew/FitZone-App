"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/lib/language";
import { PUSH_ASK_EVENT, takePushAskReason, type PushAskReason } from "@/lib/push-ask";

const STORAGE_KEY = "fitzone_push_prompt_last_at";
const LINKED_KEY = "fitzone_push_linked";
// The general invitation comes back only every few days (asking on every visit makes people say no for good).
// The strong moments — right after a booking, an order or a subscription — ask straight away (see push-ask.ts).
const REPEAT_MS = 3 * 24 * 60 * 60 * 1000;
// When the browser has blocked notifications the member must change site settings herself, so remind rarely.
const BLOCKED_REPEAT_MS = 14 * 24 * 60 * 60 * 1000;
// A first-time visitor sees the general invitation only after looking around a little.
const FIRST_ASK_DELAY_MS = 25 * 1000;

function lastShownAt(): number {
  try {
    return Number(localStorage.getItem(STORAGE_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

function markShown() {
  try {
    localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch {}
}

function isDue(): boolean {
  const gap = Notification.permission === "denied" ? BLOCKED_REPEAT_MS : REPEAT_MS;
  return Date.now() - lastShownAt() >= gap;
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

async function isAlreadyEnabled(): Promise<boolean> {
  if (Notification.permission !== "granted") return false;
  try {
    const reg = await swReady(5000);
    return Boolean(await reg.pushManager.getSubscription());
  } catch {
    return false;
  }
}

/**
 * A device that allowed notifications while signed out (or for another account) is linked to the
 * customer who is signed in now, so messages meant for her reach this phone. Once per visit.
 */
async function linkExistingSubscription() {
  try {
    if (Notification.permission !== "granted") return;
    if (sessionStorage.getItem(LINKED_KEY)) return;
    const session = (await fetch("/api/auth/session", { cache: "no-store" }).then((r) => r.json()).catch(() => null)) as { authenticated?: boolean } | null;
    if (!session?.authenticated) return;
    const reg = await swReady(5000);
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
    if (r.ok) sessionStorage.setItem(LINKED_KEY, "1");
  } catch {
    /* tried again next visit */
  }
}

export default function PushPromptModal() {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  const [visible, setVisible]   = useState(false);
  const [animIn, setAnimIn]     = useState(false);
  const [loading, setLoading]   = useState(false);
  const [done, setDone]         = useState(false);
  const [vapidKey, setVapidKey] = useState<string | null>(null);
  const [reason, setReason]     = useState<PushAskReason | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      hydrationDebugEnabled &&
      new URL(window.location.href).searchParams.get("hydrationDisable") === "push-prompt"
    ) return;

    if (!("Notification" in window)) return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;

    let cancelled = false;
    let showing = false;

    if (!navigator.serviceWorker.controller) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    fetch("/api/push/subscribe")
      .then((response) => response.json())
      .then((data: { vapidPublicKey?: string }) => {
        if (!cancelled && data.vapidPublicKey) setVapidKey(data.vapidPublicKey);
      })
      .catch(() => {});

    void linkExistingSubscription();

    const show = (why: PushAskReason | null) => {
      showing = true;
      markShown();
      setReason(why);
      setDone(false);
      setVisible(true);
      requestAnimationFrame(() => setAnimIn(true));
    };

    // General invitation: only every few days.
    const check = async () => {
      if (cancelled || showing || document.visibilityState !== "visible") return;
      if (!isDue()) return;
      if (await isAlreadyEnabled()) return;
      if (cancelled || showing || !isDue()) return;
      show(null);
    };

    // Right after a booking / order / subscription: ask now (unless blocked or already on).
    const askFor = async (why: PushAskReason) => {
      if (cancelled || showing) return;
      if (Notification.permission === "denied") return;
      if (await isAlreadyEnabled()) return;
      if (cancelled || showing) return;
      show(why);
    };
    const pending = takePushAskReason();
    const pendingTimer = pending ? setTimeout(() => void askFor(pending), 1500) : null;
    const onAsk = (e: Event) => {
      const why = (e as CustomEvent<PushAskReason>).detail;
      // The page may be about to change (payment, account): the next page asks instead.
      setTimeout(() => {
        if (takePushAskReason()) void askFor(why);
      }, 2500);
    };
    window.addEventListener(PUSH_ASK_EVENT, onAsk);

    const firstVisit = lastShownAt() === 0;
    const timer = setTimeout(() => void check(), firstVisit ? FIRST_ASK_DELAY_MS : 3000);
    const interval = setInterval(() => void check(), 5 * 60 * 1000);
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    const onClosed = () => { showing = false; };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("fitzone-push-prompt-closed", onClosed);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (pendingTimer) clearTimeout(pendingTimer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(PUSH_ASK_EVENT, onAsk);
      window.removeEventListener("fitzone-push-prompt-closed", onClosed);
    };
  }, []);

  function dismiss() {
    markShown();
    setAnimIn(false);
    setTimeout(() => {
      setVisible(false);
      window.dispatchEvent(new Event("fitzone-push-prompt-closed"));
    }, 350);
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
      try { sessionStorage.setItem(LINKED_KEY, "1"); } catch { /* fine */ }
      setDone(true);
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
                {reason === "booking"
                  ? t("تحبي نفكّرك بالكلاس؟ ⏰", "Want a reminder before your class? ⏰")
                  : reason === "order"
                    ? t("تحبي تتابعي طلبك؟ 🛵", "Want to follow your order? 🛵")
                    : reason === "subscription"
                      ? t("اشتراكك بدأ 💪", "Your membership has started 💪")
                      : t("فعّلي إشعارات FitZone", "Enable FitZone Notifications")}
              </h3>
              <p style={{ color: "#c9b8c2", fontSize: 14, lineHeight: 1.7, marginBottom: 22 }}>
                {reason === "booking" ? (
                  t("فعّلي الإشعارات وهنبعتلك تذكير قبل الكلاس بكام ساعة، ولو حصل أي تغيير في الميعاد هتعرفي على طول.", "Turn on notifications and we'll remind you a few hours before the class, and tell you right away if the time changes.")
                ) : reason === "order" ? (
                  t("فعّلي الإشعارات علشان تعرفي أول ما طلبك يتحرك، ولما المندوب يوصل ويتصل بيكي من غير ما تفوتي المكالمة.", "Turn on notifications to know when your order is on its way, and not miss the courier's call when he arrives.")
                ) : reason === "subscription" ? (
                  t("فعّلي الإشعارات علشان يوصلك تذكير بالكلاسات، وتنبيه قبل ما اشتراكك يخلص، وعروض المشتركات بس.", "Turn on notifications for class reminders, a heads-up before your membership ends, and members-only offers.")
                ) : lang === "ar" ? (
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
                    "الإشعارات مقفولة من المتصفح. دوسي على علامة القفل 🔒 جنب عنوان الموقع فوق ← الأذونات ← الإشعارات ← سماح، وبعدين افتحي الموقع تاني.",
                    "Notifications are blocked. Tap the lock 🔒 next to the site address → Permissions → Notifications → Allow, then reopen the site."
                  )}
                </p>
              )}
              <button
                onClick={Notification.permission === "denied" ? dismiss : enable}
                disabled={loading}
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
                {loading
                  ? t("⏳ جاري التفعيل...", "⏳ Enabling...")
                  : Notification.permission === "denied"
                    ? t("تمام، هفعّلها من الإعدادات", "OK, I'll allow them in settings")
                    : t("🔔 فعّلي الإشعارات", "🔔 Enable Notifications")}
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
