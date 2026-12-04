// Sends our own uploaded pictures (R2) through Next's image optimizer, so a 2 MB PNG
// reaches the phone as a small WebP at the size it is shown. Anything else (videos, GIFs,
// local /brand files, data: URLs, other sites) is returned unchanged.

const OPTIMIZABLE_HOSTS = new Set(
  ["pub-0379158b967c4c599f9d754b82418d72.r2.dev", "fitzoneland.com", "www.fitzoneland.com"].filter(Boolean),
);
const OPTIMIZABLE_EXT = /\.(png|jpe?g|webp|avif)$/i;
// Must be widths Next allows (deviceSizes + imageSizes defaults).
const ALLOWED_WIDTHS = [128, 256, 384, 640, 750, 828, 1080, 1200, 1920] as const;
const QUALITY = 75;

function pickWidth(width: number) {
  return ALLOWED_WIDTHS.find((w) => w >= width) ?? ALLOWED_WIDTHS[ALLOWED_WIDTHS.length - 1];
}

export function canOptimizeImage(src: unknown): src is string {
  if (typeof src !== "string" || !src.startsWith("https://")) return false;
  try {
    const url = new URL(src);
    if (url.search) return false;
    return OPTIMIZABLE_HOSTS.has(url.hostname) && OPTIMIZABLE_EXT.test(url.pathname) && !url.pathname.startsWith("/_next/");
  } catch {
    return false;
  }
}

/** URL of `src` resized to about `width` CSS pixels (WebP). */
export function optimizedImageUrl<T extends string | null | undefined>(src: T, width: number): T {
  if (!canOptimizeImage(src)) return src;
  return `/_next/image?url=${encodeURIComponent(src)}&w=${pickWidth(width)}&q=${QUALITY}` as T;
}

/**
 * `src` + `srcSet` for an <img>, so phones get the small copy and wide screens the bigger one.
 * `maxWidth` is the widest the picture is ever shown (CSS pixels).
 */
export function optimizedImageProps(src: string | null | undefined, maxWidth: number) {
  if (!canOptimizeImage(src)) return { src: src ?? undefined };
  const widths = Array.from(
    new Set(ALLOWED_WIDTHS.filter((w) => w >= 256 && w <= pickWidth(maxWidth * 2)).concat(pickWidth(maxWidth))),
  ).sort((a, b) => a - b);
  return {
    src: optimizedImageUrl(src, maxWidth),
    srcSet: widths.map((w) => `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=${QUALITY} ${w}w`).join(", "),
    sizes: `(max-width: ${maxWidth}px) 100vw, ${maxWidth}px`,
  };
}
