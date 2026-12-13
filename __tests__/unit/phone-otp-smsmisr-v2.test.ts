import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/store-guest-verify", () => ({ callTwilioGuestVerify: vi.fn() }));
import { callTwilioGuestVerify } from "@/lib/store-guest-verify";
import { checkPhoneOtp, sendPhoneOtp } from "@/lib/phone-otp";

const twilio = vi.mocked(callTwilioGuestVerify);
const PHONE = "+201001234567";
let store: Map<string, string>;
let status: number;
let calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, string> }>;

function fakeFetch(url: string, init?: RequestInit) {
  if (url.endsWith("/pipeline")) {
    const commands = JSON.parse(String(init?.body)) as string[][];
    const out = commands.map(([cmd, key, value]) => {
      if (cmd === "SET") { store.set(key, value); return { result: "OK" }; }
      if (cmd === "GET") return { result: store.get(key) ?? null };
      if (cmd === "DEL") { store.delete(key); return { result: 1 }; }
      return { result: null };
    });
    return Promise.resolve(new Response(JSON.stringify(out), { status: 200 }));
  }
  if (url === "https://api.smsmisr.com/api/v2/otp") {
    calls.push({ url, headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
    const ok = status === 202;
    return Promise.resolve(new Response(JSON.stringify(ok ? { ok: true, error: null, reference: "r", data: { id: "m1" } } : { ok: false, error: status === 409 ? "insufficient_funds" : "bad", reference: "r", data: null }), { status }));
  }
  return Promise.reject(new Error("unexpected " + url));
}

beforeEach(() => {
  store = new Map(); status = 202; calls = [];
  vi.stubEnv("SMSMISR_CLIENT_ID", "CG7Q4QT6P2MSW6S"); vi.stubEnv("SMSMISR_API_KEY", "k".repeat(40));
  vi.stubEnv("SMSMISR_USERNAME", "user"); vi.stubEnv("SMSMISR_PASSWORD", "pass"); vi.stubEnv("SMSMISR_SENDER_TOKEN", "a".repeat(64));
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example"); vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "t");
  vi.stubEnv("GUEST_CHECKOUT_SIGNING_SECRET", "b".repeat(64)); vi.stubEnv("APP_ENV", "production");
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  twilio.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("SMS Misr new API (v2)", () => {
  it("sends through /otp with the account id, key, sender name and sys-ar template; the code checks", async () => {
    expect(await sendPhoneOtp(PHONE)).toBe("pending");
    expect(twilio).not.toHaveBeenCalled();
    const c = calls[0];
    expect(c.headers["X-Client-Id"]).toBe("CG7Q4QT6P2MSW6S");
    expect(c.headers.Authorization).toBe(`Bearer ${"k".repeat(40)}`);
    expect(c.headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(c.body).toMatchObject({ sender: "FitZone Gym", to: PHONE, templateCode: "sys-ar" });
    expect(c.body.code).toMatch(/^\d{6}$/);
    expect(await checkPhoneOtp(PHONE, c.body.code)).toBe("approved");
  });
  it("no credit (409) → Twilio sends instead", async () => {
    status = 409; twilio.mockResolvedValue("pending");
    expect(await sendPhoneOtp(PHONE)).toBe("pending");
    expect(twilio).toHaveBeenCalledWith("send", PHONE);
  });
  it("bad key (401) → Twilio", async () => {
    status = 401; twilio.mockResolvedValue("pending");
    expect(await sendPhoneOtp(PHONE)).toBe("pending");
    expect(twilio).toHaveBeenCalled();
  });
  it("refused number (400) → failed, no Twilio", async () => {
    status = 400;
    expect(await sendPhoneOtp(PHONE)).toBe("failed");
    expect(twilio).not.toHaveBeenCalled();
  });
});
