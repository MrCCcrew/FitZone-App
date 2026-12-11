"use client";

import { useEffect } from "react";
import { getDeviceSignals } from "@/lib/client-device";

const SEEN_KEY = "fitzone:device-seen:v1";

/** Tells the server which device the signed-in account is used on (once a day per browser). */
export default function DeviceBeacon() {
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    let seen = "";
    try { seen = window.localStorage.getItem(SEEN_KEY) ?? ""; } catch { /* storage blocked */ }
    if (seen.startsWith(`${today}|`)) return;

    const timer = window.setTimeout(() => {
      const signals = getDeviceSignals();
      fetch("/api/me/device", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(signals),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json().catch(() => null)) as { userId?: string } | null;
          if (data?.userId) {
            try { window.localStorage.setItem(SEEN_KEY, `${today}|${data.userId}`); } catch { /* ignore */ }
          }
        })
        .catch(() => null);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  return null;
}
