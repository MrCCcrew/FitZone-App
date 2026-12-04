"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { attachRemoteAudio, closeCall, formatDuration, getMicrophone, waitForCandidates, type IceServer } from "@/lib/webrtc-call";
import { makeT, type Lang } from "./i18n";
import { call as api } from "./parts";

export type CallSummary = { id: string; status: string; from: string | null } | null;
type Phase = "connecting" | "active" | "over";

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
 * Incoming call screen and the call itself, over the whole app. The state check-in tells it a call is ringing;
 * answering sends back the app's connection description and the voice goes straight to the office's browser.
 */
export default function CallLayer({ lang, call, onChange }: { lang: Lang; call: CallSummary; onChange: () => void }) {
  const t = makeT(lang);
  const [handled, setHandled] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const activeId = useRef<string | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const incoming = call && call.status === "ringing" && call.id !== handled && phase === null ? call : null;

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
    setTimeout(() => { setPhase(null); setNote(null); onChange(); }, 2500);
  };

  const answer = async (id: string) => {
    setHandled(id);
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

  if (!incoming && phase === null) return null;
  const who = incoming?.from || call?.from || t("incomingCall");
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-gradient-to-b from-[#2a0b20] to-[#0e040a] px-6 py-16 text-white" style={{ paddingTop: "calc(4rem + env(safe-area-inset-top))" }}>
      <div className="space-y-3 text-center">
        <div className="text-sm text-white/60">{t("incomingCall")}</div>
        <div className={`mx-auto flex h-28 w-28 items-center justify-center rounded-full bg-emerald-500/20 ${incoming ? "animate-pulse" : ""}`}>
          <Phone size={48} className="text-emerald-300" />
        </div>
        <div className="text-2xl font-black">{who}</div>
        <div className={phase === "active" ? "font-mono text-3xl text-emerald-300" : "text-sm text-white/70"}>
          {incoming ? t("callFrom", { name: who }) : phase === "connecting" ? t("callConnecting") : phase === "active" ? formatDuration(seconds) : note}
        </div>
        {phase === "active" ? <div className="text-xs text-white/50">{t("callActive")}</div> : null}
      </div>
      {incoming ? (
        <div className="flex w-full max-w-xs justify-between">
          <button type="button" onClick={() => void decline(incoming.id)} className="flex flex-col items-center gap-2 text-sm">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600"><PhoneOff size={26} /></span>{t("reject")}
          </button>
          <button type="button" onClick={() => void answer(incoming.id)} className="flex flex-col items-center gap-2 text-sm">
            <span className="flex h-16 w-16 animate-bounce items-center justify-center rounded-full bg-emerald-600"><Phone size={26} /></span>{t("answer")}
          </button>
        </div>
      ) : phase === "connecting" || phase === "active" ? (
        <div className="flex gap-8">
          <button type="button" onClick={toggleMute} className="flex flex-col items-center gap-2 text-sm">
            <span className={`flex h-16 w-16 items-center justify-center rounded-full ${muted ? "bg-amber-500" : "bg-white/15"}`}>{muted ? <MicOff size={26} /> : <Mic size={26} />}</span>
            {muted ? t("unmute") : t("mute")}
          </button>
          <button type="button" onClick={() => void hangUp()} className="flex flex-col items-center gap-2 text-sm">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600"><PhoneOff size={26} /></span>{t("hangUp")}
          </button>
        </div>
      ) : <div />}
    </div>
  );
}
