import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

function list(value: string | null) {
  try {
    const v = value ? JSON.parse(value) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/**
 * One product in the same shape the store uses, for the admin's "preview in the store" —
 * also for products that are hidden or still waiting for approval. Admin only; customers never get it.
 */
export async function GET(req: Request) {
  let guard = await requireAdminFeature("products");
  if ("error" in guard) guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;

  const id = new URL(req.url).searchParams.get("id")?.trim();
  if (!id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });

  const p = await db.product.findFirst({
    where: { id, deletedAt: null },
    include: {
      variants: { where: { isActive: true }, select: { id: true, size: true, color: true, sku: true, price: true, image: true, stock: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!p) return NextResponse.json({ error: "المنتج مش موجود" }, { status: 404 });
  // "&edit=1": show the shop's change that is waiting for approval, as it would look once approved.
  if (new URL(req.url).searchParams.get("edit") === "1" && p.pendingEdit) {
    try {
      const e = JSON.parse(p.pendingEdit) as { name?: string; description?: string; category?: string; images?: string[]; sizes?: string[]; colors?: string[] };
      if (typeof e.name === "string" && e.name) p.name = e.name;
      if (typeof e.description === "string") p.description = e.description;
      if (typeof e.category === "string" && e.category) p.category = e.category;
      if (Array.isArray(e.images)) p.images = JSON.stringify(e.images);
      if (Array.isArray(e.sizes)) p.sizes = JSON.stringify(e.sizes);
      if (Array.isArray(e.colors)) p.colors = JSON.stringify(e.colors);
    } catch {
      /* keep the published details */
    }
  }
  const category = await db.productCategory.findUnique({ where: { key: p.category }, select: { label: true, sizeType: true } });
  const available = (stock: number, reserved = 0) => (p.trackInventory ? Math.max(0, stock - reserved) : 1);

  return NextResponse.json({
    product: {
      id: p.id,
      name: p.name,
      price: p.price,
      oldPrice: p.oldPrice,
      vatEnabled: p.vatEnabled,
      category: p.category,
      categoryLabel: category?.label || p.category,
      sizeType: category?.sizeType === "clothing" || category?.sizeType === "shoes" ? category.sizeType : "none",
      description: p.description || "",
      images: list(p.images),
      sizes: list(p.sizes),
      colors: list(p.colors),
      variants: p.variants.map((v) => ({ id: v.id, size: v.size, color: v.color, sku: v.sku, price: v.price, image: v.image, stock: available(v.stock) })),
      faqs: list(p.faqs),
      whoShouldBuy: list(p.whoShouldBuy),
      importantInfo: p.importantInfo ?? null,
      disclaimer: p.disclaimer ?? null,
      editorialReview: p.editorialReview ?? null,
      unitLabel: p.unitLabel ?? null,
      rating: 0,
      reviewCount: 0,
      soldCount: 0,
      createdAt: p.createdAt.toISOString(),
      isNew: p.isNew,
      isBestSeller: p.isBestSeller,
      isFeatured: p.isFeatured,
      stock: available(p.stock, p.reservedStock),
    },
    published: p.isActive && p.approvalStatus === "approved",
  });
}
