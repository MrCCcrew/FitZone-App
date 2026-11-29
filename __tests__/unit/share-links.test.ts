import { describe, expect, it } from "vitest";
import {
  appFallbackFor,
  appTargetFor,
  firstImage,
  isLinkPreviewBot,
  isValidShareId,
  shareLinkPath,
  shareLinkUrl,
  whatsappShareUrl,
} from "@/lib/share-links";

describe("share links", () => {
  it("builds short paths and full links", () => {
    expect(shareLinkPath("offer", "abc123")).toBe("/o/abc123");
    expect(shareLinkPath("membership", "m1")).toBe("/m/m1");
    expect(shareLinkPath("product", "p1")).toBe("/p/p1");
    expect(shareLinkUrl("product", "p1")).toBe("https://fitzoneland.com/p/p1");
    expect(shareLinkUrl("offer", "x", "https://staging.example.com/")).toBe("https://staging.example.com/o/x");
  });

  it("opens subscriptions on Memberships and packages/custom plans on Offers", () => {
    expect(appTargetFor("offer", "o1")).toBe("/?page=offers&offer=o1");
    expect(appTargetFor("membership", "s1", "subscription")).toBe("/?page=memberships&plan=s1");
    expect(appTargetFor("membership", "k1", "package")).toBe("/?page=offers&plan=k1");
    expect(appTargetFor("membership", "c1", "custom")).toBe("/?page=offers&plan=c1");
    expect(appTargetFor("product", "p1")).toBe("/?page=productDetail&product=p1");
    expect(appFallbackFor("offer")).toBe("/?page=offers&gone=offer");
    expect(appFallbackFor("product")).toBe("/?page=shop&gone=product");
  });

  it("tells preview bots from people", () => {
    expect(isLinkPreviewBot("facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)")).toBe(true);
    expect(isLinkPreviewBot("WhatsApp/2.23.20.0 A")).toBe(true);
    expect(isLinkPreviewBot("TelegramBot (like TwitterBot)")).toBe(true);
    expect(isLinkPreviewBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148")).toBe(false);
    expect(isLinkPreviewBot(null)).toBe(false);
  });

  it("accepts only safe ids", () => {
    expect(isValidShareId("cmabc123xyz")).toBe(true);
    expect(isValidShareId("../etc")).toBe(false);
    expect(isValidShareId("")).toBe(false);
  });

  it("takes the first product image from JSON or a plain URL", () => {
    expect(firstImage('["https://cdn/x.jpg","https://cdn/y.jpg"]')).toBe("https://cdn/x.jpg");
    expect(firstImage("https://cdn/z.jpg")).toBe("https://cdn/z.jpg");
    expect(firstImage("[]")).toBe(null);
    expect(firstImage(null)).toBe(null);
  });

  it("puts the title before the link in a WhatsApp share", () => {
    expect(whatsappShareUrl("https://fitzoneland.com/o/1", "عرض")).toBe(
      `https://wa.me/?text=${encodeURIComponent("عرض\nhttps://fitzoneland.com/o/1")}`,
    );
  });
});
