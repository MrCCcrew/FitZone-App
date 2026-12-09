import { db } from "@/lib/db";

/**
 * Which shops may set the quantity available for sale of their own products from the shop
 * portal. Kept in SiteContent (no schema change), like the selling-price permission.
 */
const SECTION = "supplier_portal_stock";

async function readIds(): Promise<Set<string>> {
  const row = await db.siteContent.findUnique({ where: { section: SECTION }, select: { content: true } });
  if (!row) return new Set();
  try {
    const parsed = JSON.parse(row.content) as { supplierIds?: unknown };
    return new Set(Array.isArray(parsed.supplierIds) ? parsed.supplierIds.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export async function stockEditors(): Promise<Set<string>> {
  return readIds();
}

export async function canEditStock(supplierId: string): Promise<boolean> {
  return (await readIds()).has(supplierId);
}

export async function setStockEditor(supplierId: string, on: boolean) {
  const ids = await readIds();
  if (on) ids.add(supplierId);
  else ids.delete(supplierId);
  const content = JSON.stringify({ supplierIds: Array.from(ids) });
  await db.siteContent.upsert({ where: { section: SECTION }, create: { section: SECTION, content }, update: { content } });
}
