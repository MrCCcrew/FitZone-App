import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";

/**
 * Firebase Cloud Messaging (HTTP v1) without extra packages: signs a short JWT with the service-account key
 * kept on the server (never in the repo), swaps it for an access token, and sends one message.
 * Key file: FIREBASE_SERVICE_ACCOUNT_FILE (default /etc/fitzone/firebase-courier.json).
 */

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

let account: ServiceAccount | null | undefined;
let token: { value: string; expiresAt: number } | null = null;

async function loadAccount(): Promise<ServiceAccount | null> {
  if (account !== undefined) return account;
  const file = process.env.FIREBASE_SERVICE_ACCOUNT_FILE || "/etc/fitzone/firebase-courier.json";
  try {
    const json = JSON.parse(await readFile(file, "utf8")) as Partial<ServiceAccount>;
    account = json.project_id && json.client_email && json.private_key ? (json as ServiceAccount) : null;
  } catch {
    account = null;
  }
  if (!account) console.warn("[FCM] service account not configured; push notifications are off");
  return account;
}

const b64url = (input: string | Buffer) => Buffer.from(input).toString("base64url");

async function accessToken(sa: ServiceAccount): Promise<string | null> {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const jwt = `${header}.${claims}.${b64url(signer.sign(sa.private_key))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    console.error("[FCM] token request failed", res.status);
    return null;
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return token.value;
}

export type PushResult = "sent" | "invalid_token" | "failed" | "not_configured";

export type PushOptions = { channelId?: "orders" | "calls"; ttlSeconds?: number };

/** Loud notification on the courier's "orders" channel (or "calls"); `data` lets the app open the right screen. */
export async function sendPush(
  deviceToken: string,
  title: string,
  body: string,
  data: Record<string, string> = {},
  options: PushOptions = {},
): Promise<PushResult> {
  const sa = await loadAccount();
  if (!sa) return "not_configured";
  try {
    const bearer = await accessToken(sa);
    if (!bearer) return "failed";
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          notification: { title, body },
          data,
          android: {
            priority: "HIGH",
            ttl: `${options.ttlSeconds ?? 60}s`,
            notification: { channel_id: options.channelId ?? "orders", sound: "default", default_vibrate_timings: true, notification_priority: "PRIORITY_MAX" },
          },
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return "sent";
    const text = await res.text().catch(() => "");
    if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT.*token/i.test(text)) return "invalid_token";
    console.error("[FCM] send failed", res.status);
    return "failed";
  } catch (error) {
    console.error("[FCM] send error", error instanceof Error ? error.message : "unknown");
    return "failed";
  }
}
