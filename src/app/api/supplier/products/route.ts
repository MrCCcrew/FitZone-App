import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSupplierPortal } from "@/lib/store-cycle/supplier-session";
import { round2 } from "@/lib/store-cycle/money";
import { canEditSellingPrice } from "@/lib/store-cycle/supplier-selling-price";
import { canEditStock } from "@/lib/store-cycle/supplier-stock-editors";
import { logAudit } from "@/lib/audit-context";

export const dynamic = "force-dynamic";

function parseImages(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

type Nutrition = { calories: number | null; protein: number | null; carbs: number | null; fat: number | null };
type EditableDetails = { name: string; description: string; category: string; sku: string; images: string[]; sizes: string[]; colors: string[] } & Partial<Nutrition>;

function productDetails(p: { name: string; description: string | null; category: string; supplierSku: string | null; images: string | null; sizes: string | null; colors: string | null } & Partial<Nutrition>): EditableDetails {
  return {
    name: p.name,
    description: p.description ?? "",
    category: p.category,
    sku: p.supplierSku ?? "",
    images: parseImages(p.images),
    sizes: parseImages(p.sizes),
    colors: parseImages(p.colors),
    calories: p.calories ?? null,
    protein: p.protein ?? null,
    carbs: p.carbs ?? null,
    fat: p.fat ?? null,
  };
}

/** Meal nutrition from the form: empty → null, otherwise a sane number. */
function nutritionOf(body: Record<string, unknown> | null): Nutrition {
  const num = (v: unknown, max: number, int = false) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max) return null;
    return int ? Math.round(n) : Math.round(n * 10) / 10;
  };
  return { calories: num(body?.calories, 5000, true), protein: num(body?.protein, 500), carbs: num(body?.carbs, 1000), fat: num(body?.fat, 500) };
}

/** A restaurant writes its own menu section (e.g. «سلطات»); shops pick a store category. */
async function categoryFor(kind: string, raw: unknown): Promise<string | null> {
  const value = String(raw ?? "").trim();
  if (kind === "restaurant") return value.slice(0, 60) || "وجبات";
  if (!value) return null;
  const row = await db.productCategory.findUnique({ where: { key: value }, select: { key: true } });
  return row?.key ?? null;
}

function parseEdit(raw: string | null): Partial<EditableDetails> | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? (v as Partial<EditableDetails>) : null;
  } catch {
    return null;
  }
}

const cleanList = (list: unknown, max: number) =>
  Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim().slice(0, 500)).slice(0, max) : [];

