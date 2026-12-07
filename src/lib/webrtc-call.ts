"use client";

/**
 * Small browser helpers shared by the office's call window and the courier app's call screen.
 * The description sent to the other side carries every network candidate (we wait for gathering),
 * so the server only has to pass one text each way.
 */

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

export function waitForCandidates(pc: RTCPeerConnection, maxMs = 4000): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    const timer = setTimeout(done, maxMs);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

export async function getMicrophone(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("NO_MIC");
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
}

/** Plays the other side's voice; the element is kept off-screen. */
export function attachRemoteAudio(pc: RTCPeerConnection): HTMLAudioElement {
  const audio = document.createElement("audio");
  audio.autoplay = true;
  audio.setAttribute("playsinline", "");
  audio.style.display = "none";
  document.body.appendChild(audio);
  pc.ontrack = (e) => {
    audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
    void audio.play().catch(() => null);
  };
  return audio;
}

export function closeCall(pc: RTCPeerConnection | null, mic: MediaStream | null, audio: HTMLAudioElement | null) {
  try { mic?.getTracks().forEach((t) => t.stop()); } catch { /* already stopped */ }
  try { pc?.close(); } catch { /* already closed */ }
  try {
    if (audio) {
      audio.srcObject = null;
      audio.remove();
    }
  } catch { /* gone */ }
}

export const formatDuration = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

/**
 * Loudspeaker / earpiece for the call, through the courier app's own CallAudio plugin
 * (android-courier/.../CallAudioPlugin.java). Not in a browser or an older app: then `speakerSupported()`
 * is false and the button is hidden. Every native call can throw, so each one is wrapped.
 */
type CallAudioPlugin = {
  setSpeaker(options: { on: boolean }): Promise<{ on?: boolean; ok?: boolean } | undefined>;
  reset(): Promise<unknown>;
};
function callAudioPlugin(): CallAudioPlugin | null {
  try {
    const cap = (window as unknown as { Capacitor?: { isPluginAvailable?: (n: string) => boolean; Plugins?: Record<string, unknown> } }).Capacitor;
    if (!cap?.isPluginAvailable?.("CallAudio")) return null;
    return (cap.Plugins?.CallAudio as CallAudioPlugin | undefined) ?? null;
  } catch {
    return null;
  }
}
export function speakerSupported(): boolean {
  return callAudioPlugin() !== null;
}
/** true when the phone switched as asked. */
export async function setSpeaker(on: boolean): Promise<boolean> {
  const plugin = callAudioPlugin();
  if (!plugin) return false;
  try {
    const r = await plugin.setSpeaker({ on });
    return r?.ok !== false;
  } catch {
    return false;
  }
}
/** Back to normal sound after the call (earpiece off, normal mode). */
export async function resetCallAudio(): Promise<void> {
  const plugin = callAudioPlugin();
  if (!plugin) return;
  try {
    await plugin.reset();
  } catch {
    /* nothing to undo */
  }
}
