import { vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
import { describe, expect, it } from "vitest";
import {
  courierAssignBlocker,
  mapsDirectionsLink,
  normalizeCourierPhone,
  normalizeNationalId,
  parseMapSpot,
} from "@/lib/store-cycle/couriers";

describe("courier helpers", () => {
  it("reads Egyptian mobiles in any common form", () => {
    expect(normalizeCourierPhone("01012345678")).toBe("01012345678");
    expect(normalizeCourierPhone("+201012345678")).toBe("01012345678");
    expect(normalizeCourierPhone("201112345678")).toBe("01112345678");
    expect(normalizeCourierPhone("٠١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
    expect(normalizeCourierPhone("0101234567")).toBeNull();
    expect(normalizeCourierPhone("01312345678")).toBeNull();
  });

  it("accepts only 14-digit national IDs", () => {
    expect(normalizeNationalId("29901011234567")).toBe("29901011234567");
    expect(normalizeNationalId("2990101123456")).toBeNull();
    expect(normalizeNationalId("19901011234567")).toBeNull();
  });

  it("reads a spot from Google Maps links or lat,lng (Egypt only)", () => {
    expect(parseMapSpot("https://www.google.com/maps/place/x/@29.0661,31.0994,17z")).toEqual({ lat: 29.0661, lng: 31.0994 });
    expect(parseMapSpot("https://www.google.com/maps/search/?api=1&query=29.07,31.1")).toEqual({ lat: 29.07, lng: 31.1 });
    expect(parseMapSpot("https://www.google.com/maps/place/x/data=!3d29.0661!4d31.0994")).toEqual({ lat: 29.0661, lng: 31.0994 });
    expect(parseMapSpot("29.0661, 31.0994")).toEqual({ lat: 29.0661, lng: 31.0994 });
    expect(parseMapSpot(29.0661, 31.0994)).toEqual({ lat: 29.0661, lng: 31.0994 });
    expect(parseMapSpot("https://maps.app.goo.gl/abc")).toBeNull();
    expect(parseMapSpot("51.5, -0.12")).toBeNull();
  });

  it("builds a directions link, falling back to an address search", () => {
    expect(mapsDirectionsLink(29.1, 31.1)).toBe("https://www.google.com/maps/dir/?api=1&destination=29.1,31.1");
    expect(mapsDirectionsLink(null, null, "مقبل بني سويف")).toContain("maps/search/?api=1&query=");
    expect(mapsDirectionsLink(null, null, null)).toBeNull();
  });

  it("blocks unsigned, inactive or over-the-limit couriers", () => {
    const ok = { status: "active", declarationSignedAt: new Date(), cashLimit: 2000 };
    expect(courierAssignBlocker(ok, { cashInHand: 500, carrying: 500 }, 900)).toBeNull();
    expect(courierAssignBlocker(ok, { cashInHand: 1500, carrying: 0 }, 600)).toContain("أكتر من الحد");
    expect(courierAssignBlocker({ ...ok, status: "pending" }, undefined, 0)).toContain("مش مفعّل");
    expect(courierAssignBlocker({ ...ok, declarationSignedAt: null }, undefined, 0)).toContain("الإقرار");
    expect(courierAssignBlocker({ ...ok, cashLimit: 0 }, { cashInHand: 99999, carrying: 0 }, 500)).toBeNull();
  });
});

describe("resolveMapSpot", () => {
  it("follows a Google short link to the coordinates, and fetches nothing else", async () => {
    const { resolveMapSpot } = await import("@/lib/store-cycle/couriers");
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      calls.push(String(url));
      return new Response(null, { status: 302, headers: { location: "https://www.google.com/maps/place/x/@29.0630132,31.1003691,17z/data=!3d29.0630132!4d31.1003691" } });
    }) as typeof fetch;
    try {
      expect(await resolveMapSpot("https://maps.app.goo.gl/d3Kq6sSUqLNEEBmu5")).toEqual({ lat: 29.063013, lng: 31.100369 });
      expect(await resolveMapSpot("29.1, 31.1")).toEqual({ lat: 29.1, lng: 31.1 });
      expect(await resolveMapSpot("https://evil.example/maps")).toBeNull();
      expect(calls).toEqual(["https://maps.app.goo.gl/d3Kq6sSUqLNEEBmu5"]);
    } finally {
      globalThis.fetch = original;
    }
  });
});
