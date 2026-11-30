"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, UserPlus, X } from "lucide-react";
import { playNewCustomerChime, unlockSupportCallAudio } from "./SupportCallRinger";

/**
 * Front-desk alert: while the admin panel is open, checks for new signups and new subscriptions,
 * plays a chime and shows a toast. "Since" is kept per browser so old ones never ring again.
 */
export const NEW_CUSTOMERS_SINCE_KEY = "fz-newcust-since";
export const NEW_CUSTOMERS_SOUND_KEY = "fz-newcust-sound";
export const NEW_CUSTOMERS_EVENT = "fitzone-new-customers";

type Toast = { key: string; kind: "signup" | "subscription"; name: string; detail: string };

const read = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
};

export function isNewCustomerSoundOn() {
  return read(NEW_CUSTOMERS_SOUND_KEY) !== "off";
}

export default function NewCustomerAlert() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const busy = useRef(false);

  useEffect(() => {
    const unlock = () => unlockSupportCallAudio();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    const baseTitle = document.title;
    let flashTimer: number | null = null;

    const poll = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        const since = read(NEW_CUSTOMERS_SINCE_KEY);
        const url = since ? `/api/admin/new-customers?since=${encodeURIComponent(since)}` : "/api/admin/new-customers?since=" + encodeURIComponent(new Date().toISOString());
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          serverTime: string;
          signups: Array<{ id: string; name: string | null; phone: string | null; at: string }>;
          subscriptions: Array<{ id: string; name: string | null; plan: string | null; renewal: boolean; at: string }>;
        };
        write(NEW_CUSTOMERS_SINCE_KEY, data.serverTime);
        if (!since) return; // first visit on this browser: start counting from now
        const fresh: Toast[] = [
          ...data.subscriptions.map((s) => ({
            key: `m-${s.id}`,
            kind: "subscription" as const,
            name: s.name || "عميلة",
            detail: `${s.renewal ? "جددت" : "اشتركت جديد"}${s.plan ? ` · ${s.plan}` : ""}`,
          })),
          ...data.signups.map((u) => ({ key: `u-${u.id}`, kind: "signup" as const, name: u.name || u.phone || "عميلة", detail: "سجلت حساب جديد" })),
        ];
        if (fresh.length === 0) return;
        window.dispatchEvent(new CustomEvent(NEW_CUSTOMERS_EVENT));
        setToasts((cur) => [...fresh, ...cur].slice(0, 4));
        if (isNewCustomerSoundOn()) playNewCustomerChime(data.subscriptions.length ? "subscription" : "signup");
        if (document.visibilityState !== "visible" && flashTimer === null) {
          let on = false;
          flashTimer = window.setInterval(() => {
            on = !on;
            document.title = on ? `🔔 ${fresh.length} عميلة جديدة` : baseTitle;
          }, 1000);
        }
      } catch {
        /* offline — try again next round */
      } finally {
        busy.current = false;
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible" && flashTimer !== null) {
        window.clearInterval(flashTimer);
        flashTimer = null;
        document.title = baseTitle;
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    void poll();
    const id = window.setInterval(() => void poll(), 20_000);
    return () => {
      window.clearInterval(id);
      if (flashTimer !== null) window.clearInterval(flashTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  // Each toast fades out on its own after a while.
  useEffect(() => {
    if (toasts.length === 0) return;
    const id = window.setTimeout(() => setToasts((cur) => cur.slice(0, -1)), 15_000);
    return () => window.clearTimeout(id);
  }, [toasts]);

  if (toasts.length === 0) return null;
  const open = () => {
    window.dispatchEvent(new CustomEvent("fitzone-admin-navigate", { detail: { section: "new-customers" } }));
    setToasts([]);
  };
  return (
    <div className="fixed bottom-4 left-4 z-[90] flex w-[min(360px,calc(100vw-32px))] flex-col gap-2" dir="rtl" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.key} className={`flex items-center gap-3 rounded-2xl border p-3 text-white shadow-2xl ${toast.kind === "subscription" ? "border-emerald-400/40 bg-emerald-950/95" : "border-pink-400/40 bg-[#3b0d25]/95"}`}>
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${toast.kind === "subscription" ? "bg-emerald-500/25" : "bg-pink-500/25"}`}>
            {toast.kind === "subscription" ? <BadgeCheck size={20} /> : <UserPlus size={20} />}
          </span>
          <button type="button" onClick={open} className="min-w-0 flex-1 text-right">
            <b className="block truncate text-sm">{toast.name}</b>
            <span className="block truncate text-xs text-white/75">{toast.detail} — اضغطي للعرض</span>
          </button>
          <button type="button" aria-label="إغلاق" className="rounded-lg p-1 text-white/60 hover:text-white" onClick={() => setToasts((cur) => cur.filter((t) => t.key !== toast.key))}>
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
