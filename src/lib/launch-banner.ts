import { db } from "@/lib/db";
import { clearPublicApiCache } from "@/lib/public-cache";

/**
 * Countdown ("coming soon") banner shown under the announcements bar.
 *
 * The linked item stays hidden from customers until the countdown ends: while the banner is
 * waiting, the item is switched off (isActive = false), so every listing, share link and
 * checkout already refuses it. When the time comes the item is switched back on and the
 * banner disappears. Kept in SiteContent (no schema change).
 */
export const LAUNCH_BANNER_SECTION = "launch_banner";

export type LaunchTargetType = "offer" | "membership" | "program" | "product";
export const LAUNCH_TARGET_TYPES: LaunchTargetType[] = ["offer", "membership", "program", "product"];

export type LaunchBannerConfig = {
  enabled: boolean;
  title: string;
  titleEn: string | null;
  subtitle: string | null;
  subtitleEn: string | null;
  launchAt: string | null;
  targetType: LaunchTargetType | null;
  targetId: string | null;
  showInPopup: boolean;
  /** Items this banner switched off; switched back on at launch (or when the link is removed). */
  heldIds: string[];
  launched: boolean;
  revision: number;
  updatedAt: string | null;
};

export const EMPTY_LAUNCH_BANNER: LaunchBannerConfig = {
  enabled: false,
  title: "",
  titleEn: null,
  subtitle: null,
  subtitleEn: null,
  launchAt: null,
  targetType: null,
  targetId: null,
  showInPopup: false,
  heldIds: [],
  launched: false,
  revision: 0,
  updatedAt: null,
};

const str = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

export function parseLaunchBanner(raw: string | null | undefined): LaunchBannerConfig {
  if (!raw) return { ...EMPTY_LAUNCH_BANNER };
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    const targetType = LAUNCH_TARGET_TYPES.includes(p.targetType as LaunchTargetType)
      ? (p.targetType as LaunchTargetType)
      : null;
    const launchAt = typeof p.launchAt === "string" && Number.isFinite(Date.parse(p.launchAt)) ? p.launchAt : null;
    return {
      enabled: p.enabled === true,
      title: str(p.title, 120) ?? "",
      titleEn: str(p.titleEn, 120),
      subtitle: str(p.subtitle, 200),
      subtitleEn: str(p.subtitleEn, 200),
      launchAt,
      targetType,
      targetId: targetType ? str(p.targetId, 80) : null,
      showInPopup: p.showInPopup === true,
      heldIds: Array.isArray(p.heldIds) ? p.heldIds.filter((x): x is string => typeof x === "string").slice(0, 50) : [],
      launched: p.launched === true,
      revision: typeof p.revision === "number" && Number.isSafeInteger(p.revision) ? p.revision : 0,
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : null,
    };
  } catch {
    return { ...EMPTY_LAUNCH_BANNER };
  }
}

type CacheState = { fitzoneLaunchBanner?: { config: LaunchBannerConfig; expiresAt: number } };
const g = globalThis as unknown as CacheState;
const CACHE_MS = 5_000;

export function clearLaunchBannerCache() {
  delete g.fitzoneLaunchBanner;
}

export async function readLaunchBanner(fresh = false): Promise<LaunchBannerConfig> {
  const cached = g.fitzoneLaunchBanner;
  if (!fresh && cached && cached.expiresAt > Date.now()) return cached.config;
  const row = await db.siteContent.findUnique({ where: { section: LAUNCH_BANNER_SECTION }, select: { content: true } });
  const config = parseLaunchBanner(row?.content);
  g.fitzoneLaunchBanner = { config, expiresAt: Date.now() + CACHE_MS };
  return config;
}

/** True while the banner is counting down to a linked item (the item is hidden meanwhile). */
export function isWaiting(config: LaunchBannerConfig, now = new Date()): boolean {
  if (!config.enabled || config.launched || !config.launchAt) return false;
  return Date.parse(config.launchAt) > now.getTime();
}

type Tx = Pick<typeof db, "offer" | "membership" | "product" | "siteContent">;

