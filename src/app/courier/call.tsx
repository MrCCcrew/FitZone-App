"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff, Volume2 } from "lucide-react";
import {
  attachRemoteAudio,
  closeCall,
  formatDuration,
  getMicrophone,
  resetCallAudio,
  setSpeaker,
  speakerSupported,
  waitForCandidates,
  type IceServer,
} from "@/lib/webrtc-call";
import { makeT, type Lang } from "./i18n";
import { call as api } from "./parts";

export type CallSummary = { id: string; status: string; direction?: string; from: string | null } | null;
type Phase = "connecting" | "calling" | "active" | "over";

/** Ask the call layer to ring the office (from the account screen's button). */
export const CALL_OFFICE_EVENT = "fz-call-office";
export function callOfficeFromApp() {
  window.dispatchEvent(new CustomEvent(CALL_OFFICE_EVENT));
}

/** Ask the call layer to ring the customer of one of his orders (she answers on the website). */
export const CALL_CUSTOMER_EVENT = "fz-call-customer";
export type CustomerTarget = { orderId: string; name: string; phone: string | null };
export function callCustomerFromApp(target: CustomerTarget) {
  window.dispatchEvent(new CustomEvent<CustomerTarget>(CALL_CUSTOMER_EVENT, { detail: target }));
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
    /* the phone may block sound before a tap */
  }
  try { navigator.vibrate?.([600, 300, 600]); } catch { /* optional */ }
}

/**
 * Call screen over the whole app, both ways:
 * - the office calls him: the state check-in says a call is ringing; answering sends back the app's
 *   connection description and the voice goes straight to the office's browser;
 * - he calls the office (account screen → «اتصل من التطبيق»): it rings on the store dashboard; if nobody
 *   answers, the screen offers a normal phone call to the office number.
 * The loudspeaker button shows only in an app that has the CallAudio plugin.
 */
