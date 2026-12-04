import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

beforeAll(() => {
  process.env.GUEST_CHECKOUT_SIGNING_SECRET = "a".repeat(64);
});

describe("courier dispatch helpers", () => {
  it("measures distance in km", async () => {
    const { distanceKm } = await import("@/lib/store-cycle/courier-dispatch");
    expect(distanceKm({ lat: 29.0760696, lng: 31.0986147 }, { lat: 29.0630132, lng: 31.1003691 })).toBeGreaterThan(1.3);
    expect(distanceKm({ lat: 29.0760696, lng: 31.0986147 }, { lat: 29.0630132, lng: 31.1003691 })).toBeLessThan(1.6);
  });

  it("starts from the shop with a map spot, otherwise from the gym", async () => {
    const { pickupOrigin, CLUB_SPOT } = await import("@/lib/store-cycle/courier-dispatch");
    expect(pickupOrigin({ supplierFulfillments: [] })).toEqual(CLUB_SPOT);
    expect(pickupOrigin({ supplierFulfillments: [{ mode: "courier_pickup", supplier: { pickupLat: 29.06, pickupLng: 31.1 } }] })).toEqual({ lat: 29.06, lng: 31.1 });
    expect(pickupOrigin({ supplierFulfillments: [{ mode: "via_club", supplier: { pickupLat: 29.06, pickupLng: 31.1 } }] })).toEqual(CLUB_SPOT);
  });

  it("offers to the nearest free courier and skips who declined, is busy, blocked or full", async () => {
    const { pickNearestCourier } = await import("@/lib/store-cycle/courier-dispatch");
    const origin = { lat: 29.07, lng: 31.1 };
    const base = { busyWithOffer: false, openOrders: 0, blocked: false };
    const near = { id: "near", lat: 29.071, lng: 31.1, ...base };
    const far = { id: "far", lat: 29.2, lng: 31.1, ...base };
    expect(pickNearestCourier(origin, [far, near], [])?.id).toBe("near");
    expect(pickNearestCourier(origin, [far, near], [{ courierId: "near", status: "declined", offeredAt: new Date() }])?.id).toBe("far");
    expect(pickNearestCourier(origin, [far, { ...near, busyWithOffer: true }], [])?.id).toBe("far");
    expect(pickNearestCourier(origin, [far, { ...near, blocked: true }], [])?.id).toBe("far");
    expect(pickNearestCourier(origin, [far, { ...near, openOrders: 3 }], [])?.id).toBe("far");
    // His offer ran out a moment ago: not again yet; after a few minutes: yes.
    const now = Date.now();
    expect(pickNearestCourier(origin, [near], [{ courierId: "near", status: "expired", offeredAt: new Date(now - 30_000) }], now)).toBeNull();
    expect(pickNearestCourier(origin, [near], [{ courierId: "near", status: "expired", offeredAt: new Date(now - 10 * 60_000) }], now)?.id).toBe("near");
    // Location unknown: still offered, but only after couriers whose location is known.
    const unknown = { id: "unknown", lat: null, lng: null, ...base };
    expect(pickNearestCourier(origin, [unknown, far], [])?.id).toBe("far");
    expect(pickNearestCourier(origin, [unknown], [])).toEqual({ id: "unknown", km: null });
  });

  it("collects from courier-pickup shops, and from the gym for the rest", async () => {
    const { orderPickups } = await import("@/lib/store-cycle/courier-dispatch");
    const shop = { name: "Ashry", phone: "0100", pickupAddress: "شارع البحر", address: null, pickupLat: 29.06, pickupLng: 31.1 };
    const onlyShop = orderPickups({
      items: [{ product: { supplierId: "s1" } }],
      supplierFulfillments: [{ mode: "courier_pickup", supplierId: "s1", supplier: shop }],
    });
    expect(onlyShop.map((p) => p.name)).toEqual(["Ashry"]);
    expect(onlyShop[0].link).toContain("destination=29.06,31.1");
    const mixed = orderPickups({
      items: [{ product: { supplierId: "s1" } }, { product: { supplierId: null } }],
      supplierFulfillments: [{ mode: "courier_pickup", supplierId: "s1", supplier: shop }],
    });
    expect(mixed.map((p) => p.name)).toEqual(["Ashry", "FIT ZONE (الجيم)"]);
  });
});

describe("courier session token", () => {
  it("signs, reads back, and refuses tampering or expiry", async () => {
    const { createCourierToken, readCourierToken } = await import("@/lib/courier-session");
    const now = Date.now();
    const token = createCourierToken("ckabc", 2, now);
    expect(readCourierToken(token, now)).toEqual({ courierId: "ckabc", version: 2 });
    const [payload, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ c: "other", v: 2, e: now + 1e9 })).toString("base64url");
    expect(readCourierToken(`${forged}.${mac}`, now)).toBeNull();
    expect(readCourierToken(`${payload}.x${mac.slice(1)}`, now)).toBeNull();
    expect(readCourierToken(token, now + 366 * 24 * 3600 * 1000)).toBeNull();
    expect(readCourierToken(undefined)).toBeNull();
  });
});