/** Switches the given items of a target type on or off. */
async function setActive(tx: Tx, type: LaunchTargetType, ids: string[], isActive: boolean) {
  if (ids.length === 0) return;
  if (type === "offer") await tx.offer.updateMany({ where: { id: { in: ids } }, data: { isActive } });
  else if (type === "product") await tx.product.updateMany({ where: { id: { in: ids } }, data: { isActive } });
  else await tx.membership.updateMany({ where: { id: { in: ids } }, data: { isActive } });
}

/** The records a target covers. A program covers its choices that are currently shown. */
export async function resolveTargetIds(tx: Tx, type: LaunchTargetType, targetId: string): Promise<string[]> {
  if (type === "offer") {
    const row = await tx.offer.findUnique({ where: { id: targetId }, select: { id: true } });
    return row ? [row.id] : [];
  }
  if (type === "product") {
    const row = await tx.product.findUnique({ where: { id: targetId }, select: { id: true, deletedAt: true } });
    return row && !row.deletedAt ? [row.id] : [];
  }
  if (type === "membership") {
    const row = await tx.membership.findUnique({ where: { id: targetId }, select: { id: true, programKey: true } });
    return row && !row.programKey ? [row.id] : [];
  }
  const rows = await tx.membership.findMany({ where: { programKey: targetId }, select: { id: true, isActive: true } });
  const shown = rows.filter((r) => r.isActive).map((r) => r.id);
  // A program prepared fully switched off is released whole at launch.
  return shown.length > 0 ? shown : rows.map((r) => r.id);
}

async function writeConfig(tx: Tx, config: LaunchBannerConfig) {
  const content = JSON.stringify(config);
  await tx.siteContent.upsert({
    where: { section: LAUNCH_BANNER_SECTION },
    create: { section: LAUNCH_BANNER_SECTION, content },
    update: { content },
  });
}

function clearCaches() {
  clearLaunchBannerCache();
  clearPublicApiCache();
  (globalThis as unknown as { fitzoneSiteContentCache?: unknown }).fitzoneSiteContentCache = undefined;
}

/**
 * Releases the linked item once the countdown is over. Cheap when nothing is due; safe to call
 * from any request (idempotent). Returns the current config.
 */
export async function syncLaunchBanner(now = new Date()): Promise<LaunchBannerConfig> {
  const config = await readLaunchBanner();
  if (!config.enabled || config.launched || !config.launchAt) return config;
  if (Date.parse(config.launchAt) > now.getTime()) return config;

  const released = await db.$transaction(async (tx) => {
    const row = await tx.siteContent.findUnique({ where: { section: LAUNCH_BANNER_SECTION }, select: { content: true } });
    const current = parseLaunchBanner(row?.content);
    if (!current.enabled || current.launched || !current.launchAt || Date.parse(current.launchAt) > now.getTime()) {
      return current;
    }
    if (current.targetType) await setActive(tx, current.targetType, current.heldIds, true);
    const next: LaunchBannerConfig = { ...current, launched: true, heldIds: [] };
    await writeConfig(tx, next);
    return next;
  });
  clearCaches();
  g.fitzoneLaunchBanner = { config: released, expiresAt: Date.now() + CACHE_MS };
  return released;
}

export type LaunchBannerInput = {
  enabled: boolean;
  title: string;
  titleEn: string | null;
  subtitle: string | null;
  subtitleEn: string | null;
  launchAt: string | null;
  targetType: LaunchTargetType | null;
  targetId: string | null;
  showInPopup: boolean;
};

