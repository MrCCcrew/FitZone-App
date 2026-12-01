import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ user: vi.fn(), rights: vi.fn(), classes: vi.fn() }));
vi.mock("@/lib/app-session", () => ({ getCurrentAppUser: m.user }));
vi.mock("@/lib/db", () => ({ db: { friendOfferEntitlement: { findMany: m.rights }, class: { findMany: m.classes } } }));

import { GET } from "@/app/api/me/friend-entitlements/route";

describe("customer friend-offer rights are listed for the account page", () => {
  it("needs login", async () => {
    m.user.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
  });

  it("shows remaining sessions and allowed classes only for the signed-in customer", async () => {
    m.user.mockResolvedValue({ id: "u1" });
    m.classes.mockResolvedValue([{ id: "c1" }, { id: "c2" }]);
    m.rights.mockResolvedValue([{
      id: "r1", status: "active", startDate: new Date("2026-12-01T20:33:00Z"), endDate: new Date("2026-12-31T20:33:00Z"),
      totalSessions: 10, eligibilitySnapshot: JSON.stringify({ mode: "class_ids", classIds: ["c2"], classTypes: [] }),
      participant: { group: { config: { offer: { title: "عرض عشرة العمر", titleEn: null } } } },
      bookings: [{ id: "b1", status: "confirmed", entitlementUnits: 1, schedule: { date: new Date("2026-12-05T00:00:00Z"), time: "18:00", class: { name: "زومبا" } } }],
    }]);
    const res = await GET();
    const body = await res.json();
    expect(m.rights.mock.calls[0][0].where.userId).toBe("u1");
    expect(body.items[0]).toMatchObject({ id: "r1", title: "عرض عشرة العمر", totalSessions: 10, usedSessions: 1, remainingSessions: 9 });
    expect(body.items[0].allowedClassIds).toEqual(["c2"]);
  });
});
