import { db } from "@/lib/db";

/**
 * Which shops may change the selling price of their own products from the shop portal.
 * Kept in SiteContent (no schema change): { supplierIds: string[] }.
 */
const SECTION = "supplier_portal_selling_price";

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

export async function sellingPriceEditors(): Promise<Set<string>> {
  return readIds();
}

export async function canEditSellingPrice(supplierId: string): Promise<boolean> {
  return (await readIds()).has(supplierId);
}

export async function setSellingPriceEditor(supplierId: string, on: boolean) {
  const ids = await readIds();
  if (on) ids.add(supplierId);
  else ids.delete(supplierId);
  const content = JSON.stringify({ supplierIds: Array.from(ids) });
  await db.siteContent.upsert({ where: { section: SECTION }, create: { section: SECTION, content }, update: { content } });
}
