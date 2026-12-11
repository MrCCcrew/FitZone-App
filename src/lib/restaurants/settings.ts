import { db } from "@/lib/db";

/** One admin switch that shows / hides everything about healthy restaurants on the site. */
export const RESTAURANTS_SETTINGS_SECTION = "healthy_restaurants_settings";

export async function restaurantsEnabled(): Promise<boolean> {
  try {
    const row = await db.siteContent.findUnique({ where: { section: RESTAURANTS_SETTINGS_SECTION }, select: { content: true } });
    if (!row?.content) return true;
    const data = JSON.parse(row.content) as { enabled?: unknown };
    return data.enabled !== false;
  } catch {
    return true;
  }
}

export async function setRestaurantsEnabled(enabled: boolean): Promise<void> {
  const content = JSON.stringify({ enabled });
  await db.siteContent.upsert({
    where: { section: RESTAURANTS_SETTINGS_SECTION },
    create: { section: RESTAURANTS_SETTINGS_SECTION, content },
    update: { content },
  });
}
