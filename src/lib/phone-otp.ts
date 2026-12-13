import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { callTwilioGuestVerify } from "@/lib/store-guest-verify";

/**
 * Phone verification codes.
 *
 * Main provider: SMS Misr (Egyptian gateway, about 1 EGP per code). The site makes the code itself, keeps only an
 * HMAC of it in Redis for 10 minutes (5 tries), and sends it with an approved SMS Misr OTP template.
 * Twilio Verify is used ONLY when SMS Misr really cannot send: no credit, gateway down/updating, network error,
 * or a rejected account/sender/template setup. A code sent by Twilio is also checked by Twilio.
 */

const CODE_TTL_SECONDS = 10 * 60;
const MAX_TRIES = 5;
const SMSMISR_URL = "https://smsmisr.com/api/OTP/";
// Approved SMS Misr template: "كود التحقق (OTP) الخاص بك هو XXXX". Template tokens are public identifiers.
const DEFAULT_TEMPLATE = "9b04deada138c009fa6a39ee1ca37c476e1501fbfefb8b72b14a90fe8e863dbe";

type Stored = { p: "smsmisr" | "twilio"; h?: string; t: number };
export type OtpResult = "pending" | "approved" | "failed";

const SMSMISR_V2_URL = "https://api.smsmisr.com/api/v2";

/** New SMS Misr platform (API v2): account id + API key, sender NAME and an OTP template code. */
function smsMisrV2Config() {
  const clientId = process.env.SMSMISR_CLIENT_ID?.trim() ?? "";
  const apiKey = process.env.SMSMISR_API_KEY?.trim() ?? "";
  const sender = process.env.SMSMISR_SENDER_NAME?.trim() || "FitZone Gym";
  const templateCode = process.env.SMSMISR_TEMPLATE_CODE?.trim() || "sys-ar";
  if (!/^[A-Z0-9]{6,40}$/i.test(clientId) || apiKey.length < 16) return null;
  if (!/^(sys-[a-z]{2}|tpl-[0-9a-f]{32})$/.test(templateCode) || sender.length > 11) return null;
  return { clientId, apiKey, sender, templateCode };
}

function smsMisrLegacyConfig() {
  const username = process.env.SMSMISR_USERNAME?.trim() ?? "";
  const password = process.env.SMSMISR_PASSWORD?.trim() ?? "";
  const sender = process.env.SMSMISR_SENDER_TOKEN?.trim() ?? "";
  const template = process.env.SMSMISR_TEMPLATE_TOKEN?.trim() || DEFAULT_TEMPLATE;
  const environment = process.env.SMSMISR_ENVIRONMENT?.trim() === "2" ? "2" : "1";
  if (!username || !password || !/^[a-f0-9]{64}$/i.test(sender) || !/^[a-f0-9]{64}$/i.test(template)) return null;
  return { username, password, sender, template, environment };
}

