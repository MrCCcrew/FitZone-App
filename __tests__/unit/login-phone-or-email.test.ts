import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
}));

vi.mock("bcryptjs", () => ({ default: { compare: vi.fn(async (a: string) => a === "GoodPass1") } }));
vi.mock("@/lib/rate-limit", () => ({
  applySensitiveRateLimit: vi.fn(async () => ({ ok: true, retryAfterMs: 0, source: "redis" })),
  getClientIp: () => "127.0.0.1",
}));
vi.mock("@/lib/app-session", () => ({
  APP_SESSION_COOKIE: "fz",
  createAppSessionToken: () => "token",
  getAppSessionCookieOptions: () => ({}),
}));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: m.findUnique, findMany: m.findMany } } }));

import { POST } from "@/app/api/auth/login/route";
import { requiresPhoneVerification } from "@/lib/profile-phone-verification";

const member = {
  id: "u1", name: "Member", email: "m@test.local", password: "$2hash", role: "member",
  emailVerified: new Date(), isActive: true, pendingApproval: false,
};

function login(body: Record<string, unknown>) {
  return POST(new Request("http://localhost/api/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
}

describe("login with email or mobile, no OTP", () => {
  beforeEach(() => { m.findUnique.mockReset(); m.findMany.mockReset(); });

  it("logs in by email (old clients sending `email` still work)", async () => {
    m.findUnique.mockResolvedValue(member);
    const res = await login({ email: "M@test.local", password: "GoodPass1" });
    expect(res.status).toBe(200);
    expect(m.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { email: "m@test.local" } }));
    expect(m.findMany).not.toHaveBeenCalled();
  });

  it("logs in by verified mobile in either spelling", async () => {
    m.findMany.mockResolvedValue([member]);
    const res = await login({ identifier: "010 1234 5678", password: "GoodPass1" });
    expect(res.status).toBe(200);
    const where = m.findMany.mock.calls[0][0].where;
    expect(where.verifiedPhone.in).toEqual(["+201012345678", "01012345678"]);
    expect(where.phoneVerifiedAt).toEqual({ not: null });
  });

  it("rejects wrong password, unknown and ambiguous mobiles", async () => {
    m.findMany.mockResolvedValueOnce([member]);
    expect((await login({ identifier: "01012345678", password: "bad" })).status).toBe(401);
    m.findMany.mockResolvedValueOnce([]);
    expect((await login({ identifier: "01012345678", password: "GoodPass1" })).status).toBe(401);
    m.findMany.mockResolvedValueOnce([member, { ...member, id: "u2" }]);
    expect((await login({ identifier: "01012345678", password: "GoodPass1" })).status).toBe(409);
    expect((await login({ identifier: "12345", password: "GoodPass1" })).status).toBe(400);
  });
});

describe("mandatory phone verification for every customer (h69)", () => {
  const fresh = new Date("2026-12-05T10:00:00+02:00");
  const old = new Date("2026-11-01T10:00:00+02:00");
  it("every unverified customer is locked, old or new; staff never", () => {
    expect(requiresPhoneVerification({ role: "member", createdAt: fresh })).toBe(true);
    expect(requiresPhoneVerification({ role: "member", createdAt: old })).toBe(true);
    expect(requiresPhoneVerification({ role: "admin", createdAt: fresh })).toBe(false);
    expect(requiresPhoneVerification({ role: "trainer", createdAt: old })).toBe(false);
    expect(requiresPhoneVerification({
      role: "member", createdAt: old, phone: "01012345678", verifiedPhone: "+201012345678", phoneVerifiedAt: old,
    })).toBe(false);
    // verified once, then the number was changed to another one → locked again until verified
    expect(requiresPhoneVerification({
      role: "member", createdAt: old, phone: "01099999999", verifiedPhone: "+201012345678", phoneVerifiedAt: old,
    })).toBe(true);
  });
  it("PHONE_REQUIRED_SINCE can still limit it to newer accounts", () => {
    process.env.PHONE_REQUIRED_SINCE = "2026-12-02T00:00:00+02:00";
    try {
      expect(requiresPhoneVerification({ role: "member", createdAt: old })).toBe(false);
      expect(requiresPhoneVerification({ role: "member", createdAt: fresh })).toBe(true);
    } finally {
      delete process.env.PHONE_REQUIRED_SINCE;
    }
  });
});
