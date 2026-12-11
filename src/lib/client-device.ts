"use client";

/** Browser side of the one-device-one-account rule (see lib/device-guard). */

export const DEVICE_ID_KEY = "fitzone:referral-device-id:v1";
const DEVICE_COOKIE = "fz_did";
const TWO_YEARS = 60 * 60 * 24 * 730;

function readCookie(name: string): string | null {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

/** The id this browser keeps; stored twice (storage + cookie) so clearing one does not reset it. */
export function getOrCreateDeviceId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    let id = window.localStorage.getItem(DEVICE_ID_KEY) || readCookie(DEVICE_COOKIE);
    if (!id || id.length > 100) id = window.crypto.randomUUID();
    window.localStorage.setItem(DEVICE_ID_KEY, id);
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${DEVICE_COOKIE}=${encodeURIComponent(id)}; Max-Age=${TWO_YEARS}; Path=/; SameSite=Lax${secure}`;
    return id;
  } catch {
    return null;
  }
}

function osFamily(ua: string): string {
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Windows/i.test(ua)) return "windows";
  if (/Mac OS X|Macintosh/i.test(ua)) return "mac";
  if (/CrOS/i.test(ua)) return "chromeos";
  if (/Linux/i.test(ua)) return "linux";
  return "other";
}

function graphicsCard(): string {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return "";
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return String(renderer ?? "").replace(/\s+/g, " ").slice(0, 200);
  } catch {
    return "";
  }
}

/**
 * Hardware signature: things that stay the same in every browser and in private mode
 * (screen size either way up, colour depth, processor cores, touch, time zone, system, graphics).
 */
export function getHardwareSignature(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const w = window.screen?.width ?? 0;
    const h = window.screen?.height ?? 0;
    const parts = [
      "hw1",
      `${Math.min(w, h)}x${Math.max(w, h)}`,
      window.screen?.colorDepth ?? 0,
      navigator.hardwareConcurrency ?? 0,
      navigator.maxTouchPoints ?? 0,
      Intl.DateTimeFormat().resolvedOptions().timeZone ?? "",
      osFamily(navigator.userAgent),
      graphicsCard(),
    ];
    return parts.join("|");
  } catch {
    return null;
  }
}

export function getDeviceSignals(): { deviceId: string | null; hardware: string | null } {
  return { deviceId: getOrCreateDeviceId(), hardware: getHardwareSignature() };
}
