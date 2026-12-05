import { afterEach, describe, expect, it } from "vitest";

afterEach(() => {
  delete process.env.ANALYTICS_TRUST_PROXY_GEO;
});
import {
  getAnalyticsRequestContext,
  parseAnalyticsUserAgent,
} from "@/lib/analytics/privacy";

describe("analytics request context", () => {
  it("detects common mobile browser/platform", () => {
    const result = parseAnalyticsUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
    );

    expect(result).toEqual({
      deviceType: "mobile",
      browser: "Safari",
      operatingSystem: "iOS",
    });
  });

  it("detects desktop Chrome on Windows", () => {
    const result = parseAnalyticsUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36",
    );

    expect(result).toEqual({
      deviceType: "desktop",
      browser: "Chrome",
      operatingSystem: "Windows",
    });
  });

  it("ignores geo headers unless trusted-proxy mode is enabled", () => {
    const headers = new Headers({
      "user-agent":
        "Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36",
      "cf-ipcountry": "kw",
      "x-country-code": "eg",
      "x-city": "Spoofed City",
    });

    const result = getAnalyticsRequestContext(headers);

    expect(result.countryCode).toBeUndefined();
    expect(result.city).toBeUndefined();
    expect(result.deviceType).toBe("mobile");
  });

  it("accepts infrastructure geo only after trusted-proxy mode is enabled", () => {
    process.env.ANALYTICS_TRUST_PROXY_GEO = "true";

    const result = getAnalyticsRequestContext(
      new Headers({
        "user-agent":
          "Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36",
        "cf-ipcountry": "kw",
      }),
    );

    expect(result.countryCode).toBe("KW");
    expect(result.deviceType).toBe("mobile");
    expect(result.browser).toBe("Chrome");
    expect(result.operatingSystem).toBe("Android");
  });

  it("does not derive geography when proxy headers are absent", () => {
    const result = getAnalyticsRequestContext(
      new Headers({
        "user-agent": "Mozilla/5.0",
      }),
    );

    expect(result.countryCode).toBeUndefined();
    expect(result.countryName).toBeUndefined();
    expect(result.region).toBeUndefined();
    expect(result.city).toBeUndefined();
  });
});

import { analyticsSessionSource, arabicCountryName } from "@/lib/analytics/privacy";

describe("analytics geo from Cloudflare (trusted mode)", () => {
  it("reads country, region and city and names the country in Arabic", () => {
    process.env.ANALYTICS_TRUST_PROXY_GEO = "true";
    const result = getAnalyticsRequestContext(
      new Headers({ "cf-ipcountry": "EG", "cf-region": "Beni Suweif", "cf-ipcity": "Beni Suef" }),
    );
    expect(result.countryCode).toBe("EG");
    expect(result.countryName).toBe(arabicCountryName("EG"));
    expect(result.region).toBe("Beni Suweif");
    expect(result.city).toBe("Beni Suef");
  });
  it("drops Cloudflare's unknown and Tor codes", () => {
    process.env.ANALYTICS_TRUST_PROXY_GEO = "true";
    expect(getAnalyticsRequestContext(new Headers({ "cf-ipcountry": "XX" })).countryCode).toBeUndefined();
    expect(getAnalyticsRequestContext(new Headers({ "cf-ipcountry": "T1" })).countryCode).toBeUndefined();
  });
});

describe("where a visit came from", () => {
  it("keeps only the other site's host and ignores our own site", () => {
    expect(analyticsSessionSource("https://www.google.com/search?q=gym", "/").referrer).toBe("google.com");
    expect(analyticsSessionSource("https://fitzoneland.com/shop", "/").referrer).toBeUndefined();
    expect(analyticsSessionSource("https://www.fitzoneland.com/", "/").referrer).toBeUndefined();
    expect(analyticsSessionSource("", "/").referrer).toBeUndefined();
  });
  it("reads campaign tags and ad click ids from the landing link", () => {
    expect(analyticsSessionSource("", "/?utm_source=facebook&utm_medium=paid&utm_campaign=pink")).toEqual({ utmSource: "facebook", utmMedium: "paid", utmCampaign: "pink" });
    expect(analyticsSessionSource("", "/shop?fbclid=" + "a".repeat(120))).toEqual({ utmSource: "facebook", utmMedium: "social" });
    expect(analyticsSessionSource("", "/?gclid=abc")).toEqual({ utmSource: "google", utmMedium: "cpc" });
  });
});
