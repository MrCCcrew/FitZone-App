"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bike, CheckCircle2, Mic, MicOff, Phone, PhoneOff, ShoppingBag, Volume2, VolumeX, X, XCircle } from "lucide-react";
import { attachRemoteAudio, closeCall, formatDuration, getMicrophone, waitForCandidates, type IceServer } from "@/lib/webrtc-call";
import { SOUND_LABELS, playSound, readSoundPrefs, saveSoundPrefs, soundsReady, unlockSounds, type SoundKind } from "./sounds";

/**
 * The store dashboard's live sounds and the screen for a courier calling the office.
 * Every 5 seconds it asks what happened since the last ask (new orders, cancelled orders, orders a courier
 * delivered) and which courier calls are ringing; each event has its own sound (on/off per event, saved
 * in this browser). A courier's call rings until someone answers it, declines it, or 45 seconds pass.
 */

type IncomingCall = { id: string; at: string; courierId: string; name: string; phone: string | null; photoUrl: string | null };
type Events = {
  serverTime: string;
  newOrders: Array<{ id: string; ref: string; total: number; cod: boolean }>;
  cancelled: Array<{ id: string; ref: string; total: number }>;
  delivered: Array<{ id: string; ref: string; total: number; courier: string | null }>;
  calls: IncomingCall[];
};
type Toast = { key: string; kind: SoundKind; title: string; body: string };

