"use client";

import { useEffect } from "react";

/**
 * After a new release, a page that was left open (or a home-screen shortcut) can still point at files of the
 * previous build. When such a file is missing, reload the page once so she gets the current version.
 */
export default function ChunkReloadGuard() {
  useEffect(() => {
    const isStaleBuild = (text: string) => /ChunkLoadError|Loading chunk|Failed to load chunk|dynamically imported module|Importing a module script failed/i.test(text);
    const reloadOnce = () => {
      try {
        const last = Number(window.sessionStorage.getItem("fz-chunk-reload") ?? 0);
        if (Date.now() - last < 60_000) return;
        window.sessionStorage.setItem("fz-chunk-reload", String(Date.now()));
      } catch {
        // storage blocked: still reload once
      }
      window.location.reload();
    };
    const onError = (event: ErrorEvent) => { if (isStaleBuild(String(event.message ?? "")) || isStaleBuild(String(event.error?.name ?? ""))) reloadOnce(); };
    const onRejection = (event: PromiseRejectionEvent) => { const reason = event.reason as { name?: string; message?: string } | undefined; if (isStaleBuild(`${reason?.name ?? ""} ${reason?.message ?? String(event.reason ?? "")}`)) reloadOnce(); };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
  }, []);
  return null;
}
