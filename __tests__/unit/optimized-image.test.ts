import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { canOptimizeImage, optimizedImageUrl } from "@/lib/optimized-image";
import { compressImageUpload } from "@/lib/compress-upload";

const R2 = "https://pub-0379158b967c4c599f9d754b82418d72.r2.dev";

describe("optimizedImageUrl", () => {
  it("routes our R2 photos through the optimizer at an allowed width", () => {
    const src = `${R2}/hero/1790000000000-abc.png`;
    expect(optimizedImageUrl(src, 1080)).toBe(`/_next/image?url=${encodeURIComponent(src)}&w=1080&q=75`);
    expect(optimizedImageUrl(src, 700)).toContain("&w=750&");
    expect(optimizedImageUrl(src, 5000)).toContain("&w=1920&");
  });

  it("leaves everything else alone", () => {
    for (const src of [
      "/brand/logo.png",
      `${R2}/general/clip.mp4`,
      `${R2}/general/anim.gif`,
      "https://example.com/a.png",
      "data:image/png;base64,AAAA",
      `${R2}/hero/a.png?v=2`,
      "",
    ]) {
      expect(optimizedImageUrl(src, 640)).toBe(src);
    }
    expect(optimizedImageUrl(undefined, 640)).toBeUndefined();
    expect(optimizedImageUrl(null, 640)).toBeNull();
    expect(canOptimizeImage(`${R2}/general/a.JPG`)).toBe(true);
  });
});

describe("compressImageUpload", () => {
  it("turns a big PNG into a WebP no larger than 1920px", async () => {
    const png = await sharp({
      create: { width: 3000, height: 1500, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 40 } },
    })
      .png()
      .toBuffer();
    const out = await compressImageUpload(png, "image/png", ".png");
    expect(out.contentType).toBe("image/webp");
    expect(out.extension).toBe(".webp");
    expect(out.buffer.length).toBeLessThan(png.length);
    const meta = await sharp(out.buffer).metadata();
    expect(meta.width).toBe(1920);
    expect(meta.height).toBe(960);
  });

  it("keeps GIFs, videos and unreadable files as uploaded", async () => {
    const junk = Buffer.from("not an image");
    expect(await compressImageUpload(junk, "image/png", ".png")).toEqual({ buffer: junk, contentType: "image/png", extension: ".png" });
    expect((await compressImageUpload(junk, "image/gif", ".gif")).contentType).toBe("image/gif");
    expect((await compressImageUpload(junk, "video/mp4", ".mp4")).extension).toBe(".mp4");
  });
});
