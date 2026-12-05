"use client";

import { useEffect, useRef, useState } from "react";
import { BellRing, X } from "lucide-react";
import { playNewCustomerChime, unlockSupportCallAudio } from "./SupportCallRinger";

/**
 * Store-cycle alerts while any admin page is open: a shop refused, a courier has a problem, a return
 * came in, a paid order needs a refund... Only what the staff member's permissions cover (the server filters).
 */
const SINCE_KEY = "fz-storeops-since";
type Toast = { id: string; title: string; body: string | null; urgent: boolean };

const read = () => {
  try {
    return window.localStorage.getItem(SINCE_KEY);
  } catch {
    return null;
  }
};
const write = (v: string) => {
  try {
    window.localStorage.setItem(SINCE_KEY, v);
  } catch {
    /* private mode */
  }
};

export default function StoreOpsAlert() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const busy = useRef(false);

  useEffect(() => {
    const unlock = () => unlockSupportCallAudio();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    const baseTitle = document.title;
    let flash: number | null = null;
    const poll = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        const since = read();
        const res = await fetch(`/api/admin/store-ops/alerts${since ? `?since=${encodeURIComponent(since)}` : ""}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { serverTime?: string; alerts: Array<{ id: string; title: string; body: string | null; severity: string; isNew: boolean }> };
        if (data.serverTime) write(data.serverTime);
        if (!since) return; // first visit on this browser: start from now
        const fresh = data.alerts.filter((a) => a.isNew).map((a) => ({ id: a.id, title: a.title, body: a.body, urgent: a.severity === "urgent" }));
        if (fresh.length === 0) return;
        setToasts((cur) => [...fresh, ...cur.filter((c) => !fresh.some((f) => f.id === c.id))].slice(0, 4));
        playNewCustomerChime(fresh.some((f) => f.urgent) ? "subscription" : "signup");
        if (document.visibilityState !== "visible" && flash === null) {
          let on = false;
          flash = window.setInterval(() => {
            on = !on;
            document.title = on ? `🔔 ${fresh.length} تنبيه متجر` : baseTitle;
          }, 1000);
        }
      } catch {
        /* offline — next round */
      } finally {
        busy.current = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && flash !== null) {
        window.clearInterval(flash);
        flash = null;
        document.title = baseTitle;
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    void poll();
    const id = window.setInterval(() => void poll(), 30_000);
    return () => {
      window.clearInterval(id);
      if (flash !== null) window.clearInterval(flash);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    if (toasts.length === 0) return;
    const id = window.setTimeout(() => setToasts((cur) => cur.slice(0, -1)), 25_000);
    return () => window.clearTimeout(id);
  }, [toasts]);

  if (toasts.length === 0) return null;
  const open = () => {
    window.dispatchEvent(new CustomEvent("fitzone-admin-navigate", { detail: { section: "store-ops" } }));
    setToasts([]);
  };
  return (
    <div className="fixed bottom-4 right-4 z-[90] flex w-[min(380px,calc(100vw-32px))] flex-col gap-2" dir="rtl" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`flex items-start gap-3 rounded-2xl border p-3 text-white shadow-2xl ${toast.urgent ? "border-red-400/50 bg-red-950/95" : "border-amber-400/40 bg-[#3b2a0d]/95"}`}>
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${toast.urgent ? "bg-red-500/25" : "bg-amber-500/25"}`}><BellRing size={20} /></span>
          <button type="button" onClick={open} className="min-w-0 flex-1 text-right">
            <b className="block text-sm">{toast.title}</b>
            {toast.body ? <span className="mt-0.5 block line-clamp-2 text-xs text-white/75">{toast.body}</span> : null}
            <span className="mt-0.5 block text-xs text-white/60">اضغط علشان تفتح «المهام»</span>
          </button>
          <button type="button" aria-label="إغلاق" className="rounded-lg p-1 text-white/60 hover:text-white" onClick={() => setToasts((cur) => cur.filter((t) => t.id !== toast.id))}>
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