export default function CallLayer({ lang, call, officePhone, onChange }: { lang: Lang; call: CallSummary; officePhone?: string | null; onChange: () => void }) {
  const t = makeT(lang);
  const [handled, setHandled] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [outgoing, setOutgoing] = useState(false);
  // Who he is calling: the office, or a customer (with her number for the phone fallback).
  const [target, setTarget] = useState<CustomerTarget | null>(null);
  const targetRef = useRef<CustomerTarget | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [offerPhone, setOfferPhone] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeakerOn] = useState(false);
  const [canSpeaker, setCanSpeaker] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const activeId = useRef<string | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const answered = useRef(false);

  const incoming =
    call && call.status === "ringing" && (call.direction ?? "to_courier") === "to_courier" && call.id !== handled && phase === null ? call : null;

  // Ring while the incoming screen is up.
  useEffect(() => {
    if (!incoming) return;
    ring();
    const timer = setInterval(ring, 2500);
    return () => {
      clearInterval(timer);
      try { navigator.vibrate?.(0); } catch { /* optional */ }
    };
  }, [incoming]);

  useEffect(() => {
    if (phase !== "active") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => () => {
    if (poll.current) clearInterval(poll.current);
    closeCall(pc.current, mic.current, audio.current);
    void resetCallAudio();
  }, []);

  /** Ends everything on this side and shows a short message (with the phone button when useful). */
  const finish = (message: string, phoneFallback = false) => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
    closeCall(pc.current, mic.current, audio.current);
    void resetCallAudio();
    pc.current = null;
    mic.current = null;
    audio.current = null;
    activeId.current = null;
    answered.current = false;
    setSpeakerOn(false);
    setNote(message);
    setPhase("over");
    const fallbackPhone = targetRef.current ? targetRef.current.phone : officePhone ?? null;
    const showPhone = phoneFallback && Boolean(fallbackPhone);
    setOfferPhone(showPhone);
    if (!showPhone) {
      setTimeout(() => { setPhase(null); setNote(null); setOutgoing(false); setTarget(null); targetRef.current = null; onChange(); }, 2500);
    }
  };

  const close = () => {
    setPhase(null);
    setNote(null);
    setOfferPhone(false);
    setOutgoing(false);
    setTarget(null);
    targetRef.current = null;
    onChange();
  };

  /** Earpiece at the start, like a normal phone call; the button switches to the loudspeaker. */
  const prepareAudio = async () => {
    const supported = speakerSupported();
    setCanSpeaker(supported);
    setSpeakerOn(false);
    if (supported) await setSpeaker(false);
  };

  const answer = async (id: string) => {
    setHandled(id);
    setOutgoing(false);
    setTarget(null);
    targetRef.current = null;
    setPhase("connecting");
    setSeconds(0);
    setMuted(false);
    activeId.current = id;
    try {
      mic.current = await getMicrophone();
    } catch {
      await api("/api/courier/call", { id, action: "decline" });
      finish(t("micDenied"));
      return;
    }
    try {
      const [details, ice] = await Promise.all([
        api<{ call: { id: string; offerSdp: string | null } | null }>("/api/courier/call"),
        api<{ iceServers?: IceServer[] }>("/api/courier/call?ice=1"),
      ]);
      const offer = details.data.call?.id === id ? details.data.call.offerSdp : null;
      if (!offer) return finish(t("callEnded"));
      const peer = new RTCPeerConnection({ iceServers: ice.data.iceServers ?? [] });
      pc.current = peer;
      audio.current = attachRemoteAudio(peer);
      mic.current.getTracks().forEach((track) => peer.addTrack(track, mic.current!));
      await prepareAudio();
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") setPhase("active");
        if (peer.connectionState === "failed") {
          void api("/api/courier/call", { id, action: "end" });
          finish(t("callFailed"));
        }
      };
      await peer.setRemoteDescription({ type: "offer", sdp: offer });
      await peer.setLocalDescription(await peer.createAnswer());
      await waitForCandidates(peer);
      const r = await api("/api/courier/call", { id, action: "answer", answerSdp: peer.localDescription?.sdp });
      if (!r.ok) return finish(t("callEnded"));
      // The office hanging up shows here.
      poll.current = setInterval(async () => {
        const s = await api<{ call: { id: string; status: string } | null }>("/api/courier/call");
        if (!s.ok || activeId.current !== id) return;
        if (!s.data.call || s.data.call.id !== id) finish(t("callEnded"));
      }, 2000);
    } catch {
      void api("/api/courier/call", { id, action: "end" });
      finish(t("callFailed"));
    }
  };

  /**
   * He calls the office (the store dashboard rings) or a customer (the website rings for her, with a
   * notification): the offer goes to the server and we wait for the other side's answer.
   */
  const startCall = async (to: CustomerTarget | null) => {
    if (phase !== null) return;
    const toCustomer = to !== null;
    setTarget(to);
    targetRef.current = to;
    setOutgoing(true);
    setPhase("connecting");
    setNote(null);
    setOfferPhone(false);
    setSeconds(0);
    setMuted(false);
    try {
      mic.current = await getMicrophone();
    } catch {
      finish(t("micDeniedOut"), true);
      return;
    }
    try {
      const ice = await api<{ iceServers?: IceServer[] }>("/api/courier/call?ice=1");
      const peer = new RTCPeerConnection({ iceServers: ice.data.iceServers ?? [] });
      pc.current = peer;
      audio.current = attachRemoteAudio(peer);
      mic.current.getTracks().forEach((track) => peer.addTrack(track, mic.current!));
      await prepareAudio();
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") setPhase("active");
        if (peer.connectionState === "failed") {
          const id = activeId.current;
          if (id) void api("/api/courier/call", { id, action: "end" });
          finish(t("callFailed"), true);
        }
      };
      await peer.setLocalDescription(await peer.createOffer({ offerToReceiveAudio: true }));
      await waitForCandidates(peer);
      const r = await api<{ id?: string; error?: string }>("/api/courier/call", { action: "start", offerSdp: peer.localDescription?.sdp, ...(to ? { orderId: to.orderId } : {}) });
      if (!r.ok || !r.data.id) {
        const err = r.data.error;
        if (err === "BUSY") finish(t("callBusy"));
        else if (err === "CUSTOMER_BUSY") finish(t("customerBusy"), true);
        else finish(toCustomer ? t("customerCallFailed") : t("callStartFailed"), true);
        return;
      }
      const id = r.data.id;
      activeId.current = id;
      setPhase("calling");
      poll.current = setInterval(async () => {
        if (activeId.current !== id) return;
        const s = await api<{ call: { id: string; status: string; answerSdp: string | null; endedBy: string | null } | null }>(`/api/courier/call?id=${encodeURIComponent(id)}`);
        const c = s.ok ? s.data.call : null;
        if (!c || activeId.current !== id) return;
        if (c.status === "active" && c.answerSdp && !answered.current && pc.current) {
          answered.current = true;
          setPhase("connecting");
          await pc.current.setRemoteDescription({ type: "answer", sdp: c.answerSdp }).catch(() => finish(t("callFailed"), true));
        }
        if (c.status === "missed") finish(toCustomer ? t("customerNoAnswer") : t("officeNoAnswer"), true);
        else if (c.status === "declined") finish(toCustomer ? t("customerDeclined") : t("officeDeclined"), true);
        else if (c.status === "ended") finish(t("callEnded"));
      }, 1500);
    } catch {
      const id = activeId.current;
      if (id) void api("/api/courier/call", { id, action: "end" });
      finish(toCustomer ? t("customerCallFailed") : t("callStartFailed"), true);
    }
  };

  // The account screen's button (office) and the order card's button (customer).
  useEffect(() => {
    const go = () => void startCall(null);
    const goCustomer = (e: Event) => {
      const d = (e as CustomEvent<CustomerTarget>).detail;
      if (d?.orderId) void startCall(d);
    };
    window.addEventListener(CALL_OFFICE_EVENT, go);
    window.addEventListener(CALL_CUSTOMER_EVENT, goCustomer);
    return () => {
      window.removeEventListener(CALL_OFFICE_EVENT, go);
      window.removeEventListener(CALL_CUSTOMER_EVENT, goCustomer);
    };
  });

  const decline = async (id: string) => {
    setHandled(id);
    await api("/api/courier/call", { id, action: "decline" });
    onChange();
  };

  const hangUp = async () => {
    const id = activeId.current;
    finish(t("callEnded"));
    if (id) await api("/api/courier/call", { id, action: "end" });
  };

  const toggleMute = () => {
    const next = !muted;
    mic.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMuted(next);
  };

  const toggleSpeaker = async () => {
    const next = !speaker;
    if (await setSpeaker(next)) setSpeakerOn(next);
  };

  if (!incoming && phase === null) return null;
  const fallbackPhoneNow = target ? target.phone : officePhone ?? null;
  const who = outgoing ? (target ? target.name : t("callToOffice")) : incoming?.from || call?.from || t("incomingCall");
  const status = incoming
    ? t("callFrom", { name: who })
    : phase === "calling"
      ? target ? t("callingCustomer") : t("callingOffice")
      : phase === "connecting"
        ? t("callConnecting")
        : phase === "active"
          ? formatDuration(seconds)
          : note;
  const live = phase === "connecting" || phase === "calling" || phase === "active";
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-gradient-to-b from-[#fff0f6] to-[#ffd9e9] px-6 py-16 text-[#2a0a1c]" style={{ paddingTop: "calc(4rem + env(safe-area-inset-top))" }}>
      <div className="space-y-3 text-center">
        <div className="text-sm text-[#7a5a6a]">{outgoing ? (target ? t("callToCustomer") : t("callToOffice")) : t("incomingCall")}</div>
        <div className={`mx-auto flex h-28 w-28 items-center justify-center rounded-full bg-emerald-50 ${incoming || phase === "calling" ? "animate-pulse" : ""}`}>
          <Phone size={48} className="text-emerald-700" />
        </div>
        <div className="text-2xl font-black">{who}</div>
        <div className={phase === "active" ? "font-mono text-3xl text-emerald-700" : "text-sm text-[#5b3a4c]"}>{status}</div>
        {phase === "active" ? <div className="text-xs text-[#7a5a6a]">{t("callActive")}</div> : null}
        {phase === "active" && speaker ? <div className="text-xs text-emerald-700">{t("speakerOn")}</div> : null}
      </div>
      {incoming ? (
        <div className="flex w-full max-w-xs justify-between">
          <button type="button" onClick={() => void decline(incoming.id)} className="flex flex-col items-center gap-2 text-sm">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white"><PhoneOff size={26} /></span>{t("reject")}
          </button>
          <button type="button" onClick={() => void answer(incoming.id)} className="flex flex-col items-center gap-2 text-sm">
            <span className="flex h-16 w-16 animate-bounce items-center justify-center rounded-full bg-emerald-600 text-white"><Phone size={26} /></span>{t("answer")}
          </button>
        </div>
      ) : live ? (
        <div className="flex gap-6">
          <button type="button" onClick={toggleMute} className="flex flex-col items-center gap-2 text-sm">
            <span className={`flex h-16 w-16 items-center justify-center rounded-full ${muted ? "bg-amber-500 text-white" : "bg-pink-100"}`}>{muted ? <MicOff size={26} /> : <Mic size={26} />}</span>
            {muted ? t("unmute") : t("mute")}
          </button>
          {canSpeaker ? (
            <button type="button" onClick={() => void toggleSpeaker()} aria-pressed={speaker} className="flex flex-col items-center gap-2 text-sm">
              <span className={`flex h-16 w-16 items-center justify-center rounded-full ${speaker ? "bg-emerald-500 text-black" : "bg-pink-100"}`}><Volume2 size={26} /></span>
              {t("speaker")}
            </button>
          ) : null}
          <button type="button" onClick={() => void hangUp()} className="flex flex-col items-center gap-2 text-sm">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white"><PhoneOff size={26} /></span>{t("hangUp")}
          </button>
        </div>
      ) : offerPhone && fallbackPhoneNow ? (
        <div className="flex w-full max-w-xs flex-col gap-3">
          <a href={`tel:${fallbackPhoneNow}`} onClick={() => setTimeout(close, 300)} className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-lg font-black text-white">
            <Phone size={20} />{target ? t("callPhoneCustomer") : t("callPhoneNow")}
          </a>
          <button type="button" onClick={close} className="rounded-2xl bg-pink-50 py-3 font-bold">{t("closeCall")}</button>
        </div>
      ) : <div />}
    </div>
  );
}
