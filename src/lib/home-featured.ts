import { db } from "@/lib/db";

/** At most this many items (offers, packages, programs, customization plans) on the home page. */
export const HOME_FEATURED_MAX = 3;

export const HOME_FEATURED_FULL_MESSAGE = `فيه ${HOME_FEATURED_MAX} مميزين في الصفحة الرئيسية بالفعل. شيل التمييز من واحد الأول.`;

type Exclude = { offerId?: string | null; membershipIds?: string[]; programKey?: string | null };

/**
 * Items featured on the home page right now. A program counts once however many of its
 * packages are featured. Expired or inactive offers don't take a place.
 */
export async function countHomeFeatured(exclude: Exclude = {}, client = db): Promise<number> {
  const now = new Date();
  const [offers, memberships] = await Promise.all([
    client.offer.count({
      where: {
        showOnHome: true,
        isActive: true,
        expiresAt: { gt: now },
        ...(exclude.offerId ? { id: { not: exclude.offerId } } : {}),
      },
    }),
    client.membership.findMany({
      where: {
        showOnHome: true,
        isActive: true,
        programHidden: false,
        ...(exclude.membershipIds?.length ? { id: { notIn: exclude.membershipIds } } : {}),
      },
      select: { id: true, programKey: true },
    }),
  ]);
  const keys = new Set<string>();
  for (const m of memberships) {
    if (m.programKey && m.programKey === exclude.programKey) continue;
    keys.add(m.programKey ? `program:${m.programKey}` : `membership:${m.id}`);
  }
  return offers + keys.size;
}

/** True when one more item can be featured. */
export async function hasHomeFeaturedSlot(exclude: Exclude = {}, client = db) {
  return (await countHomeFeatured(exclude, client)) < HOME_FEATURED_MAX;
}
