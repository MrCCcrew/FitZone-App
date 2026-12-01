import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/store-guest-verify", () => ({ callTwilioGuestVerify: vi.fn() }));
import { callTwilioGuestVerify } from "@/lib/store-guest-verify";
import { checkPhoneOtp, sendPhoneOtp } from "@/lib/phone-otp";

const twilio = vi.mocked(callTwilioGuestVerify);
const PHONE = "+201001234567";
let store: Map<string, string>;
let smsAnswer: string;
let smsCalls: URLSearchParams[];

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
  if (url.startsWith("https://smsmisr.com/api/OTP/")) {
    smsCalls.push(new URLSearchParams(String(init?.body)));
    return Promise.resolve(new Response(JSON.stringify({ Code: smsAnswer, SMSID: "1", Cost: "1" }), { status: 200 }));
  }
  return Promise.reject(new Error("unexpected " + url));
}

beforeEach(() => {
  store = new Map(); smsAnswer = "4901"; smsCalls = [];
  vi.stubEnv("SMSMISR_USERNAME", "user"); vi.stubEnv("SMSMISR_PASSWORD", "pass");
  vi.stubEnv("SMSMISR_SENDER_TOKEN", "a".repeat(64)); vi.stubEnv("SMSMISR_ENVIRONMENT", "2");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example"); vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "t");
  vi.stubEnv("GUEST_CHECKOUT_SIGNING_SECRET", "b".repeat(64)); vi.stubEnv("APP_ENV", "production");
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  twilio.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("phone OTP via SMS Misr with Twilio only as a fallback", () => {
  it("sends a 6-digit code with SMS Misr (no Twilio) and accepts only that code", async () => {
    expect(await sendPhoneOtp(PHONE)).toBe("pending");
    expect(twilio).not.toHaveBeenCalled();
    const sent = smsCalls[0];
    expect(sent.get("mobile")).toBe("201001234567");
    expect(sent.get("environment")).toBe("2");
    const code = sent.get("otp")!;
    expect(code).toMatch(/^\d{6}$/);
    expect([...store.values()].join()).not.toContain(code); // only a hash is stored
    const wrong = code === "000000" ? "111111" : "000000";
    expect(await checkPhoneOtp(PHONE, wrong)).toBe("failed");
    expect(await checkPhoneOtp(PHONE, code)).toBe("approved");
    expect(twilio).not.toHaveBeenCalled();
    expect(await checkPhoneOtp(PHONE, code)).toBe("failed"); // one use only
  });

  it("stops accepting after 5 wrong tries", async () => {
    await sendPhoneOtp(PHONE);
    const code = smsCalls[0].get("otp")!;
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect(await checkPhoneOtp(PHONE, wrong)).toBe("failed");
    twilio.mockResolvedValue("failed");
    expect(await checkPhoneOtp(PHONE, code)).toBe("failed");
  });

  it("uses Twilio when SMS Misr has no credit, and checks that code with Twilio", async () => {
    smsAnswer = "4906";
    twilio.mockResolvedValueOnce("pending").mockResolvedValueOnce("approved");
    expect(await sendPhoneOtp(PHONE)).toBe("pending");
    expect(twilio).toHaveBeenCalledWith("send", PHONE);
    expect(await checkPhoneOtp(PHONE, "123456")).toBe("approved");
    expect(twilio).toHaveBeenLastCalledWith("check", PHONE, "123456");
  });

  it("does not use Twilio when SMS Misr rejects the number itself", async () => {
    smsAnswer = "4905";
    expect(await sendPhoneOtp(PHONE)).toBe("failed");
    expect(twilio).not.toHaveBeenCalled();
  });

  it("uses Twilio when SMS Misr is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => url.startsWith("https://smsmisr.com") ? Promise.reject(new Error("down")) : fakeFetch(url, init)));
    twilio.mockResolvedValueOnce("pending");
    expect(await sendPhoneOtp(PHONE)).toBe("pending");
    expect(twilio).toHaveBeenCalledWith("send", PHONE);
  });

  it("keeps using Twilio as before when SMS Misr is not set up", async () => {
    vi.stubEnv("SMSMISR_USERNAME", "");
    twilio.mockResolvedValueOnce("pending");
    expect(await sendPhoneOtp(PHONE)).toBe("pending");
    expect(smsCalls).toHaveLength(0);
  });
});