/** SMS Misr is set up (new API v2 preferred, old API otherwise). */
function smsMisrConfig() {
  return smsMisrV2Config() ?? smsMisrLegacyConfig();
}

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function redis(commands: Array<Array<string | number>>): Promise<Array<{ result?: unknown; error?: unknown }> | null> {
  const config = redisConfig();
  if (!config) return null;
  try {
    const response = await fetch(`${config.url}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const payload = await response.json() as unknown;
    if (!Array.isArray(payload) || payload.some((entry) => !entry || typeof entry !== "object" || "error" in entry)) return null;
    return payload as Array<{ result?: unknown }>;
  } catch {
    return null;
  }
}

function hmacKey() {
  const key = process.env.GUEST_CHECKOUT_SIGNING_SECRET ?? "";
  if (!/^[a-fA-F0-9]{64}$/.test(key)) throw new Error("OTP_SIGNING_KEY_NOT_CONFIGURED");
  return key;
}

function keyFor(phone: string) {
  return `otp:v1:${createHmac("sha256", hmacKey()).update(`key:${phone}`).digest("hex")}`;
}

function codeHash(phone: string, code: string) {
  return createHmac("sha256", hmacKey()).update(`code:${phone}:${code}`).digest("hex");
}

/** SMS Misr answer codes that mean "SMS Misr cannot send right now" (use Twilio instead). */
export function isSmsMisrOutage(code: string) {
  // 4903 bad username/password, 4904 bad sender, 4906 no credit, 4907 server updating,
  // 4909 bad template, 4912 bad environment, or anything unknown.
  return code !== "4901" && code !== "4905" && code !== "4908";
}

/**
 * New API: POST /otp. 202 = accepted. No credit (409), bad key/permissions (401/403), template or sender not
 * available (422), rate limit (429) or gateway problems (5xx/network) are "outage" → Twilio takes over.
 * 400 = the number itself was refused → "rejected".
 */
async function sendWithSmsMisrV2(config: NonNullable<ReturnType<typeof smsMisrV2Config>>, phone: string, code: string): Promise<"sent" | "outage" | "rejected"> {
  try {
    const to = phone.startsWith("+") ? phone : `+${phone}`;
    const response = await fetch(`${SMSMISR_V2_URL}/otp`, {
      method: "POST",
      headers: {
        "X-Client-Id": config.clientId,
        Authorization: `Bearer ${config.apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json; charset=utf-8",
        "Idempotency-Key": randomUUID(),
      },
      body: JSON.stringify({ sender: config.sender, to, templateCode: config.templateCode, code }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const data = (await response.json().catch(() => null)) as { ok?: unknown; error?: unknown } | null;
    if (response.status === 202 || (response.ok && data?.ok === true)) return "sent";
    // Never log the phone, the code or the key; status + error name are enough to diagnose.
    console.warn("[OTP_SMSMISR]", { api: "v2", status: response.status, error: typeof data?.error === "string" ? data.error.slice(0, 60) : null });
    return response.status === 400 ? "rejected" : "outage";
  } catch (error) {
    console.warn("[OTP_SMSMISR]", { api: "v2", answer: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network" });
    return "outage";
  }
}

async function sendWithSmsMisr(phone: string, code: string): Promise<"sent" | "outage" | "rejected"> {
  const v2 = smsMisrV2Config();
  if (v2) return sendWithSmsMisrV2(v2, phone, code);
  const config = smsMisrLegacyConfig();
  if (!config) return "outage";
  try {
    const body = new URLSearchParams({
      environment: config.environment,
      username: config.username,
      password: config.password,
      sender: config.sender,
      mobile: phone.replace(/^\+/, ""),
      template: config.template,
      otp: code,
    });
    const response = await fetch(SMSMISR_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    // SMS Misr answers {"Code":"4901",...} (capital C); accept either spelling.
    const data = await response.json().catch(() => null) as { code?: unknown; Code?: unknown } | null;
    const answer = String(data?.Code ?? data?.code ?? "");
    if (answer === "4901") return "sent";
    // Never log the phone, the code or credentials; the answer code is enough to diagnose.
    console.warn("[OTP_SMSMISR]", { answer: answer || `http_${response.status}` });
    return isSmsMisrOutage(answer) ? "outage" : "rejected";
  } catch (error) {
    console.warn("[OTP_SMSMISR]", { answer: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network" });
    return "outage";
  }
}

export async function sendPhoneOtp(phone: string): Promise<OtpResult> {
  // No real messages from isolated/staging copies of the site.
  if (process.env.APP_ENV === "staging") throw new Error("OTP_STAGING_DISABLED");
  if (smsMisrConfig()) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const key = keyFor(phone);
    const stored = await redis([["SET", key, JSON.stringify({ p: "smsmisr", h: codeHash(phone, code), t: 0 } satisfies Stored), "EX", CODE_TTL_SECONDS]]);
    if (stored) {
      const sent = await sendWithSmsMisr(phone, code);
      if (sent === "sent") return "pending";
      if (sent === "rejected") {
        await redis([["DEL", key]]);
        return "failed";
      }
      // Real SMS Misr problem: fall through to Twilio.
      console.warn("[OTP_PROVIDER]", { fallback: "twilio" });
    }
    const twilio = await callTwilioGuestVerify("send", phone);
    if (twilio === "pending") await redis([["SET", key, JSON.stringify({ p: "twilio", t: 0 } satisfies Stored), "EX", CODE_TTL_SECONDS]]);
    return twilio;
  }
  return callTwilioGuestVerify("send", phone);
}

export async function checkPhoneOtp(phone: string, code: string): Promise<OtpResult> {
  if (!/^\d{4,10}$/.test(code)) return "failed";
  if (!smsMisrConfig()) return callTwilioGuestVerify("check", phone, code);
  const key = keyFor(phone);
  const read = await redis([["GET", key]]);
  if (!read) throw new Error("OTP_STORE_UNAVAILABLE");
  let record: Stored | null = null;
  try { record = typeof read[0]?.result === "string" ? JSON.parse(read[0].result) as Stored : null; } catch { record = null; }
  // No record: the code was sent by Twilio (before SMS Misr was switched on, or as fallback) or it expired.
  if (!record || record.p === "twilio") {
    try {
      const result = await callTwilioGuestVerify("check", phone, code);
      if (result !== "approved") return "failed";
      await redis([["DEL", key]]);
      return "approved";
    } catch {
      return "failed";
    }
  }
  const tries = Number(record.t ?? 0) + 1;
  const expected = Buffer.from(record.h ?? "", "hex");
  const given = Buffer.from(codeHash(phone, code), "hex");
  const ok = expected.length === given.length && expected.length > 0 && timingSafeEqual(expected, given);
  if (ok) {
    await redis([["DEL", key]]);
    return "approved";
  }
  if (tries >= MAX_TRIES) await redis([["DEL", key]]);
  else await redis([["SET", key, JSON.stringify({ ...record, t: tries }), "KEEPTTL"]]);
  return "failed";
}

/**
 * Send a code WE chose (e.g. the 4-digit delivery code) through the approved SMS Misr OTP template
 * ("كود التحقق (OTP) الخاص بك هو XXXX"). No Twilio fallback: Twilio Verify can only send its own codes.
 * Returns true only when SMS Misr accepted the message.
 */
export async function sendCodeBySms(phone: string, code: string): Promise<boolean> {
  if (process.env.APP_ENV === "staging") return false;
  if (!/^\d{4,10}$/.test(code)) return false;
  return (await sendWithSmsMisr(phone, code)) === "sent";
}
