export async function inspectLocalRecording(blob: Blob, timeoutMs = 4_000): Promise<{ canDecodeLocally: boolean; localAudioDuration: number | null }> {
  if (typeof Audio === "undefined" || typeof URL === "undefined") return { canDecodeLocally: false, localAudioDuration: null };
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const audio = new Audio();
      const finish = (canDecodeLocally: boolean) => {
        audio.onloadedmetadata = null; audio.oncanplaythrough = null; audio.onerror = null;
        resolve({ canDecodeLocally, localAudioDuration: Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null });
      };
      const timer = globalThis.setTimeout(() => finish(false), timeoutMs);
      const valid = () => { globalThis.clearTimeout(timer); finish(Number.isFinite(audio.duration) && audio.duration > 0); };
      audio.onloadedmetadata = valid; audio.oncanplaythrough = valid; audio.onerror = () => { globalThis.clearTimeout(timer); finish(false); };
      audio.src = url; audio.load();
    });
  } finally { URL.revokeObjectURL(url); }
}
