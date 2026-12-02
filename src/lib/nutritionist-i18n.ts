import { db } from "@/lib/db";

/**
 * English name / bio of each nutrition doctor, kept in site content
 * (no database column change): { [profileId]: { nameEn, bioEn } }.
 */
export const NUTRITIONIST_I18N_SECTION = "nutritionist_i18n";

export type NutritionistI18n = Record<string, { nameEn?: string; bioEn?: string }>;

export function parseNutritionistI18n(raw: string | null | undefined): NutritionistI18n {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as NutritionistI18n) : {};
  } catch {
    return {};
  }
}

export async function readNutritionistI18n(): Promise<NutritionistI18n> {
  const row = await db.siteContent.findUnique({ where: { section: NUTRITIONIST_I18N_SECTION } }).catch(() => null);
  return parseNutritionistI18n(row?.content);
}

export async function saveNutritionistI18n(profileId: string, value: { nameEn?: string | null; bioEn?: string | null }) {
  const all = await readNutritionistI18n();
  const nameEn = (value.nameEn ?? "").trim().slice(0, 120);
  const bioEn = (value.bioEn ?? "").trim().slice(0, 2000);
  if (nameEn || bioEn) all[profileId] = { ...(nameEn ? { nameEn } : {}), ...(bioEn ? { bioEn } : {}) };
  else delete all[profileId];
  const content = JSON.stringify(all);
  await db.siteContent.upsert({
    where: { section: NUTRITIONIST_I18N_SECTION },
    create: { section: NUTRITIONIST_I18N_SECTION, content },
    update: { content },
  });
}

const EN_DAYS: Record<string, string> = {
  "الأحد": "Sunday", "الاثنين": "Monday", "الإثنين": "Monday", "الثلاثاء": "Tuesday", "الأربعاء": "Wednesday",
  "الخميس": "Thursday", "الجمعة": "Friday", "السبت": "Saturday",
};

/** English label of a booking slot, made from its day and time (e.g. "Sunday 10:00 AM"). */
export function englishSlotLabel(slot: { label: string; day?: string; time?: string; labelEn?: string }) {
  if (slot.labelEn) return slot.labelEn;
  const day = slot.day ? EN_DAYS[slot.day.trim()] : undefined;
  const m = /^(\d{1,2}):(\d{2})/.exec(slot.time ?? "");
  if (!day || !m) return slot.label;
  const h = Number(m[1]);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${day} ${h12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}
