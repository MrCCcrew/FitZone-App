// Short share links for offers, memberships/packages and products.
// /o/<id> → offer, /m/<id> → subscription, package or custom plan, /p/<id> → product.
// The short link serves a social preview to link-preview bots and forwards people
// to the exact item inside the app.

export type ShareKind = "offer" | "membership" | "product";

export const SHARE_SITE_URL = "https://fitzoneland.com";

const PREFIX: Record<ShareKind, string> = { offer: "o", membership: "m", product: "p" };

export function shareLinkPath(kind: ShareKind, id: string): string {
  return `/${PREFIX[kind]}/${encodeURIComponent(id)}`;
}

export function shareLinkUrl(kind: ShareKind, id: string, base: string = SHARE_SITE_URL): string {
  return `${base.replace(/\/$/, "")}${shareLinkPath(kind, id)}`;
}

/** Where the app should open for a shared item. Packages and custom plans live on the Offers page. */
export function appTargetFor(kind: ShareKind, id: string, membershipKind?: string | null, programKey?: string | null): string {
  const q = encodeURIComponent(id);
  // A program's level (e.g. الطاووس): open the program's level chooser on the Offers page.
  if (kind === "membership" && programKey) return `/?page=offers&program=${encodeURIComponent(programKey)}`;
  if (kind === "offer") return `/?page=offers&offer=${q}`;
  if (kind === "product") return `/?page=productDetail&product=${q}`;
  if (membershipKind === "package" || membershipKind === "custom") return `/?page=offers&plan=${q}`;
  return `/?page=memberships&plan=${q}`;
}

/** Where to send someone when the shared item no longer exists or is no longer on sale. */
export function appFallbackFor(kind: ShareKind, membershipKind?: string | null): string {
  if (kind === "offer") return "/?page=offers&gone=offer";
  if (kind === "product") return "/?page=shop&gone=product";
  if (membershipKind === "package" || membershipKind === "custom") return "/?page=offers&gone=plan";
  return "/?page=memberships&gone=plan";
}

const BOT_PATTERN =
  /facebookexternalhit|facebot|whatsapp|twitterbot|telegrambot|slackbot|linkedinbot|discordbot|pinterest|skypeuripreview|vkshare|redditbot|applebot|googlebot|bingbot|embedly|quora link preview|snapchat|viber|line\//i;

export function isLinkPreviewBot(userAgent: string | null | undefined): boolean {
  return Boolean(userAgent && BOT_PATTERN.test(userAgent));
}

export function whatsappShareUrl(url: string, text?: string): string {
  const message = text ? `${text}\n${url}` : url;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function facebookShareUrl(url: string): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
}

/** Only ids the app itself creates (cuid-like) are accepted in a short link. */
export function isValidShareId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

export function firstImage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.startsWith("[")) {
    try {
      const list = JSON.parse(value) as unknown;
      if (Array.isArray(list)) {
        const found = list.find((item) => typeof item === "string" && item.trim());
        return typeof found === "string" ? found.trim() : null;
      }
    } catch {
      return null;
    }
    return null;
  }
  return value;
}