const money = (n: number) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 0 }).format(n)} ج`;
const POLL_MS = 5000;

export default function StoreLiveAlerts({ canAnswer }: { canAnswer: boolean }) {
  const [prefs, setPrefs] = useState(() => (typeof window === "undefined" ? null : readSoundPrefs()));
  const [ready, setReady] = useState(false);
  const [panel, setPanel] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [calls, setCalls] = useState<IncomingCall[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const since = useRef<string | null>(null);
  const busy = useRef(false);
  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  const allowed = useCallback((kind: SoundKind) => {
    const p = prefsRef.current;
    return Boolean(p && p.on && p.kinds[kind]);
  }, []);
  const play = useCallback((kind: SoundKind) => {
    if (allowed(kind)) playSound(kind, prefsRef.current?.volume ?? 0.8);
  }, [allowed]);

  // First tap anywhere lets the browser play sound.
  useEffect(() => {
    const unlock = () => {
      unlockSounds();
      setTimeout(() => setReady(soundsReady()), 50);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    const check = setInterval(() => setReady(soundsReady()), 2000);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      clearInterval(check);
    };
  }, []);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (busy.current || stop) return;
      busy.current = true;
      try {
        const q = since.current ? `?since=${encodeURIComponent(since.current)}` : "";
        const res = await fetch(`/api/admin/storefitzone/events${q}`, { cache: "no-store" });
        if (!res.ok) return;
        const d = (await res.json()) as Events;
        const first = since.current === null;
        since.current = d.serverTime;
        setCalls(canAnswer ? d.calls : []);
        if (first) return;
        const fresh: Toast[] = [
          ...d.newOrders.map((o) => ({ key: `n-${o.id}`, kind: "newOrder" as const, title: `طلب جديد #${o.ref}`, body: `${money(o.total)}${o.cod ? " · دفع عند الاستلام" : " · مدفوع أونلاين"}` })),
          ...d.cancelled.map((o) => ({ key: `c-${o.id}`, kind: "cancelled" as const, title: `اتلغى طلب #${o.ref}`, body: money(o.total) })),
          ...d.delivered.map((o) => ({ key: `d-${o.id}`, kind: "delivered" as const, title: `اتسلّم طلب #${o.ref}`, body: `${o.courier ? `المندوب ${o.courier} · ` : ""}${money(o.total)}` })),
        ];
        if (fresh.length) {
          setToasts((cur) => [...fresh, ...cur.filter((t) => !fresh.some((f) => f.key === t.key))].slice(0, 5));
          // One sound per kind per round, the most important first, a little apart.
          const kinds = (["cancelled", "newOrder", "delivered"] as const).filter((k) => fresh.some((f) => f.kind === k));
          kinds.forEach((k, i) => setTimeout(() => play(k), i * 1400));
        }
      } catch {
        /* offline — next round */
      } finally {
        busy.current = false;
      }
    };
    void tick();
    const id = setInterval(() => void tick(), POLL_MS);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [canAnswer, play]);

  // Toasts fade after a while.
  useEffect(() => {
    if (toasts.length === 0) return;
    const id = setTimeout(() => setToasts((cur) => cur.slice(0, -1)), 20_000);
    return () => clearTimeout(id);
  }, [toasts]);

  // A courier's call keeps ringing.
  const ringing = calls.filter((c) => !dismissed.includes(c.id));
  const [inCall, setInCall] = useState<IncomingCall | null>(null);
  useEffect(() => {
    if (ringing.length === 0 || inCall) return;
    play("courierCall");
    const id = setInterval(() => play("courierCall"), 2500);
    return () => clearInterval(id);
  }, [ringing.length, inCall, play]);

  const update = (next: NonNullable<typeof prefs>) => {
    setPrefs(next);
    saveSoundPrefs(next);
  };
  if (!prefs) return null;
  const on = prefs.on;

  return (
    <>
      <div className="relative">
        <button type="button" onClick={() => { unlockSounds(); setPanel((v) => !v); }} className="sfz-chip" title="أصوات التنبيهات">
          {on ? <Volume2 size={18} className={ready ? "text-emerald-300" : "text-amber-300"} /> : <VolumeX size={18} className="text-red-300" />}
          {on ? (ready ? "الأصوات شغالة" : "اضغط لتشغيل الأصوات") : "الأصوات مقفولة"}
        </button>
        {panel ? (
          <div className="absolute left-0 top-full z-[60] mt-2 w-72 space-y-3 rounded-2xl border border-[var(--sfz-line)] bg-[#1a0820] p-4 text-sm shadow-2xl">
            <label className="flex items-center justify-between font-bold">
              كل الأصوات
              <input type="checkbox" checked={on} onChange={(e) => update({ ...prefs, on: e.target.checked })} className="h-4 w-4 accent-pink-500" />
            </label>
            <div className="space-y-2">
              {(Object.keys(SOUND_LABELS) as SoundKind[]).map((k) => (
                <div key={k} className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" disabled={!on} checked={prefs.kinds[k]} onChange={(e) => update({ ...prefs, kinds: { ...prefs.kinds, [k]: e.target.checked } })} className="h-4 w-4 accent-pink-500" />
                    {SOUND_LABELS[k]}
                  </label>
                  <button type="button" onClick={() => { unlockSounds(); setTimeout(() => playSound(k, prefs.volume), 60); }} className="rounded-lg bg-white/10 px-2 py-1 text-xs">اسمع</button>
                </div>
              ))}
            </div>
            <label className="block text-xs text-[var(--sfz-muted)]">
              علو الصوت
              <input type="range" min={0.1} max={1} step={0.1} value={prefs.volume} onChange={(e) => update({ ...prefs, volume: Number(e.target.value) })} className="mt-1 w-full accent-pink-500" />
            </label>
            <p className="text-xs text-[var(--sfz-muted)]">الإعدادات دي للجهاز ده بس. المتصفح لازم يتضغط فيه مرة عشان يسمح بالصوت.</p>
          </div>
        ) : null}
      </div>

      {typeof document !== "undefined"
        ? createPortal(
            <>
              {toasts.length > 0 ? (
                <div className="fixed bottom-20 left-4 z-[85] flex w-[min(340px,calc(100vw-32px))] flex-col gap-2 md:bottom-4" dir="rtl" role="status" aria-live="polite">
                  {toasts.map((t) => {
                    const Icon = t.kind === "newOrder" ? ShoppingBag : t.kind === "cancelled" ? XCircle : CheckCircle2;
                    const tone = t.kind === "newOrder" ? "border-pink-400/50 bg-[#3a0d26]/95" : t.kind === "cancelled" ? "border-red-400/50 bg-red-950/95" : "border-emerald-400/50 bg-emerald-950/95";
                    return (
                      <div key={t.key} className={`flex items-center gap-3 rounded-2xl border p-3 text-white shadow-2xl ${tone}`}>
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10"><Icon size={20} /></span>
                        <div className="min-w-0 flex-1">
                          <b className="block text-sm">{t.title}</b>
                          <span className="block text-xs text-white/75">{t.body}</span>
                        </div>
                        <button type="button" aria-label="إغلاق" className="rounded-lg p-1 text-white/60 hover:text-white" onClick={() => setToasts((cur) => cur.filter((x) => x.key !== t.key))}><X size={16} /></button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
              {!inCall && ringing[0] ? (
                <IncomingCallCard
                  call={ringing[0]}
                  more={ringing.length - 1}
                  onDecline={async () => {
                    const id = ringing[0].id;
                    setDismissed((d) => [...d, id]);
                    await fetch("/api/admin/couriers/call", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action: "decline" }) }).catch(() => null);
                  }}
                  onAnswer={() => {
                    setDismissed((d) => [...d, ringing[0].id]);
                    setInCall(ringing[0]);
                  }}
                />
              ) : null}
              {inCall ? <OfficeCall call={inCall} onDone={() => setInCall(null)} /> : null}
            </>,
            document.body,
          )
        : null}
    </>
  );
}

function IncomingCallCard({ call, more, onAnswer, onDecline }: { call: IncomingCall; more: number; onAnswer: () => void; onDecline: () => void }) {
  return (
    <div className="fixed inset-0 z-[5000] flex items-center justify-center bg-black/60 p-4" dir="rtl">
      <div className="w-full max-w-xs space-y-5 rounded-3xl border border-emerald-400/30 bg-[#1a0812] p-6 text-center text-white shadow-2xl">
        <div className="text-sm text-white/60">مكالمة من مندوب</div>
        <div className="mx-auto grid h-20 w-20 animate-pulse place-items-center overflow-hidden rounded-full bg-emerald-600/25">
          {call.photoUrl ? <img src={call.photoUrl} alt="" className="h-full w-full object-cover" /> : <Bike size={34} className="text-emerald-300" />}
        </div>
        <div>
          <div className="text-xl font-black">{call.name}</div>
          {call.phone ? <div className="mt-1 text-sm text-white/60" dir="ltr">{call.phone}</div> : null}
          {more > 0 ? <div className="mt-1 text-xs text-amber-300">و{more} مكالمة تانية مستنية</div> : null}
        </div>
        <div className="flex justify-center gap-10">
          <button type="button" onClick={onDecline} className="flex flex-col items-center gap-2 text-sm">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600"><PhoneOff size={22} /></span>رفض
          </button>
          <button type="button" onClick={onAnswer} className="flex flex-col items-center gap-2 text-sm">
            <span className="flex h-14 w-14 animate-bounce items-center justify-center rounded-full bg-emerald-600"><Phone size={22} /></span>رد
          </button>
        </div>
      </div>
    </div>
  );
}

/** Answering a courier's call from this browser: his offer → our answer → voice. */
function OfficeCall({ call, onDone }: { call: IncomingCall; onDone: () => void }) {
  const [phase, setPhase] = useState<"connecting" | "active" | "over">("connecting");
  const [note, setNote] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const started = useRef(false);

  const cleanup = useCallback((message: string) => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
    closeCall(pc.current, mic.current, audio.current);
    pc.current = null;
    mic.current = null;
    audio.current = null;
    setNote(message);
    setPhase("over");
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        mic.current = await getMicrophone();
      } catch {
        await fetch("/api/admin/couriers/call", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: call.id, action: "decline" }) }).catch(() => null);
        cleanup("لازم تسمح للمتصفح يستخدم المايك (القفل 🔒 جنب العنوان ← الميكروفون: سماح).");
        return;
      }
      try {
        const [detailsRes, iceRes] = await Promise.all([
          fetch(`/api/admin/couriers/call?id=${encodeURIComponent(call.id)}`, { cache: "no-store" }),
          fetch("/api/admin/couriers/call?ice=1", { cache: "no-store" }),
        ]);
        const details = (await detailsRes.json().catch(() => ({}))) as { call?: { status: string; offerSdp: string | null } };
        const ice = (await iceRes.json().catch(() => ({}))) as { iceServers?: IceServer[] };
        if (!details.call?.offerSdp) return cleanup(details.call?.status === "active" ? "حد تاني رد على المكالمة." : "المكالمة خلصت.");
        const peer = new RTCPeerConnection({ iceServers: ice.iceServers ?? [] });
        pc.current = peer;
        audio.current = attachRemoteAudio(peer);
        mic.current.getTracks().forEach((track) => peer.addTrack(track, mic.current!));
        peer.onconnectionstatechange = () => {
          if (peer.connectionState === "connected") setPhase("active");
          if (peer.connectionState === "failed") {
            void fetch("/api/admin/couriers/call", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: call.id, action: "end" }) }).catch(() => null);
            cleanup("المكالمة اتقطعت (الشبكة).");
          }
        };
        await peer.setRemoteDescription({ type: "offer", sdp: details.call.offerSdp });
        await peer.setLocalDescription(await peer.createAnswer());
        await waitForCandidates(peer);
        const res = await fetch("/api/admin/couriers/call", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: call.id, action: "answer", answerSdp: peer.localDescription?.sdp }),
        });
        if (!res.ok) {
          const d = (await res.json().catch(() => ({}))) as { error?: string };
          return cleanup(d.error ?? "المكالمة خلصت.");
        }
        poll.current = setInterval(async () => {
          const r = await fetch(`/api/admin/couriers/call?id=${encodeURIComponent(call.id)}`, { cache: "no-store" }).catch(() => null);
          const d = (await r?.json().catch(() => ({}))) as { call?: { status: string; endedBy: string | null } } | undefined;
          if (d?.call && d.call.status !== "active") cleanup(d.call.endedBy === "courier" ? "المندوب قفل المكالمة." : "انتهت المكالمة.");
        }, 1500);
      } catch {
        void fetch("/api/admin/couriers/call", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: call.id, action: "end" }) }).catch(() => null);
        cleanup("مقدرناش نوصّل المكالمة.");
      }
    })();
  }, [call.id, cleanup]);

  useEffect(() => () => {
    if (poll.current) clearInterval(poll.current);
    closeCall(pc.current, mic.current, audio.current);
  }, []);

  useEffect(() => {
    if (phase !== "active") return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [phase]);

  const hangUp = async () => {
    cleanup("انتهت المكالمة.");
    await fetch("/api/admin/couriers/call", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: call.id, action: "end" }) }).catch(() => null);
  };
  const toggleMute = () => {
    const next = !muted;
    mic.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  };

  return (
    <div className="fixed inset-0 z-[5000] flex items-center justify-center bg-black/70 p-4" dir="rtl">
      <div className="w-full max-w-xs space-y-5 rounded-3xl border border-white/10 bg-[#1a0812] p-6 text-center text-white">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-600/20"><Phone size={34} className="text-emerald-300" /></div>
        <div>
          <div className="text-lg font-black">{call.name}</div>
          <div className={`mt-1 text-sm ${phase === "active" ? "font-mono text-2xl text-emerald-300" : "text-gray-300"}`}>
            {phase === "connecting" ? "بيوصّل الصوت..." : phase === "active" ? formatDuration(seconds) : note}
          </div>
        </div>
        {phase === "over" ? (
          <button type="button" onClick={onDone} className="w-full rounded-2xl bg-white/10 py-3 font-bold">إغلاق</button>
        ) : (
          <div className="flex justify-center gap-4">
            {phase === "active" ? (
              <button type="button" onClick={toggleMute} className={`flex h-14 w-14 items-center justify-center rounded-full ${muted ? "bg-amber-500" : "bg-white/10"}`} aria-label={muted ? "إلغاء الكتم" : "كتم"}>
                {muted ? <MicOff size={22} /> : <Mic size={22} />}
              </button>
            ) : null}
            <button type="button" onClick={() => void hangUp()} className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600" aria-label="إنهاء"><PhoneOff size={22} /></button>
          </div>
        )}
      </div>
    </div>
  );
}
