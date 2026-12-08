// One login for shop + referrals: a shop login reaches /api/partner/* only when it owns a partner.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  feature: vi.fn(),
  session: vi.fn(),
  findUser: vi.fn(),
}));

vi.mock("@/lib/admin-guard", () => ({ requireAdminFeature: mocks.feature }));
vi.mock("@/lib/admin-session", () => ({ getAdminSession: mocks.session }));
vi.mock("@/lib/audit-context", () => ({ enterAuditActor: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: mocks.findUser } } }));

import { requirePartnerSelf } from "@/lib/partner-self-guard";

const forbidden = { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
const shopSession = { id: "u-shop", email: "shop1", name: "محل", role: "supplier", permissions: [], exp: 9e9 };
const okShop = {
  isActive: true,
  role: "supplier",
  partnerProfile: { id: "p1" },
  supplierPortal: { isActive: true, deletedAt: null, portalEnabled: true },
};

describe("requirePartnerSelf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.feature.mockResolvedValue(forbidden);
    mocks.session.mockResolvedValue(shopSession);
  });

  it("keeps old partner logins working through the partners feature", async () => {
    const ok = { session: { user: { id: "u-partner" } }, role: "partner", permissions: ["partners"] };
    mocks.feature.mockResolvedValue(ok);
    expect(await requirePartnerSelf()).toBe(ok);
    expect(mocks.findUser).not.toHaveBeenCalled();
  });

  it("lets a shop login that owns a partner in, as itself", async () => {
    mocks.findUser.mockResolvedValue(okShop);
    const g = await requirePartnerSelf();
    expect("error" in g).toBe(false);
    if (!("error" in g)) {
      expect(g.session.user.id).toBe("u-shop");
      expect(g.role).toBe("supplier");
    }
  });

  it("refuses a shop login without a partner record", async () => {
    mocks.findUser.mockResolvedValue({ ...okShop, partnerProfile: null });
    const g = await requirePartnerSelf();
    expect("error" in g && g.error?.status).toBe(403);
  });

  it("refuses when the shop or its portal is switched off", async () => {
    for (const bad of [
      { ...okShop, isActive: false },
      { ...okShop, supplierPortal: { ...okShop.supplierPortal, portalEnabled: false } },
      { ...okShop, supplierPortal: { ...okShop.supplierPortal, isActive: false } },
      { ...okShop, supplierPortal: { ...okShop.supplierPortal, deletedAt: new Date() } },
    ]) {
      mocks.findUser.mockResolvedValue(bad);
      const g = await requirePartnerSelf();
      expect("error" in g && g.error?.status).toBe(403);
    }
  });

  it("never opens partner tools to other roles", async () => {
    mocks.session.mockResolvedValue({ ...shopSession, role: "trainer" });
    const g = await requirePartnerSelf();
    expect(g).toBe(forbidden);
    expect(mocks.findUser).not.toHaveBeenCalled();
  });
});
