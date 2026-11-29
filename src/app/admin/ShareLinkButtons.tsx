"use client";

import { useEffect, useState } from "react";
import { facebookShareUrl, shareLinkUrl, whatsappShareUrl, type ShareKind } from "@/lib/share-links";

/**
 * Copy / share buttons for the short link of an offer, membership, package or product.
 * The link opens the item itself on the site and shows its picture, name and price
 * as a preview on WhatsApp, Facebook and other apps.
 */
export function ShareLinkButtons({
  kind,
  id,
  title,
  compact = false,
}: {
  kind: ShareKind;
  id: string | null | undefined;
  title?: string | null;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  useEffect(() => {
    setCanNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);
  if (!id) return null;
  const origin = typeof window !== "undefined" ? window.location.origin : undefined;
  const url = shareLinkUrl(kind, id, origin && !/localhost|127\.0\.0\.1/.test(origin) ? origin : undefined);
  const text = title ? title.trim() : "";

  const copy = async (event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const area = document.createElement("textarea");
      area.value = url;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } catch {
        window.prompt("انسخي الرابط:", url);
      }
      area.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const nativeShare = async (event: React.MouseEvent) => {
    event.stopPropagation();
    if (!navigator.share) return void copy(event);
    try {
      await navigator.share({ title: text || "FitZone", url });
    } catch {
      // the person closed the share sheet
    }
  };

  const pill =
    "inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors";

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${compact ? "" : "mt-3"}`} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={copy}
        title={url}
        className={`${pill} ${copied ? "bg-emerald-500/20 text-emerald-300" : "bg-[#ff2d87]/15 text-[#ffb3d1] hover:bg-[#ff2d87]/25"}`}
      >
        {copied ? "✓ اتنسخ" : compact ? "🔗" : "🔗 نسخ الرابط"}
      </button>
      <a
        href={whatsappShareUrl(url, text)}
        target="_blank"
        rel="noopener noreferrer"
        title="مشاركة على واتساب"
        className={`${pill} bg-[#25D366]/15 text-[#7ef0a8] hover:bg-[#25D366]/25`}
      >
        واتساب
      </a>
      <a
        href={facebookShareUrl(url)}
        target="_blank"
        rel="noopener noreferrer"
        title="مشاركة على فيسبوك"
        className={`${pill} bg-[#1877F2]/15 text-[#9cc3ff] hover:bg-[#1877F2]/25`}
      >
        فيسبوك
      </a>
      {canNativeShare ? (
        <button type="button" onClick={nativeShare} title="مشاركة" className={`${pill} bg-white/5 text-[#fff4f8] hover:bg-white/10`}>
          ↗
        </button>
      ) : null}
    </div>
  );
}