export class LaunchBannerError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function validateLaunchBannerInput(body: unknown): LaunchBannerInput & { expectedRevision: number } {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new LaunchBannerError("بيانات غير صالحة");
  const b = body as Record<string, unknown>;
  const enabled = b.enabled === true;
  const title = str(b.title, 120) ?? "";
  const launchAtRaw = typeof b.launchAt === "string" && b.launchAt ? b.launchAt : null;
  if (launchAtRaw && !/(Z|[+-]\d{2}:\d{2})$/i.test(launchAtRaw)) throw new LaunchBannerError("وقت الإطلاق لازم يكون بتوقيت واضح");
  const launchAt = launchAtRaw ? new Date(launchAtRaw) : null;
  if (launchAt && !Number.isFinite(launchAt.getTime())) throw new LaunchBannerError("وقت الإطلاق غير صالح");
  const targetType = b.targetType == null || b.targetType === ""
    ? null
    : LAUNCH_TARGET_TYPES.includes(b.targetType as LaunchTargetType)
      ? (b.targetType as LaunchTargetType)
      : (() => { throw new LaunchBannerError("نوع الربط غير صالح"); })();
  const targetId = targetType ? str(b.targetId, 80) : null;
  if (targetType && !targetId) throw new LaunchBannerError("اختار الحاجة اللي هتربطها بالبانر");
  if (enabled) {
    if (!title) throw new LaunchBannerError("اكتب عنوان البانر");
    if (!launchAt) throw new LaunchBannerError("حدد وقت نهاية العد التنازلي");
  }
  const expectedRevision = typeof b.expectedRevision === "number" && Number.isSafeInteger(b.expectedRevision) ? b.expectedRevision : -1;
  return {
    enabled,
    title,
    titleEn: str(b.titleEn, 120),
    subtitle: str(b.subtitle, 200),
    subtitleEn: str(b.subtitleEn, 200),
    launchAt: launchAt ? launchAt.toISOString() : null,
    targetType,
    targetId,
    showInPopup: targetType ? b.showInPopup === true : false,
    expectedRevision,
  };
}

/**
 * Saves the banner. Items held by the previous version are switched back on first; the new
 * target is then switched off while the countdown runs.
 */
export async function saveLaunchBanner(input: LaunchBannerInput & { expectedRevision: number }): Promise<LaunchBannerConfig> {
  const now = new Date();
  const saved = await db.$transaction(async (tx) => {
    const row = await tx.siteContent.findUnique({ where: { section: LAUNCH_BANNER_SECTION }, select: { content: true } });
    const previous = parseLaunchBanner(row?.content);
    if (input.expectedRevision !== previous.revision) {
      throw new LaunchBannerError("البانر اتعدل من جلسة تانية — حدّث الصفحة وحاول تاني", 409);
    }
    const sameLaunch =
      previous.launched &&
      previous.launchAt === input.launchAt &&
      previous.targetType === input.targetType &&
      previous.targetId === input.targetId;

    if (input.enabled && input.launchAt && Date.parse(input.launchAt) <= now.getTime() && !sameLaunch) {
      throw new LaunchBannerError("وقت نهاية العد التنازلي لازم يكون في المستقبل");
    }

    // Release whatever the previous version was holding back.
    if (!previous.launched && previous.targetType && previous.heldIds.length > 0) {
      await setActive(tx, previous.targetType, previous.heldIds, true);
    }

    let heldIds: string[] = [];
    let launched = false;
    const waiting = input.enabled && input.launchAt !== null && Date.parse(input.launchAt) > now.getTime();
    if (input.targetType && input.targetId) {
      const ids = await resolveTargetIds(tx, input.targetType, input.targetId);
      if (ids.length === 0) throw new LaunchBannerError("الحاجة المربوطة مش موجودة");
      if (waiting) {
        await setActive(tx, input.targetType, ids, false);
        heldIds = ids;
      } else {
        launched = sameLaunch;
      }
    } else {
      launched = sameLaunch;
    }

    const next: LaunchBannerConfig = {
      ...input,
      heldIds,
      launched,
      revision: previous.revision + 1,
      updatedAt: now.toISOString(),
    };
    delete (next as { expectedRevision?: number }).expectedRevision;
    await writeConfig(tx, next);
    return next;
  });
  clearCaches();
  return saved;
}

/** What customers get: only while the countdown is running. */
export async function publicLaunchBanner(now = new Date()) {
  const config = await syncLaunchBanner(now);
  if (!isWaiting(config, now)) return null;
  return {
    title: config.title,
    titleEn: config.titleEn,
    subtitle: config.subtitle,
    subtitleEn: config.subtitleEn,
    launchAt: config.launchAt as string,
    updatedAt: config.updatedAt,
  };
}
