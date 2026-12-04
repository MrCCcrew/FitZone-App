import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

/**
 * Courier app sign-in: a signed cookie (no password). The courier proves his phone with a one-time code;
 * the cookie holds his id, an expiry and his sessionVersion (raising it in the admin signs him out everywhere).
 */

export const COURIER_COOKIE = "fz-courier";
// Renewed on every check-in (rolling), so it only runs out after this long without opening the app.
const MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

function key() {
  const secret = process.env.GUEST_CHECKOUT_SIGNING_SECRET ?? "";
  if (!/^[a-fA-F0-9]{64}$/.test(secret)) throw new Error("COURIER_SESSION_KEY_NOT_CONFIGURED");
  return secret;
}

function sign(payload: string) {
  return createHmac("sha256", key()).update(`courier-session:v1:${payload}`).digest("base64url");
}

export function createCourierToken(courierId: string, sessionVersion: number, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ c: courierId, v: sessionVersion, e: now + MAX_AGE_SECONDS * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function readCourierToken(token: string | null | undefined, now = Date.now()): { courierId: string; version: number } | null {
  if (!token || token.length > 600) return null;
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { c?: unknown; v?: unknown; e?: unknown };
    if (typeof data.c !== "string" || typeof data.v !== "number" || typeof data.e !== "number" || data.e < now) return null;
    return { courierId: data.c, version: data.v };
  } catch {
    return null;
  }
}

export const courierCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE_SECONDS,
};

/** The signed-in courier, only while he is active and signed the declaration. */
export async function getCourierFromSession() {
  const store = await cookies();
  const session = readCourierToken(store.get(COURIER_COOKIE)?.value);
  if (!session) return null;
  const courier = await db.courier.findUnique({ where: { id: session.courierId } });
  if (!courier || courier.sessionVersion !== session.version) return null;
  if (courier.status !== "active" || !courier.declarationSignedAt) return null;
  return courier;
}
