import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { countHomeFeatured, hasHomeFeaturedSlot } from "@/lib/home-featured";

function client(offers: number, memberships: Array<{ id: string; programKey: string | null }>) {
  return {
    offer: { count: vi.fn().mockResolvedValue(offers) },
    membership: { findMany: vi.fn().mockResolvedValue(memberships) },
  } as never;
}

describe("home featured (max 3)", () => {
  it("a program counts once however many of its packages are featured", async () => {
    const c = client(1, [
      { id: "p1", programKey: "الطاووس" },
      { id: "p2", programKey: "الطاووس" },
      { id: "p3", programKey: "الطاووس" },
      { id: "pkg", programKey: null },
    ]);
    expect(await countHomeFeatured({}, c)).toBe(3);
    expect(await hasHomeFeaturedSlot({}, c)).toBe(false);
  });

  it("featuring another package of the same program does not need a new place", async () => {
    const c = client(1, [
      { id: "p1", programKey: "الطاووس" },
      { id: "pkg", programKey: null },
    ]);
    expect(await hasHomeFeaturedSlot({ membershipIds: ["p2"], programKey: "الطاووس" }, c)).toBe(true);
  });

  it("2 offers + 1 package = full", async () => {
    expect(await hasHomeFeaturedSlot({}, client(2, [{ id: "pkg", programKey: null }]))).toBe(false);
    expect(await hasHomeFeaturedSlot({}, client(2, []))).toBe(true);
  });
});
