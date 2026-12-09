"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { attachRemoteAudio, closeCall, formatDuration, getMicrophone, waitForCandidates, type IceServer } from "@/lib/webrtc-call";

type IncomingCall = {
  id: string;
  status: string;
  courierName: string;
  photoUrl: string | null;
  orderRef: string | null;
  offerSdp: string | null;
};
type Phase = "connecting" | "active" | "over";

const FAST_MS = 5_000;
const SLOW_MS = 90_000;

async function api<T>(path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T }> {
  try {
    const r = await fetch(path, body === undefined
      ? { cache: "no-store" }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = (await r.json().catch(() => ({}))) as T;
    return { ok: r.ok, status: r.status, data };
  } catch {
    return { ok: false, status: 0, data: {} as T };
  }
}

function ring() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = i ? 480 : 440;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.45;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.35, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      osc.start(t);
      osc.stop(t + 0.42);
    }
    setTimeout(() => void ctx.close().catch(() => null), 1500);
  } catch {
    /* the browser may block sound before a tap */
  }
  try { navigator.vibrate?.([600, 300, 600]); } catch { /* optional */ }
}

/**
 * The customer's side of a call from her order's courier: he calls from his app, the site rings here
 * (and her phone gets a notification). Checks often only while one of her orders is with a courier.
 */
