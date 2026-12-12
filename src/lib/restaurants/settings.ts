import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

/**
 * One admin switch that shows / hides everything about healthy restaurants on the site,
 * plus a private preview link: while the section is hidden, whoever opens the link (the manager,
 * a tester) sees and can order from it — including restaurants that are not published yet.
 */
export const RESTAURANTS_SETTINGS_SECTION = "healthy_restaurants_settings";
export const PREVIEW_COOKIE = "fz_rest_preview";
export const PREVIEW_DAYS = 14;

type Settings = { enabled: boolean; previewKey: string | null };

async function readSettings(): Promise<Settings> {
  try {
    const row = await db.siteContent.findUnique({ where: { section: RESTAURANTS_SETTINGS_SECTION }, select: { content: true } });
    if (!row?.content) return { enabled: false, previewKey: null };
    const data = JSON.parse(row.content) as { enabled?: unknown; previewKey?: unknown };
    return { enabled: data.enabled === true, previewKey: typeof data.previewKey === "string" && data.previewKey.length >= 24 ? data.previewKey : null };
  } catch {
    return { enabled: false, previewKey: null };
  }
}

async function writeSettings(next: Settings): Promise<void> {
  const content = JSON.stringify(next);
  await db.siteContent.upsert({
    where: { section: RESTAURANTS_SETTINGS_SECTION },
    create: { section: RESTAURANTS_SETTINGS_SECTION, content },
    update: { content },
  });
}

/** Shown to every customer. Off until the admin turns it on. */
export async function restaurantsEnabled(): Promise<boolean> {
  return (await readSettings()).enabled;
}

export async function setRestaurantsEnabled(enabled: boolean): Promise<void> {
  const s = await readSettings();
  await writeSettings({ ...s, enabled });
}

/** The preview key (made on first use). A new key cuts off every link given out before. */
export async function previewKey(renew = false): Promise<string> {
  const s = await readSettings();
  if (s.previewKey && !renew) return s.previewKey;
  const key = randomBytes(24).toString("base64url");
  await writeSettings({ ...s, previewKey: key });
  return key;
}

const cookieValue = (key: string) => createHash("sha256").update(`fz-rest-preview:${key}`).digest("base64url");

export async function isPreviewKey(candidate: string | null | undefined): Promise<boolean> {
  const s = await readSettings();
  if (!s.previewKey || !candidate) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(s.previewKey);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function previewCookieFor(key: string) {
  return { name: PREVIEW_COOKIE, value: cookieValue(key), maxAge: PREVIEW_DAYS * 24 * 3600 };
}

/** This browser opened the current preview link (and the link was not renewed since). */
export async function hasPreviewAccess(): Promise<boolean> {
  const s = await readSettings();
  if (!s.previewKey) return false;
  try {
    const jar = await cookies();
    const got = jar.get(PREVIEW_COOKIE)?.value ?? "";
    const want = cookieValue(s.previewKey);
    return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
  } catch {
    return false;
  }
}

/** What this visitor sees: "live" (switched on), "preview" (hidden, but this browser has the link) or "off". */
export async function restaurantsAccess(): Promise<"live" | "preview" | "off"> {
  if (await restaurantsEnabled()) return "live";
  return (await hasPreviewAccess()) ? "preview" : "off";
}
