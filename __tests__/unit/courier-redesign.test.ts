import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
import { cairoDay, cairoDayStart, courierRange } from "@/lib/store-cycle/courier-days";
import { normalizeDialPhone } from "@/lib/store-cycle/couriers";
import { sniffImage } from "@/lib/sniff-image";
import { makeT, formatters } from "@/app/courier/i18n";

describe("Cairo days", () => {
  it("starts a winter day at 22:00 UTC the day before", () => {
    expect(cairoDayStart("2026-12-05")?.toISOString()).toBe("2026-12-04T22:00:00.000Z");
  });
  it("starts a summer day at 21:00 UTC the day before", () => {
    expect(cairoDayStart("2026-07-10")?.toISOString()).toBe("2026-07-09T21:00:00.000Z");
  });
  it("rejects bad days", () => {
    expect(cairoDayStart("2026-02-30")).toBeNull();
    expect(cairoDayStart("x")).toBeNull();
  });
  it("knows the Cairo date late at night UTC", () => {
    expect(cairoDay(new Date("2026-12-04T22:30:00Z"))).toBe("2026-12-05");
  });
  it("defaults to the last 30 days ending today", () => {
    const now = new Date("2026-12-05T10:00:00Z");
    const r = courierRange(null, null, now);
    expect(r.to).toBe("2026-12-05");
    expect(r.from).toBe("2026-11-06");
    expect(r.end.toISOString()).toBe("2026-12-05T22:00:00.000Z");
  });
  it("swaps nothing silently but clamps the future and a too-long span", () => {
    const now = new Date("2026-12-05T10:00:00Z");
    expect(courierRange("2026-12-01", "2027-01-01", now).to).toBe("2026-12-05");
    expect(courierRange("2026-12-04", "2026-12-01", now).from).toBe("2026-12-01");
    expect(courierRange("2020-01-01", "2026-12-05", now).from).toBe("2025-12-05");
  });
  it("one day covers exactly 24 hours", () => {
    const r = courierRange("2026-12-03", "2026-12-03", new Date("2026-12-05T10:00:00Z"));
    expect(r.end.getTime() - r.start.getTime()).toBe(24 * 3600 * 1000);
  });
});

describe("office phone", () => {
  it("keeps real numbers and drops junk", () => {
    expect(normalizeDialPhone("010 1234-5678")).toBe("01012345678");
    expect(normalizeDialPhone("+20 100 123 4567")).toBe("+201001234567");
    expect(normalizeDialPhone("٠١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
    expect(normalizeDialPhone("call me")).toBe("");
    expect(normalizeDialPhone("")).toBe("");
  });
});

describe("photo check", () => {
  it("knows JPEG, PNG and WebP by their bytes", () => {
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))?.type).toBe("image/jpeg");
    expect(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.type).toBe("image/png");
    expect(sniffImage(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]))?.type).toBe("image/webp");
    expect(sniffImage(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
  });
});

describe("app wording", () => {
  it("fills values in both languages", () => {
    expect(makeT("ar")("collect", { amount: "50 ج" })).toBe("حصّل 50 ج");
    expect(makeT("en")("collect", { amount: "EGP 50" })).toBe("Collect EGP 50");
  });
  it("shows times on a 12-hour clock", () => {
    expect(formatters("en").dateTime("2026-12-05T13:05:00Z")).toMatch(/3:05\s?PM/);
  });
});
