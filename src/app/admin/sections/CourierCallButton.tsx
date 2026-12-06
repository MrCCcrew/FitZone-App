"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { attachRemoteAudio, closeCall, formatDuration, getMicrophone, waitForCandidates, type IceServer } from "@/lib/webrtc-call";

type Phase = "idle" | "starting" | "ringing" | "connecting" | "active" | "over";
const POLL_MS = 1500;

/** Voice call from this admin page to the courier's app (he answers inside the app). */
export default function CourierCallButton({ courierId, name, disabled, label, className }: { courierId: string; name: string; disabled?: boolean; label?: string; className?: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [note, setNote] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const callId = useRef<string | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const answered = useRef(false);

  const cleanup = (message: string | null) => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
    closeCall(pc.current, mic.current, audio.current);
    pc.current = null;
    mic.current = null;
    audio.current = null;
    callId.current = null;
    answered.current = false;
    setNote(message);
    setPhase("over");
  };

  useEffect(() => () => {
    if (poll.current) clearInterval(poll.current);
    closeCall(pc.current, mic.current, audio.current);
  }, []);

  useEffect(() => {
    if (phase !== "active") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const hangUp = async () => {
    const id = callId.current;
    cleanup("انتهت المكالمة.");
    if (id) {
      await fetch("/api/admin/couriers/call", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action: "end" }) }).catch(() => null);
    }
  };

  const start = async () => {
    setPhase("starting");
    setNote(null);
    setSeconds(0);
    setMuted(false);
    try {
      mic.current = await getMicrophone();
    } catch {
      setNote("لازم تسمح للمتصفح يستخدم المايك (القفل 🔒 جنب العنوان ← الميكروفون: سماح).");
      setPhase("over");
      return;
    }
    try {
      const iceRes = await fetch("/api/admin/couriers/call?ice=1", { cache: "no-store" });
      const ice = (await iceRes.json().catch(() => ({}))) as { iceServers?: IceServer[] };
      const peer = new RTCPeerConnection({ iceServers: ice.iceServers ?? [] });
      pc.current = peer;
      audio.current = attachRemoteAudio(peer);
      mic.current.getTracks().forEach((track) => peer.addTrack(track, mic.current!));
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") setPhase("active");
        if (peer.connectionState === "failed") void hangUp().then(() => setNote("المكالمة اتقطعت (الشبكة)."));
      };
      await peer.setLocalDescription(await peer.createOffer({ offerToReceiveAudio: true }));
      await waitForCandidates(peer);
      const res = await fetch("/api/admin/couriers/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courierId, offerSdp: peer.localDescription?.sdp }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !data.id) {
        cleanup(data.error ?? "مقدرناش نتصل.");
        return;
      }
      callId.current = data.id;
      setPhase("ringing");
      poll.current = setInterval(async () => {
        const id = callId.current;
        if (!id) return;
        const r = await fetch(`/api/admin/couriers/call?id=${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
        const d = (await r?.json().catch(() => ({}))) as { call?: { status: string; answerSdp: string | null; endedBy: string | null } } | undefined;
        const call = d?.call;
        if (!call || callId.current !== id) return;
        if (call.status === "active" && call.answerSdp && !answered.current && pc.current) {
          answered.current = true;
          setPhase("connecting");
          await pc.current.setRemoteDescription({ type: "answer", sdp: call.answerSdp }).catch(() => cleanup("المكالمة ماوصلتش."));
        }
        if (call.status === "missed") cleanup("مردّش.");
        else if (call.status === "declined") cleanup("رفض المكالمة.");
        else if (call.status === "ended") cleanup(call.endedBy === "courier" ? "المندوب قفل المكالمة." : "انتهت المكالمة.");
      }, POLL_MS);
    } catch {
      cleanup("مقدرناش نتصل.");
    }
  };

  const toggleMute = () => {
    const next = !muted;
    mic.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  };

  const open = phase !== "idle";
  const status =
    phase === "starting" ? "بيجهّز المايك..." :
    phase === "ringing" ? "بيرن على موبايله..." :
    phase === "connecting" ? "رد — بيوصّل الصوت..." :
    phase === "active" ? formatDuration(seconds) :
    note ?? "";
  return (
    <>
      <button type="button" disabled={disabled || open} onClick={() => void start()} className={className ?? "inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/20 px-3 py-2 text-sm font-bold text-emerald-200 disabled:opacity-40"}>
        <Phone size={15} /> {label ?? "اتصال من الموقع"}
      </button>
      {/* In a portal so the call screen covers the page even inside blurred/transformed boxes (the store map). */}
      {open && typeof document !== "undefined" ? createPortal(
        <div className="fixed inset-0 z-[5000] flex items-center justify-center bg-black/70 p-4" dir="rtl">
          <div className="w-full max-w-xs space-y-5 rounded-3xl border border-white/10 bg-[#1a0812] p-6 text-center text-white">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-600/20">
              <Phone size={34} className={phase === "ringing" ? "animate-pulse text-emerald-300" : "text-emerald-300"} />
            </div>
            <div>
              <div className="text-lg font-black">{name}</div>
              <div className={`mt-1 text-sm ${phase === "active" ? "font-mono text-2xl text-emerald-300" : "text-gray-300"}`}>{status}</div>
            </div>
            {phase === "over" ? (
              <button type="button" onClick={() => setPhase("idle")} className="w-full rounded-2xl bg-white/10 py-3 font-bold">إغلاق</button>
            ) : (
              <div className="flex justify-center gap-4">
                {phase === "active" ? (
                  <button type="button" onClick={toggleMute} className={`flex h-14 w-14 items-center justify-center rounded-full ${muted ? "bg-amber-500" : "bg-white/10"}`} aria-label={muted ? "إلغاء الكتم" : "كتم"}>
                    {muted ? <MicOff size={22} /> : <Mic size={22} />}
                  </button>
                ) : null}
                <button type="button" onClick={() => void hangUp()} className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600" aria-label="إنهاء">
                  <PhoneOff size={22} />
                </button>
              </div>
            )}
          </div>
        </div>
      , document.body) : null}
    </>
  );
}
