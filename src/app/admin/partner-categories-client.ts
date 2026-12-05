"use client";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { DEFAULT_PARTNER_CATEGORIES, type PartnerCategoryItem } from "@/lib/partner-categories";

// One shared copy for every screen; refreshed after the admin changes the list.
let items: PartnerCategoryItem[] = DEFAULT_PARTNER_CATEGORIES;
let loaded = false;
const listeners = new Set<() => void>();

export async function reloadPartnerCategories() {
  try {
    const res = await fetch("/api/public/partner-categories", { cache: "no-store" });
    const data = (await res.json()) as PartnerCategoryItem[];
    if (Array.isArray(data) && data.length) items = data;
  } catch {
    /* keep what we have */
  }
  loaded = true;
  listeners.forEach((l) => l());
}

export function setPartnerCategories(next: PartnerCategoryItem[]) {
  items = next;
  loaded = true;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePartnerCategories() {
  const list = useSyncExternalStore(subscribe, () => items, () => DEFAULT_PARTNER_CATEGORIES);
  useEffect(() => {
    if (!loaded) void reloadPartnerCategories();
  }, []);
  return useMemo(() => {
    const labels: Record<string, string> = {};
    const labelsEn: Record<string, string> = {};
    for (const c of list) {
      labels[c.key] = c.nameAr;
      labelsEn[c.key] = c.nameEn || c.nameAr;
    }
    /** Categories to pick from: the shown ones, plus the partner's current one even if hidden. */
    const options = (current?: string | null) =>
      list.filter((c) => c.isActive || c.key === current).map((c) => [c.key, c.nameAr] as const);
    return { list, labels, labelsEn, options };
  }, [list]);
}