/** The shop's own products, with its supply price and availability. */
export async function GET() {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const [rows, categories] = await Promise.all([
    db.product.findMany({
      where: { supplierId: guard.ctx.supplier.id, deletedAt: null },
      orderBy: [{ approvalStatus: "asc" }, { updatedAt: "desc" }],
      select: {
        id: true,
        name: true,
        images: true,
        price: true,
        oldPrice: true,
        costPrice: true,
        category: true,
        isActive: true,
        supplierAvailable: true,
        supplierSku: true,
        approvalStatus: true,
        approvalNote: true,
        description: true,
        sizes: true,
        colors: true,
        pendingEdit: true,
        pendingEditAt: true,
        pendingEditNote: true,
        calories: true,
        protein: true,
        carbs: true,
        fat: true,
        trackInventory: true,
        stock: true,
        reservedStock: true,
        _count: { select: { variants: true, consignmentLots: { where: { status: "open", quantityAvailable: { gt: 0 } } } } },
      },
    }),
    db.productCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { key: true, label: true } }),
  ]);
  return NextResponse.json({
    permissions: {
      canAddProducts: guard.ctx.supplier.portalCanAddProducts,
      canEditPrices: guard.ctx.supplier.portalCanEditPrices && guard.ctx.supplier.settlementMode === "cost_price",
      canEditSellingPrices: await canEditSellingPrice(guard.ctx.supplier.id),
      canEditStock: await canEditStock(guard.ctx.supplier.id),
      settlementMode: guard.ctx.supplier.settlementMode,
    },
    // Restaurants: their products are meals with a free-text menu section and nutrition facts.
    kind: guard.ctx.supplier.kind,
    categories: guard.ctx.supplier.kind === "restaurant" ? [] : categories,
    products: rows.map((p: (typeof rows)[number]) => ({
      id: p.id,
      name: p.name,
      image: parseImages(p.images)[0] ?? null,
      sellingPrice: p.price,
      oldPrice: p.oldPrice,
      supplyPrice: p.costPrice,
      category: p.category,
      sku: p.supplierSku,
      approvalStatus: p.approvalStatus,
      approvalNote: p.approvalNote,
      // Everything the shop can change (for its edit form). A change waiting for approval wins.
      details: { ...productDetails(p), ...(parseEdit(p.pendingEdit) ?? {}) },
      editPending: !!p.pendingEditAt,
      editNote: p.pendingEditNote,
      available: p.supplierAvailable,
      onSale: p.isActive && p.approvalStatus === "approved",
      stock: p.trackInventory ? Math.max(0, p.stock - p.reservedStock) : null,
      // The shop sets the quantity only of products it ships itself: not stock held at the club
      // (consignment) and not products with sizes/colours (each has its own stock).
      stockLockedReason:
        p._count.consignmentLots > 0
          ? "club_stock"
          : p._count.variants > 0
            ? "variants"
            : null,
    })),
  });
}

