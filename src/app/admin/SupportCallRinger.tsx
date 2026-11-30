"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Phone, PhoneIncoming, PhoneOff } from "lucide-react";

/**
 * Incoming "talk to staff" calls from AI Coach.
 * While any admin page is open (phone or laptop) it rings with the FitZone ringtone and shows
 * an accept / decline screen. Closed tabs and locked phones are reached by the call-style push
 * that the service worker shows (see public/sw.js and src/lib/support-call.ts).
 */

type IncomingCall = {
  sessionId: string;
  customerName: string | null;
  phone: string | null;
  lastMessage: string | null;
  requestedAt: string | null;
};

const DISMISSED_KEY = "fz-support-call-dismissed";
const DEVICE_KEY = "fz-support-call-device";

// ── FitZone ringtone (Web Audio, no file needed) ───────────────────────────────
let sharedCtx: AudioContext | null = null;
function audioCtx() {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) sharedCtx = new Ctor();
  return sharedCtx;
}
export function unlockSupportCallAudio() {
  const ctx = audioCtx();
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
}
function note(ctx: AudioContext, freq: number, at: number, length: number, gain = 0.32) {
  const out = ctx.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(gain, at + 0.015);
  out.gain.exponentialRampToValueAtTime(0.0001, at + length);
  out.connect(ctx.destination);
  for (const [type, mult, level] of [["sine", 1, 1], ["triangle", 2, 0.35], ["sine", 3, 0.12]] as const) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq * mult, at);
    g.gain.value = level;
    osc.connect(g).connect(out);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}
/** One ring: a bright rising "Fit-Zo-ne" triplet twice, then a high sparkle. ≈1.3s. */
export function playRingOnce() {
  const ctx = audioCtx();
  if (!ctx || ctx.state !== "running") return false;
  const t0 = ctx.currentTime + 0.02;
  const triplet = [659.25, 830.61, 987.77]; // E5 G#5 B5
  triplet.forEach((f, i) => note(ctx, f, t0 + i * 0.11, 0.22));
  triplet.forEach((f, i) => note(ctx, f * 1.1225, t0 + 0.42 + i * 0.11, 0.22)); // up a tone
  note(ctx, 1479.98, t0 + 0.86, 0.45, 0.22); // F#6 sparkle
  return true;
}

/** Short alert for the front desk: a soft "ding-dong" for a new signup, a bright fanfare for a new subscription. */
export function playNewCustomerChime(kind: "signup" | "subscription") {
  const ctx = audioCtx();
  if (!ctx || ctx.state !== "running") return false;
  const t0 = ctx.currentTime + 0.02;
  if (kind === "signup") {
    note(ctx, 880, t0, 0.35, 0.28); // A5
    note(ctx, 659.25, t0 + 0.26, 0.55, 0.28); // E5
  } else {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(ctx, f, t0 + i * 0.1, 0.3, 0.26)); // C E G C
    note(ctx, 1318.51, t0 + 0.48, 0.6, 0.22); // E6 sparkle
  }
  return true;
}

function readDismissed(): string[] {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(DISMISSED_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function urlBase64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

// ── Header button: turn ringing on for this device ─────────────────────────────
export function SupportCallDeviceButton({
  endpoint = "/api/chat/admin/call-device",
  storageKey = DEVICE_KEY,
  onLabel = "الرنة شغالة",
  offLabel = "فعّلي رنة المكالمات",
  title = "رنّة مكالمات الدعم على الجهاز ده",
  doneHint = "تمام — الجهاز ده هيرن لما عميلة تطلب موظفة.",
}: {
  endpoint?: string;
  storageKey?: string;
  onLabel?: string;
  offLabel?: string;
  title?: string;
  doneHint?: string;
} = {}) {
  const [state, setState] = useState<"off" | "on" | "busy" | "blocked">("off");
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(storageKey) === "1") setState("on");
    } catch {
      /* storage unavailable */
    }
    if (typeof Notification !== "undefined" && Notification.permission === "denied") setState("blocked");
  }, []);

  const enable = async () => {
    unlockSupportCallAudio();
    window.setTimeout(() => playRingOnce(), 120); // let them hear the ringtone once
    setState("busy");
    setHint(null);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setHint("الجهاز ده هيرن بس والصفحة مفتوحة (المتصفح مش بيدعم الإشعارات).");
        setState("on");
        window.localStorage.setItem(storageKey, "1");
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState("blocked");
        setHint("الإشعارات مقفولة من المتصفح، الرنة هتشتغل بس والصفحة مفتوحة.");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const keyRes = (await fetch("/api/push/subscribe").then((r) => r.json())) as { vapidPublicKey?: string };
      if (!keyRes.vapidPublicKey) throw new Error("no key");
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(keyRes.vapidPublicKey) }));
      const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      });
      if (!res.ok) throw new Error("save failed");
      window.localStorage.setItem(storageKey, "1");
      setState("on");
      setHint(doneHint);
    } catch {
      setState("off");
      setHint("ماقدرناش نفعّل الرنة على الجهاز ده، جرّبي تاني.");
    }
  };

  return (
    <div className="fz-call-device">
      <button
        type="button"
        onClick={() => void enable()}
        disabled={state === "busy"}
        className={`fz-call-device-btn${state === "on" ? " is-on" : ""}`}
        title={title}
      >
        <span aria-hidden="true">{state === "on" ? "🔔" : "🔕"}</span>
        <span className="fz-call-device-label">
          {state === "on" ? onLabel : state === "busy" ? "جارٍ التفعيل…" : offLabel}
        </span>
      </button>
      {hint ? <div className="fz-call-device-note" role="status">{hint}</div> : null}
    </div>
  );
}

