import sharp from "sharp";

const COMPRESSIBLE = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const MAX_SIDE = 1920;

export type CompressedUpload = { buffer: Buffer; contentType: string; extension: string };

/**
 * Turns an uploaded photo into a WebP no wider/taller than 1920px (keeps transparency,
 * fixes phone rotation). GIFs, videos and anything sharp can't read are kept as uploaded,
 * and so is a photo that would not get smaller.
 */
export async function compressImageUpload(
  buffer: Buffer,
  contentType: string,
  extension: string,
  maxSide = MAX_SIDE,
): Promise<CompressedUpload> {
  const original = { buffer, contentType, extension };
  if (!COMPRESSIBLE.has(contentType)) return original;
  try {
    const out = await sharp(buffer, { limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();
    if (out.length >= buffer.length * 0.95) return original;
    return { buffer: out, contentType: "image/webp", extension: ".webp" };
  } catch (error) {
    console.warn("[UPLOAD_COMPRESS]", error instanceof Error ? error.message : "unknown");
    return original;
  }
}