export default function CourierCallReceiver({ signedIn, lang }: { signedIn: boolean; lang: "ar" | "en" | string }) {
  const en = lang === "en";
  const t = (ar: string, e: string) => (en ? e : ar);
  const [incoming, setIncoming] = useState<IncomingCall | null>(null);
  const [handled, setHandled] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [who, setWho] = useState<string>("");
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [watch, setWatch] = useState(false);
  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const activeId = useRef<string | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const check = useCallback(async () => {
    if (!signedIn || activeId.current) return;
    const r = await api<{ call: IncomingCall | null; watch?: boolean }>("/api/me/courier-call");
    if (!r.ok) {
      if (r.status === 401) setWatch(false);
      return;
    }
    setWatch(Boolean(r.data.watch));
    const c = r.data.call;
    setIncoming(c && c.status === "ringing" && c.offerSdp ? c : null);
  }, [signedIn]);

  // Rare checks normally; every few seconds while an order is on its way.
  useEffect(() => {
    if (!signedIn) return;
    const first = setTimeout(() => void check(), 1500);
    const timer = setInterval(() => { if (document.visibilityState === "visible") void check(); }, watch ? FAST_MS : SLOW_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisible);
    // The notification (service worker) tells open pages straight away.
    const onMessage = (e: MessageEvent) => { if ((e.data as { type?: string } | null)?.type === "fitzone-courier-call") void check(); };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [signedIn, watch, check]);

  const ringing = incoming && incoming.id !== handled && phase === null ? incoming : null;

  useEffect(() => {
    if (!ringing) return;
    ring();
    const timer = setInterval(ring, 2500);
    return () => {
      clearInterval(timer);
      try { navigator.vibrate?.(0); } catch { /* optional */ }
    };
  }, [ringing]);

  useEffect(() => {
    if (phase !== "active") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => () => {
    if (poll.current) clearInterval(poll.current);
    closeCall(pc.current, mic.current, audio.current);
  }, []);

  const finish = (message: string) => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
    closeCall(pc.current, mic.current, audio.current);
    pc.current = null;
    mic.current = null;
    audio.current = null;
    activeId.current = null;
    setNote(message);
    setPhase("over");
    setTimeout(() => { setPhase(null); setNote(null); }, 2500);
  };

  const answer = async (c: IncomingCall) => {
    setHandled(c.id);
    setWho(c.courierName);
    setPhase("connecting");
    setSeconds(0);
    setMuted(false);
    activeId.current = c.id;
    try {
      mic.current = await getMicrophone();
    } catch {
      await api("/api/me/courier-call", { id: c.id, action: "decline" });
      finish(t("لازم تسمحي للموقع يستخدم المايك علشان تردي. تقدري تكلمي المندوب من موبايلك.", "Allow the microphone to answer. You can call the courier from your phone."));
      return;
    }
    try {
      const ice = await api<{ iceServers?: IceServer[] }>("/api/me/courier-call?ice=1");
      if (!c.offerSdp) return finish(t("المكالمة خلصت", "The call has ended"));
      const peer = new RTCPeerConnection({ iceServers: ice.data.iceServers ?? [] });
      pc.current = peer;
      audio.current = attachRemoteAudio(peer);
      mic.current.getTracks().forEach((track) => peer.addTrack(track, mic.current!));
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") setPhase("active");
        if (peer.connectionState === "failed") {
          void api("/api/me/courier-call", { id: c.id, action: "end" });
          finish(t("الاتصال اتقطع", "The call dropped"));
        }
      };
      await peer.setRemoteDescription({ type: "offer", sdp: c.offerSdp });
      await peer.setLocalDescription(await peer.createAnswer());
      await waitForCandidates(peer);
      const r = await api("/api/me/courier-call", { id: c.id, action: "answer", answerSdp: peer.localDescription?.sdp });
      if (!r.ok) return finish(t("المكالمة خلصت", "The call has ended"));
      // The courier hanging up shows here.
      poll.current = setInterval(async () => {
        const s = await api<{ call: { id: string; status: string } | null }>(`/api/me/courier-call?id=${encodeURIComponent(c.id)}`);
        if (!s.ok || activeId.current !== c.id) return;
        if (!s.data.call || !["ringing", "active"].includes(s.data.call.status)) finish(t("المكالمة خلصت", "The call has ended"));
      }, 2000);
    } catch {
      void api("/api/me/courier-call", { id: c.id, action: "end" });
      finish(t("ماقدرناش نوصل المكالمة", "Could not connect the call"));
    }
  };

  const decline = async (c: IncomingCall) => {
    setHandled(c.id);
    setIncoming(null);
    await api("/api/me/courier-call", { id: c.id, action: "decline" });
  };

  const hangUp = async () => {
    const id = activeId.current;
    finish(t("المكالمة خلصت", "The call has ended"));
    if (id) await api("/api/me/courier-call", { id, action: "end" });
  };

  const toggleMute = () => {
    const next = !muted;
    mic.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMuted(next);
  };

  if (!ringing && phase === null) return null;
  const name = ringing?.courierName ?? who;
  const status = ringing
    ? t("مندوب التوصيل بيتصل بيكي", "Your delivery courier is calling")
    : phase === "connecting"
      ? t("جاري التوصيل…", "Connecting…")
      : phase === "active"
        ? formatDuration(seconds)
        : note;
  return (
    <div dir={en ? "ltr" : "rtl"} className="fz-cc" role="dialog" aria-modal="true" aria-label={t("مكالمة من المندوب", "Call from the courier")}>
      <div className="fz-cc-top">
        <div className="fz-cc-label">🛵 {t("مكالمة من مندوب التوصيل", "Call from your delivery courier")}</div>
        <div className={`fz-cc-avatar${ringing ? " is-ringing" : ""}`}>
          {ringing?.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={ringing.photoUrl} alt="" />
          ) : (
            <Phone size={46} />
          )}
        </div>
        <div className="fz-cc-name">{name}</div>
        {ringing?.orderRef ? <div className="fz-cc-ref">{t("طلب", "Order")} ORD-{ringing.orderRef}</div> : null}
        <div className={phase === "active" ? "fz-cc-timer" : "fz-cc-status"}>{status}</div>
      </div>
      {ringing ? (
        <div className="fz-cc-actions">
          <button type="button" onClick={() => void decline(ringing)} className="fz-cc-btn">
            <span className="fz-cc-round is-red"><PhoneOff size={26} /></span>{t("رفض", "Decline")}
          </button>
          <button type="button" onClick={() => void answer(ringing)} className="fz-cc-btn">
            <span className="fz-cc-round is-green is-bounce"><Phone size={26} /></span>{t("رد", "Answer")}
          </button>
        </div>
      ) : phase === "connecting" || phase === "active" ? (
        <div className="fz-cc-actions">
          <button type="button" onClick={toggleMute} className="fz-cc-btn">
            <span className={`fz-cc-round ${muted ? "is-amber" : "is-soft"}`}>{muted ? <MicOff size={26} /> : <Mic size={26} />}</span>
            {muted ? t("شغّلي المايك", "Unmute") : t("كتم", "Mute")}
          </button>
          <button type="button" onClick={() => void hangUp()} className="fz-cc-btn">
            <span className="fz-cc-round is-red"><PhoneOff size={26} /></span>{t("إنهاء", "Hang up")}
          </button>
        </div>
      ) : <div />}
      <style jsx>{`
        .fz-cc{position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:calc(56px + env(safe-area-inset-top)) 24px calc(48px + env(safe-area-inset-bottom));background:linear-gradient(180deg,#fff0f6 0%,#ffe1ee 55%,#ffd3e6 100%);color:#2a0a1c;font-family:var(--fz-font, inherit)}
        .fz-cc-top{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center}
        .fz-cc-label{font-size:13px;color:#8a5a70;font-weight:700}
        .fz-cc-avatar{width:120px;height:120px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#fff;color:#e0156f;box-shadow:0 12px 36px rgba(224,21,111,.22);overflow:hidden;border:4px solid #fff}
        .fz-cc-avatar img{width:100%;height:100%;object-fit:cover}
        .fz-cc-avatar.is-ringing{animation:fzccPulse 1.4s ease-in-out infinite}
        .fz-cc-name{font-size:24px;font-weight:900}
        .fz-cc-ref{font-size:12px;color:#8a5a70;direction:ltr}
        .fz-cc-status{font-size:15px;color:#5b3a4c}
        .fz-cc-timer{font-size:32px;font-weight:800;color:#0f9d58;font-variant-numeric:tabular-nums;direction:ltr}
        .fz-cc-actions{display:flex;justify-content:space-around;width:100%;max-width:320px}
        .fz-cc-btn{display:flex;flex-direction:column;align-items:center;gap:8px;background:none;border:0;font-size:14px;font-weight:700;color:#2a0a1c;cursor:pointer;font-family:inherit}
        .fz-cc-round{width:68px;height:68px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;box-shadow:0 8px 22px rgba(0,0,0,.15)}
        .fz-cc-round.is-red{background:#e53935}
        .fz-cc-round.is-green{background:#16a34a}
        .fz-cc-round.is-amber{background:#f59e0b}
        .fz-cc-round.is-soft{background:#fff;color:#b0105a}
        .fz-cc-round.is-bounce{animation:fzccBounce 1s ease-in-out infinite}
        @keyframes fzccPulse{0%,100%{box-shadow:0 0 0 0 rgba(224,21,111,.35)}50%{box-shadow:0 0 0 18px rgba(224,21,111,0)}}
        @keyframes fzccBounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
        @media(prefers-reduced-motion:reduce){.fz-cc-avatar.is-ringing,.fz-cc-round.is-bounce{animation:none}}
      `}</style>
    </div>
  );
}
