"use client";

/**
 * Ask for notifications at a moment the customer cares about (right after she books a class, places an
 * order or subscribes) instead of nagging on every visit. The reason survives a page change (booking and
 * payment redirect), so it is kept in sessionStorage and read by PushPromptModal on the next page.
 */
export type PushAskReason = "booking" | "order" | "subscription";
export const PUSH_ASK_KEY = "fitzone_push_ask_reason";
export const PUSH_ASK_EVENT = "fitzone-push-ask";

export function askForPushSoon(reason: PushAskReason) {
  try {
    sessionStorage.setItem(PUSH_ASK_KEY, JSON.stringify({ reason, at: Date.now() }));
  } catch {
    /* private mode: just ask on this page */
  }
  try {
    window.dispatchEvent(new CustomEvent(PUSH_ASK_EVENT, { detail: reason }));
  } catch {
    /* nothing to do */
  }
}

/** The reason waiting to be used (at most 10 minutes old); cleared once read. */
export function takePushAskReason(): PushAskReason | null {
  try {
    const raw = sessionStorage.getItem(PUSH_ASK_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PUSH_ASK_KEY);
    const v = JSON.parse(raw) as { reason?: string; at?: number };
    if (!v.at || Date.now() - v.at > 10 * 60 * 1000) return null;
    return v.reason === "booking" || v.reason === "order" || v.reason === "subscription" ? v.reason : null;
  } catch {
    return null;
  }
}
