import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieValue = { current: "" };
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookieValue.current ? { value: cookieValue.current } : undefined) }) }));
const findUnique = vi.fn();
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: (...a: unknown[]) => findUnique(...a) } } }));

process.env.APP_SESSION_SECRET = process.env.APP_SESSION_SECRET || "test-secret-test-secret-test-secret";
const { createAppSessionToken, getCurrentAppUser } = await import("@/lib/app-session");

const old = new Date("2026-01-01T00:00:00Z");
function signIn(role: string) {
  cookieValue.current = createAppSessionToken({ id: "u1", email: "a@b.c", name: "A", role: role as "member" });
}

describe("customer without a verified mobile is signed out everywhere (h69)", () => {
  beforeEach(() => {
    findUnique.mockReset();
    cookieValue.current = "";
  });
  it("unverified member → null, unless the route allows it", async () => {
    signIn("member");
    findUnique.mockResolvedValue({ role: "member", createdAt: old, phone: "01012345678", verifiedPhone: null, phoneVerifiedAt: null });
    expect(await getCurrentAppUser()).toBeNull();
    expect((await getCurrentAppUser({ allowUnverifiedPhone: true }))?.id).toBe("u1");
  });
  it("verified member passes", async () => {
    signIn("member");
    findUnique.mockResolvedValue({ role: "member", createdAt: old, phone: "01012345678", verifiedPhone: "+201012345678", phoneVerifiedAt: old });
    expect((await getCurrentAppUser())?.id).toBe("u1");
  });
  it("staff are never checked", async () => {
    signIn("trainer");
    expect((await getCurrentAppUser())?.role).toBe("trainer");
    expect(findUnique).not.toHaveBeenCalled();
  });
  it("deleted account → null", async () => {
    signIn("member");
    findUnique.mockResolvedValue(null);
    expect(await getCurrentAppUser()).toBeNull();
  });
});