// ── The ringing screen ──────────────────────────────────────────────────────────
export default function SupportCallRinger({ onAccept }: { onAccept: (sessionId: string) => void }) {
  const [calls, setCalls] = useState<IncomingCall[]>([]);
  const [accepting, setAccepting] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [, setTick] = useState(0);
  const dismissedRef = useRef<string[]>([]);
  const timerRef = useRef<number | null>(null);

  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/chat/admin/incoming", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { calls?: IncomingCall[] };
      const list = Array.isArray(data.calls) ? data.calls : [];
      setCalls(list.filter((c) => !dismissedRef.current.includes(c.sessionId)));
    } catch {
      /* offline — try again next tick */
    }
  }, []);

  useEffect(() => {
    dismissedRef.current = readDismissed();
    void poll();
    const schedule = () => {
      const delay = document.visibilityState === "visible" ? 5000 : 15000;
      timerRef.current = window.setTimeout(async () => {
        await poll();
        schedule();
      }, delay);
    };
    schedule();
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };
    const onGesture = () => unlockSupportCallAudio();
    const onSwMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === "fitzone-support-call") void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);
    navigator.serviceWorker?.addEventListener?.("message", onSwMessage);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
      navigator.serviceWorker?.removeEventListener?.("message", onSwMessage);
    };
  }, [poll]);

  const ringing = calls.length > 0;

  // Ring + vibrate + flash the tab title while a call waits.
  useEffect(() => {
    if (!ringing) return;
    const originalTitle = document.title;
    let flip = false;
    const ring = () => {
      const played = playRingOnce();
      setNeedsTap(!played);
      if (typeof navigator.vibrate === "function") navigator.vibrate([600, 250, 600]);
      flip = !flip;
      document.title = flip ? "📞 مكالمة دعم!" : originalTitle;
      setTick((n) => n + 1);
    };
    ring();
    const id = window.setInterval(ring, 2600);
    return () => {
      window.clearInterval(id);
      document.title = originalTitle;
      if (typeof navigator.vibrate === "function") navigator.vibrate(0);
    };
  }, [ringing]);

  if (!ringing) return null;
  const call = calls[0];
  const waitedSec = call.requestedAt ? Math.max(0, Math.round((Date.now() - new Date(call.requestedAt).getTime()) / 1000)) : 0;
  const waited = `${String(Math.floor(waitedSec / 60)).padStart(2, "0")}:${String(waitedSec % 60).padStart(2, "0")}`;
  const name = call.customerName?.trim() || "عميلة";

  const decline = () => {
    dismissedRef.current = [...dismissedRef.current, call.sessionId];
    try {
      window.sessionStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissedRef.current.slice(-50)));
    } catch {
      /* storage unavailable */
    }
    setCalls((list) => list.filter((c) => c.sessionId !== call.sessionId));
  };

  const accept = async () => {
    setAccepting(true);
    try {
      await fetch("/api/chat/admin/session", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: call.sessionId, assignToMe: true, mode: "live", status: "live" }),
      });
    } catch {
      /* still open the chat; staff can join from there */
    }
    setCalls([]);
    setAccepting(false);
    onAccept(call.sessionId);
  };

  return (
    <div className="fz-call" role="alertdialog" aria-modal="true" aria-label={`مكالمة دعم من ${name}`} onPointerDown={() => unlockSupportCallAudio()}>
      <div className="fz-call-card">
        <div className="fz-call-kicker"><PhoneIncoming size={14} strokeWidth={2.2} /> مكالمة دعم من AI Coach</div>
        <div className="fz-call-avatar">
          <span className="fz-call-wave" />
          <span className="fz-call-wave is-2" />
          <span className="fz-call-wave is-3" />
          <b>{name.charAt(0)}</b>
        </div>
        <h2 className="fz-call-name">{name}</h2>
        <p className="fz-call-sub">
          عايزة تكلم موظفة دلوقتي · مستنية من <span dir="ltr">{waited}</span>
        </p>
        {call.lastMessage ? <blockquote className="fz-call-msg">“{call.lastMessage}”</blockquote> : null}
        {needsTap ? (
          <button type="button" className="fz-call-sound" onClick={() => { unlockSupportCallAudio(); window.setTimeout(() => playRingOnce(), 60); }}>
            🔊 اضغطي لتشغيل صوت الرنة
          </button>
        ) : null}
        <div className="fz-call-actions">
          <button type="button" className="fz-call-btn is-decline" onClick={decline} disabled={accepting}>
            <span aria-hidden="true"><PhoneOff size={26} strokeWidth={2.2} /></span>
            <small>تجاهل</small>
          </button>
          <button type="button" className="fz-call-btn is-accept" onClick={() => void accept()} disabled={accepting}>
            <span aria-hidden="true"><Phone size={26} strokeWidth={2.2} /></span>
            <small>{accepting ? "جارٍ الفتح…" : "رد"}</small>
          </button>
        </div>
        {calls.length > 1 ? <div className="fz-call-more">+{calls.length - 1} مكالمة تانية مستنية</div> : null}
      </div>
    </div>
  );
}
