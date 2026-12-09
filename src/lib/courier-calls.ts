import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";

/**
 * Voice calls between the office and a courier's app (WebRTC), both ways: the office calls the courier
 * (direction "to_courier") or the courier calls the office from the app ("to_office"). The server keeps the call row and passes the two
 * connection descriptions (SDP, with all network candidates inside) between the admin page and the app.
 * Cloudflare TURN relays the voice when the phone's network can't connect directly.
 * TURN key file: CF_TURN_FILE (default /etc/fitzone/cf-turn.json) = {"keyId": "...", "token": "..."}.
 */

export const RING_SECONDS = 45;
/** A customer may first have to open the site from the notification, so her phone rings a bit longer. */
export const CUSTOMER_RING_SECONDS = 60;
const MAX_CALL_MS = 2 * 60 * 60 * 1000;
const MAX_SDP = 30_000;

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

const FALLBACK_ICE: IceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
let iceCache: { servers: IceServer[]; until: number } | null = null;

/** A real offer/answer from a browser: starts with "v=0", has audio, not huge. */
export function cleanSdp(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const sdp = input.replace(/\r?\n/g, "\r\n");
  if (sdp.length > MAX_SDP || !sdp.startsWith("v=0") || !/\r\nm=audio /.test(sdp)) return null;
  return sdp;
}

/** Cloudflare answers with one object or a list; ports 53 are dropped (browsers time out on them). */
export function normalizeIce(raw: unknown): IceServer[] {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: IceServer[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const s = item as { urls?: unknown; username?: unknown; credential?: unknown };
    const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u): u is string => typeof u === "string" && !/:53(\?|$)/.test(u));
    if (!urls.length) continue;
    out.push({
      urls,
      ...(typeof s.username === "string" ? { username: s.username } : {}),
      ...(typeof s.credential === "string" ? { credential: s.credential } : {}),
    });
  }
  return out;
}

/** Short-lived TURN credentials (cached ~1 hour); plain STUN when the key isn't set up. Never throws. */
export async function iceServers(): Promise<{ servers: IceServer[]; turn: boolean }> {
  if (iceCache && iceCache.until > Date.now()) return { servers: iceCache.servers, turn: true };
  try {
    const file = process.env.CF_TURN_FILE || "/etc/fitzone/cf-turn.json";
    const key = JSON.parse(await readFile(file, "utf8")) as { keyId?: string; token?: string };
    if (!key.keyId || !key.token || !/^[A-Za-z0-9_-]{8,100}$/.test(key.keyId)) throw new Error("TURN key incomplete");
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${key.keyId}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 3 * 60 * 60 }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`TURN ${res.status}`);
    const servers = normalizeIce(((await res.json()) as { iceServers?: unknown }).iceServers);
    if (!servers.length) throw new Error("TURN empty");
    iceCache = { servers, until: Date.now() + 60 * 60 * 1000 };
    return { servers, turn: true };
  } catch (error) {
    console.warn("[CALLS] TURN not available, using STUN only:", error instanceof Error ? error.message : "unknown");
    return { servers: FALLBACK_ICE, turn: false };
  }
}

/** Calls nobody answered in time become "missed"; forgotten open calls are closed. */
export async function expireCalls(): Promise<void> {
  const now = Date.now();
  await db.courierCall.updateMany({
    where: { status: "ringing", direction: { not: "to_customer" }, createdAt: { lt: new Date(now - RING_SECONDS * 1000) } },
    data: { status: "missed", endedBy: "timeout", endedAt: new Date(now) },
  });
  await db.courierCall.updateMany({
    where: { status: "ringing", direction: "to_customer", createdAt: { lt: new Date(now - CUSTOMER_RING_SECONDS * 1000) } },
    data: { status: "missed", endedBy: "timeout", endedAt: new Date(now) },
  });
  await db.courierCall.updateMany({
    where: { status: "active", answeredAt: { lt: new Date(now - MAX_CALL_MS) } },
    data: { status: "ended", endedBy: "timeout", endedAt: new Date(now) },
  });
}

/** The call a courier should see now (ringing or in progress), without the connection data. */
export async function currentCallFor(courierId: string) {
  await expireCalls();
  return db.courierCall.findFirst({
    where: { courierId, status: { in: ["ringing", "active"] } },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, direction: true, adminName: true, createdAt: true, answeredAt: true },
  });
}

/** Courier calls ringing at the office right now (oldest first), with the courier's name and phone. */
export async function ringingOfficeCalls() {
  await expireCalls();
  const rows = await db.courierCall.findMany({
    where: { direction: "to_office", status: "ringing" },
    orderBy: { createdAt: "asc" },
    take: 5,
    select: { id: true, createdAt: true, courier: { select: { id: true, name: true, phone: true, photoUrl: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    at: r.createdAt.toISOString(),
    courierId: r.courier.id,
    name: r.courier.name,
    phone: r.courier.phone,
    photoUrl: r.courier.photoUrl,
  }));
}

/** Order states in which the courier may call the customer from the app. */
export const CALLABLE_ORDER_STATUSES = ["shipped_to_courier", "in_transit", "ready_to_ship", "preparing", "confirmed"];

/** The courier-to-customer call ringing or in progress for this customer (newest), with the courier's name. */
export async function customerCallFor(userId: string) {
  await expireCalls();
  return db.courierCall.findFirst({
    where: { customerUserId: userId, direction: "to_customer", status: { in: ["ringing", "active"] } },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, offerSdp: true, orderId: true, createdAt: true, courier: { select: { name: true, photoUrl: true } } },
  });
}
