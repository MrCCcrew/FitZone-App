"use client";

/**
 * The store dashboard's sounds, made in the browser (no audio files): each event has its own tune so the
 * team knows what happened without looking. Browsers only play sound after the page was clicked once,
 * so `unlockSounds()` runs on the first tap.
 */

export type SoundKind = "newOrder" | "cancelled" | "delivered" | "courierCall";

export const SOUND_LABELS: Record<SoundKind, string> = {
  newOrder: "طلب جديد",
  cancelled: "إلغاء طلب",
  delivered: "المندوب سلّم الطلب",
  courierCall: "المندوب بيتصل بالإدارة",
};

const PREFS_KEY = "sfz-sounds";
type Prefs = { on: boolean; volume: number; kinds: Record<SoundKind, boolean> };
const DEFAULT_PREFS: Prefs = { on: true, volume: 0.8, kinds: { newOrder: true, cancelled: true, delivered: true, courierCall: true } };

export function readSoundPrefs(): Prefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) || "null") as Partial<Prefs> | null;
    if (!raw) return DEFAULT_PREFS;
    return {
      on: raw.on !== false,
      volume: typeof raw.volume === "number" && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : DEFAULT_PREFS.volume,
      kinds: { ...DEFAULT_PREFS.kinds, ...(raw.kinds ?? {}) },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}
export function saveSoundPrefs(p: Prefs) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
}

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new Ctx();
    }
    return ctx;
  } catch {
    return null;
  }
}
export function unlockSounds() {
  const c = audio();
  if (c && c.state === "suspended") void c.resume().catch(() => null);
}
export function soundsReady(): boolean {
  return audio()?.state === "running";
}

function tone(c: AudioContext, freq: number, at: number, length: number, gain: number, type: OscillatorType = "sine", slideTo?: number) {
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), at + 0.015);
  out.gain.exponentialRampToValueAtTime(0.0001, at + length);
  out.connect(c.destination);
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + length);
  osc.connect(out);
  osc.start(at);
  osc.stop(at + length + 0.05);
  // a soft octave on top makes it sound like a bell, not a beep
  if (type === "sine") {
    const g2 = c.createGain();
    g2.gain.value = 0.25;
    const o2 = c.createOscillator();
    o2.type = "triangle";
    o2.frequency.setValueAtTime(freq * 2, at);
    o2.connect(g2).connect(out);
    o2.start(at);
    o2.stop(at + length + 0.05);
  }
}

/** Plays one event's tune. Returns false when the browser hasn't allowed sound yet. */
export function playSound(kind: SoundKind, volume = 0.8): boolean {
  const c = audio();
  if (!c || c.state !== "running") return false;
  const v = Math.max(0.05, Math.min(1, volume)) * 0.4;
  const t = c.currentTime + 0.02;
  if (kind === "newOrder") {
    // bright rising "cash register" arpeggio C-E-G-C + sparkle
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, f, t + i * 0.09, 0.28, v));
    tone(c, 1567.98, t + 0.42, 0.5, v * 0.7);
  } else if (kind === "cancelled") {
    // two low falling tones (sad "uh-oh")
    tone(c, 466.16, t, 0.32, v, "triangle", 440);
    tone(c, 349.23, t + 0.34, 0.55, v, "triangle", 311.13);
  } else if (kind === "delivered") {
    // happy two-note "done" chime
    tone(c, 783.99, t, 0.22, v);
    tone(c, 1174.66, t + 0.16, 0.6, v);
  } else {
    // phone-like double ring, repeated by the caller while the call is ringing
    for (let i = 0; i < 2; i++) {
      const s = t + i * 0.5;
      tone(c, 440, s, 0.4, v * 0.45, "square");
      tone(c, 480, s, 0.4, v * 0.35, "square");
    }
  }
  return true;
}