/** Availability on/off, and the supply price when the shop is allowed to edit it. */
export async function PATCH(req: Request) {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const { supplier, userId } = guard.ctx;
  const body = (await req.json().catch(() => null)) as { productId?: string; available?: boolean; supplyPrice?: number; sellingPrice?: number; availableQty?: number } | null;
  if (!body?.productId) return NextResponse.json({ error: "productId مطلوب" }, { status: 400 });

  const product = await db.product.findFirst({
    where: { id: body.productId, supplierId: supplier.id, deletedAt: null },
    select: { id: true, name: true, isActive: true, supplierAvailable: true, costPrice: true, price: true, oldPrice: true, approvalStatus: true },
  });
  if (!product) return NextResponse.json({ error: "المنتج مش موجود" }, { status: 404 });

  const data: Record<string, unknown> = {};
  if (typeof body.available === "boolean" && body.available !== product.supplierAvailable) {
    data.supplierAvailable = body.available;
    if (product.approvalStatus === "approved") {
      // Out of stock at the shop hides it from the store; back in stock shows it again only
      // when it was the shop that hid it.
      if (!body.available) data.isActive = false;
      else if (!product.isActive && !product.supplierAvailable) data.isActive = true;
    }
  }

  if (body.supplyPrice !== undefined) {
    const canEdit = supplier.portalCanEditPrices && supplier.settlementMode === "cost_price";
    if (!canEdit) return NextResponse.json({ error: "تعديل سعر التوريد مقفول لحسابك" }, { status: 403 });
    const next = round2(Number(body.supplyPrice));
    if (!Number.isFinite(next) || next < 0 || next > 1_000_000) return NextResponse.json({ error: "سعر غير صالح" }, { status: 400 });
    if (next !== round2(Number(product.costPrice ?? -1))) {
      data.costPrice = next;
      await db.supplierPriceChange.create({
        data: { supplierId: supplier.id, productId: product.id, oldCost: product.costPrice ?? null, newCost: next, changedByUserId: userId, source: "portal" },
      });
    }
  }

  if (body.sellingPrice !== undefined) {
    if (!(await canEditSellingPrice(supplier.id))) return NextResponse.json({ error: "تعديل سعر البيع مقفول لحسابك. كلّم إدارة FitZone." }, { status: 403 });
    const next = round2(Number(body.sellingPrice));
    if (!Number.isFinite(next) || next <= 0 || next > 1_000_000) return NextResponse.json({ error: "سعر البيع غير صالح" }, { status: 400 });
    const supply = data.costPrice !== undefined ? Number(data.costPrice) : product.costPrice;
    if (supplier.settlementMode === "cost_price" && supply != null && next < Number(supply)) {
      return NextResponse.json({ error: `سعر البيع لازم يكون أكبر من أو يساوي سعر التوريد (${supply} ج.م)` }, { status: 400 });
    }
    if (supplier.settlementMode === "commission" && supplier.commissionType === "fixed" && supplier.commissionRate != null && next <= supplier.commissionRate) {
      return NextResponse.json({ error: `سعر البيع لازم يكون أكبر من العمولة (${supplier.commissionRate} ج.م للقطعة)` }, { status: 400 });
    }
    if (next !== round2(product.price)) {
      data.price = next;
      // A "was" price lower than or equal to the new price would show a fake discount.
      if (product.oldPrice != null && product.oldPrice <= next) data.oldPrice = null;
      void logAudit({
        action: "supplier_portal_selling_price",
        targetType: "Product",
        targetId: product.id,
        details: { supplierId: supplier.id, product: product.name, oldPrice: product.price, newPrice: next, byUserId: userId },
      });
    }
  }

  if (Object.keys(data).length > 0) await db.product.update({ where: { id: product.id }, data });

  // Quantity available for sale: stock = reserved (orders not yet delivered) + what the shop says
  // is available. Recorded as an inventory adjustment by the shop.
  if (body.availableQty !== undefined) {
    if (!(await canEditStock(supplier.id))) {
      return NextResponse.json({ error: "تعديل الكمية مقفول لحسابك. كلّم إدارة FitZone." }, { status: 403 });
    }
    const qty = Number(body.availableQty);
    if (!Number.isInteger(qty) || qty < 0 || qty > 100_000) {
      return NextResponse.json({ error: "الكمية لازم تكون رقم صحيح من 0 لحد 100000" }, { status: 400 });
    }
    const result = await db.$transaction(async (tx) => {
      const current = await tx.product.findUnique({
        where: { id: product.id },
        select: {
          stock: true,
          reservedStock: true,
          averageCost: true,
          costPrice: true,
          trackInventory: true,
          _count: { select: { variants: true, consignmentLots: { where: { status: "open", quantityAvailable: { gt: 0 } } } } },
        },
      });
      if (!current) return { error: "المنتج مش موجود", status: 404 } as const;
      if (current._count.consignmentLots > 0) {
        return { error: "الكمية دي في مخزن النادي، وبتتعدل من إدارة FitZone بس.", status: 409 } as const;
      }
      if (current._count.variants > 0) {
        return { error: "المنتج ده ليه مقاسات أو ألوان، وكمية كل واحد بتتعدل من إدارة FitZone.", status: 409 } as const;
      }
      const reserved = Math.max(0, current.reservedStock);
      const nextStock = reserved + qty;
      if (current.trackInventory && nextStock === current.stock) return { ok: true } as const;
      const change = nextStock - current.stock;
      const unitCost = change > 0 ? Number(current.costPrice ?? current.averageCost ?? 0) : Number(current.averageCost ?? 0);
      const averageAfter =
        change > 0 && nextStock > 0
          ? (Math.max(0, current.stock) * Number(current.averageCost ?? 0) + change * unitCost) / nextStock
          : Number(current.averageCost ?? 0);
      const updated = await tx.product.updateMany({
        where: { id: product.id, stock: current.stock, reservedStock: current.reservedStock },
        data: { stock: nextStock, trackInventory: true, averageCost: averageAfter },
      });
      if (updated.count !== 1) return { error: "الكمية اتغيرت دلوقتي بطلب جديد، جرّب تاني.", status: 409 } as const;
      await tx.inventoryMovement.create({
        data: {
          productId: product.id,
          type: "adjustment",
          quantityChange: change,
          quantityBefore: current.stock,
          quantityAfter: nextStock,
          unitCost,
          averageCostBefore: current.averageCost,
          averageCostAfter: averageAfter,
          referenceType: "supplier_portal",
          referenceId: supplier.id,
          reason: `تعديل الكمية المتاحة من بوابة المحل: ${qty}`,
          performedByUserId: userId,
        },
      });
      return { ok: true } as const;
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    void logAudit({
      action: "supplier_portal_stock",
      targetType: "Product",
      targetId: product.id,
      details: { supplierId: supplier.id, product: product.name, availableQty: qty, byUserId: userId },
    });
  }

  return NextResponse.json({ ok: true });
}

/** A new product from the shop: saved hidden and pending until the admin approves it. */
export async function POST(req: Request) {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const { supplier, userId } = guard.ctx;
  if (!supplier.portalCanAddProducts) return NextResponse.json({ error: "إضافة المنتجات مقفولة لحسابك" }, { status: 403 });

  const body = (await req.json().catch(() => null)) as {
    name?: string;
    description?: string;
    category?: string;
    suggestedPrice?: number;
    supplyPrice?: number;
    sku?: string;
    images?: string[];
    sizes?: string[];
    colors?: string[];
    calories?: number | string | null;
    protein?: number | string | null;
    carbs?: number | string | null;
    fat?: number | string | null;
  } | null;
  const name = String(body?.name ?? "").trim().slice(0, 200);
  const suggested = round2(Number(body?.suggestedPrice ?? 0));
  const supply = round2(Number(body?.supplyPrice ?? 0));
  if (!name) return NextResponse.json({ error: "اكتب اسم المنتج" }, { status: 400 });
  if (!(suggested > 0)) return NextResponse.json({ error: "اكتب سعر البيع المقترح" }, { status: 400 });
  if (supplier.settlementMode === "cost_price" && !(supply > 0)) return NextResponse.json({ error: "اكتب سعر التوريد" }, { status: 400 });
  const categoryKey = await categoryFor(supplier.kind, body?.category);
  if (!categoryKey) return NextResponse.json({ error: "اختار التصنيف" }, { status: 400 });
  const nutrition = supplier.kind === "restaurant" ? nutritionOf(body as Record<string, unknown>) : {};

  const images = cleanList(body?.images, 8).filter((url) => /^https:\/\//.test(url) || url.startsWith("/"));
  const sizes = cleanList(body?.sizes, 20);
  const colors = cleanList(body?.colors, 20);

  const product = await db.product.create({
    data: {
      name,
      description: String(body?.description ?? "").trim().slice(0, 5000) || null,
      category: categoryKey,
      ...nutrition,
      price: suggested,
      costPrice: supplier.settlementMode === "cost_price" ? supply : null,
      supplierId: supplier.id,
      supplierSku: String(body?.sku ?? "").trim().slice(0, 80) || null,
      images: images.length ? JSON.stringify(images) : null,
      sizes: sizes.length ? JSON.stringify(sizes) : null,
      colors: colors.length ? JSON.stringify(colors) : null,
      isActive: false,
      approvalStatus: "pending",
      submittedAt: new Date(),
      trackInventory: false,
    },
    select: { id: true },
  });
  if (supplier.settlementMode === "cost_price") {
    await db.supplierPriceChange.create({
      data: { supplierId: supplier.id, productId: product.id, oldCost: null, newCost: supply, changedByUserId: userId, source: "portal" },
    });
  }
  return NextResponse.json({ ok: true, id: product.id });
}

/**
 * The shop changes its product's details (name, description, category, photos, sizes, colours, code).
 * - Waiting for approval: saved on the product, still waiting.
 * - Turned down: saved and sent back for review.
 * - On sale: kept aside as a change request; customers keep seeing the current product until the admin approves it.
 */
export async function PUT(req: Request) {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const { supplier, userId } = guard.ctx;
  if (!supplier.portalCanAddProducts) return NextResponse.json({ error: "تعديل المنتجات مقفول لحسابك" }, { status: 403 });

  const body = (await req.json().catch(() => null)) as {
    productId?: string;
    name?: string;
    description?: string;
    category?: string;
    sku?: string;
    images?: string[];
    sizes?: string[];
    colors?: string[];
    suggestedPrice?: number;
    supplyPrice?: number;
    calories?: number | string | null;
    protein?: number | string | null;
    carbs?: number | string | null;
    fat?: number | string | null;
  } | null;
  if (!body?.productId) return NextResponse.json({ error: "productId مطلوب" }, { status: 400 });
  const product = await db.product.findFirst({
    where: { id: body.productId, supplierId: supplier.id, deletedAt: null },
    select: { id: true, name: true, approvalStatus: true, costPrice: true },
  });
  if (!product) return NextResponse.json({ error: "المنتج مش موجود" }, { status: 404 });

  const name = String(body.name ?? "").trim().slice(0, 200);
  if (!name) return NextResponse.json({ error: "اكتب اسم المنتج" }, { status: 400 });
  const categoryKey = await categoryFor(supplier.kind, body.category);
  if (!categoryKey) return NextResponse.json({ error: "اختار التصنيف" }, { status: 400 });
  const nutrition = supplier.kind === "restaurant" ? nutritionOf(body as Record<string, unknown>) : {};
  const details: EditableDetails = {
    name,
    description: String(body.description ?? "").trim().slice(0, 5000),
    category: categoryKey,
    ...nutrition,
    sku: String(body.sku ?? "").trim().slice(0, 80),
    images: cleanList(body.images, 8).filter((url) => /^https:\/\//.test(url) || url.startsWith("/")),
    sizes: cleanList(body.sizes, 20),
    colors: cleanList(body.colors, 20),
  };
  const asColumns = {
    name: details.name,
    description: details.description || null,
    category: details.category,
    supplierSku: details.sku || null,
    images: details.images.length ? JSON.stringify(details.images) : null,
    sizes: details.sizes.length ? JSON.stringify(details.sizes) : null,
    colors: details.colors.length ? JSON.stringify(details.colors) : null,
    ...nutrition,
  };

  if (product.approvalStatus === "approved") {
    await db.product.update({
      where: { id: product.id },
      data: { pendingEdit: JSON.stringify(details), pendingEditAt: new Date(), pendingEditNote: null },
    });
    void logAudit({ action: "supplier_portal_edit_request", targetType: "Product", targetId: product.id, details: { supplierId: supplier.id, product: product.name, byUserId: userId } });
    return NextResponse.json({ ok: true, waiting: "edit" });
  }

  // Not on sale yet (waiting or turned down): the shop may also correct its prices here.
  const data: Record<string, unknown> = { ...asColumns };
  if (body.suggestedPrice !== undefined) {
    const suggested = round2(Number(body.suggestedPrice));
    if (!(suggested > 0)) return NextResponse.json({ error: "اكتب سعر البيع المقترح" }, { status: 400 });
    data.price = suggested;
  }
  if (supplier.settlementMode === "cost_price" && body.supplyPrice !== undefined) {
    const supply = round2(Number(body.supplyPrice));
    if (!(supply > 0)) return NextResponse.json({ error: "اكتب سعر التوريد" }, { status: 400 });
    if (supply !== round2(Number(product.costPrice ?? -1))) {
      data.costPrice = supply;
      await db.supplierPriceChange.create({
        data: { supplierId: supplier.id, productId: product.id, oldCost: product.costPrice ?? null, newCost: supply, changedByUserId: userId, source: "portal" },
      });
    }
  }
  if (product.approvalStatus === "rejected") {
    // Back to the review list; the admin's earlier note stays so the reviewer sees why it came back.
    data.approvalStatus = "pending";
    data.submittedAt = new Date();
  }
  await db.product.update({ where: { id: product.id }, data });
  return NextResponse.json({ ok: true, waiting: "approval" });
}
