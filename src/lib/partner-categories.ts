/** Partner categories. The table PartnerCategory is the source; this list is the fallback
 *  (before the migration runs, or if the read fails) and the seed the migration started from. */
export type PartnerCategoryItem = {
  key: string;
  nameAr: string;
  nameEn: string | null;
  isActive: boolean;
  sortOrder: number;
};

export const DEFAULT_PARTNER_CATEGORIES: PartnerCategoryItem[] = [
  ["beauty_center", "سنتر تجميل", "Beauty Center"],
  ["salon", "كوافير", "Salon"],
  ["pharmacy", "صيدلية", "Pharmacy"],
  ["clinic", "عيادة", "Clinic"],
  ["physiotherapy", "علاج طبيعي", "Physiotherapy"],
  ["nutrition", "دكتور تغذية", "Nutrition"],
  ["nursery", "حضانة", "Nursery"],
  ["education", "مركز تعليم أطفال", "Kids Education"],
  ["clothing", "محل ملابس نسائية", "Women's Clothing"],
  ["spa", "سبا وعافية", "Spa & Wellness"],
  ["restaurant", "مطعم صحي", "Healthy Restaurant"],
  ["sports", "مركز رياضي", "Sports Center"],
  ["supplement", "مكملات غذائية", "Supplements"],
  ["services", "خدمات أخرى", "Other Services"],
  ["other", "خدمات نسائية أخرى", "Other Women's Services"],
].map(([key, nameAr, nameEn], i) => ({ key, nameAr, nameEn, isActive: true, sortOrder: i + 1 }));

/** A stable key for a new category: from the English name when there is one, otherwise random. */
export function makeCategoryKey(nameEn: string | null | undefined, taken: Set<string>) {
  const base =
    String(nameEn ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || `cat_${Math.random().toString(36).slice(2, 8)}`;
  let key = base;
  for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
  return key;
}

export function cleanName(value: unknown, max = 100) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}
