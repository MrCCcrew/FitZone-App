import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { round2 } from "@/lib/store-cycle/money";
import { clearPublicApiCache } from "@/lib/public-cache";
import { logAudit } from "@/lib/audit-context";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

type Details = {
  name: string; description: string; category: string; sku: string; images: string[]; sizes: string[]; colors: string[];
  // Restaurant meals only.
  calories?: number | null; protein?: number | null; carbs?: number | null; fat?: number | null;
};
const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

const parse = (raw: string | null): string[] => {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

function parseEdit(raw: string | null): Details | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Details>;
    if (!v || typeof v !== "object" || typeof v.name !== "string") return null;
    return {
      name: v.name,
      description: String(v.description ?? ""),
      category: String(v.category ?? ""),
      sku: String(v.sku ?? ""),
      images: Array.isArray(v.images) ? v.images.filter((x): x is string => typeof x === "string") : [],
      sizes: Array.isArray(v.sizes) ? v.sizes.filter((x): x is string => typeof x === "string") : [],
      colors: Array.isArray(v.colors) ? v.colors.filter((x): x is string => typeof x === "string") : [],
      calories: numOrNull(v.calories),
      protein: numOrNull(v.protein),
      carbs: numOrNull(v.carbs),
      fat: numOrNull(v.fat),
    };
  } catch {
    return null;
  }
}

/** What a reviewer should complete before publishing. */
function missingOf(d: { images: string[]; description: string }) {
  const out: string[] = [];
  if (!d.images.length) out.push("صورة");
  if (d.description.trim().length < 30) out.push("وصف كافي");
  return out;
}

/**
 * Products shops sent for review — new products and changes to products already on sale —
 * with counts, filters (search, shop, kind, missing info) and pages of 20.
 */
export async function GET(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const shop = url.searchParams.get("shop") ?? "";
  const kind = url.searchParams.get("kind") ?? "all";
  const missingOnly = url.searchParams.get("missing") === "1";
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);

  const [rows, categories] = await Promise.all([
    db.product.findMany({
      where: { deletedAt: null, OR: [{ approvalStatus: "pending" }, { approvalStatus: "approved", pendingEditAt: { not: null } }] },
      select: {
        id: true,
        name: true,
        description: true,
        images: true,
        price: true,
        costPrice: true,
        category: true,
        sizes: true,
        colors: true,
        supplierSku: true,
        submittedAt: true,
        approvalStatus: true,
        approvalNote: true,
        pendingEdit: true,
        pendingEditAt: true,
        calories: true,
        protein: true,
        carbs: true,
        fat: true,
        supplier: { select: { id: true, name: true, settlementMode: true, kind: true, publicName: true } },
      },
    }),
    db.productCategory.findMany({ select: { key: true, label: true } }),
  ]);
  const label = new Map(categories.map((c: { key: string; label: string }) => [c.key, c.label]));

  const all = rows
    .map((p: (typeof rows)[number]) => {
      const current: Details = {
        name: p.name,
        description: p.description ?? "",
        category: p.category,
        sku: p.supplierSku ?? "",
        images: parse(p.images),
        sizes: parse(p.sizes),
        colors: parse(p.colors),
        calories: p.calories,
        protein: p.protein,
        carbs: p.carbs,
        fat: p.fat,
      };
      const isEdit = p.approvalStatus === "approved";
      const proposed = isEdit ? parseEdit(p.pendingEdit) : null;
      const shown = proposed ?? current;
      return {
        id: p.id,
        kind: isEdit ? ("edit" as const) : ("new" as const),
        // A product that was turned down earlier and the shop sent it back.
        resubmitted: !isEdit && !!p.approvalNote,
        previousNote: !isEdit ? p.approvalNote : null,
        ...shown,
        categoryLabel: label.get(shown.category) ?? shown.category,
        current: isEdit ? { ...current, categoryLabel: label.get(current.category) ?? current.category } : null,
        price: p.price,
        costPrice: p.costPrice,
        sentAt: (isEdit ? p.pendingEditAt : p.submittedAt)?.toISOString() ?? null,
        supplier: p.supplier,
        missing: missingOf(shown),
      };
    })
    // Oldest first: whoever waited longest is reviewed first.
    .sort((a, b) => (a.sentAt ?? "").localeCompare(b.sentAt ?? ""));

  const counts = {
    total: all.length,
    new: all.filter((x) => x.kind === "new").length,
    edits: all.filter((x) => x.kind === "edit").length,
    missing: all.filter((x) => x.missing.length > 0).length,
  };
  const shopsMap = new Map<string, { id: string; name: string; count: number }>();
  for (const x of all) {
    if (!x.supplier) continue;
    const s = shopsMap.get(x.supplier.id) ?? { id: x.supplier.id, name: x.supplier.name, count: 0 };
    s.count += 1;
    shopsMap.set(x.supplier.id, s);
  }

  const filtered = all.filter(
    (x) =>
      (kind === "all" || x.kind === kind) &&
      (!shop || x.supplier?.id === shop) &&
      (!missingOnly || x.missing.length > 0) &&
      (!q || `${x.name} ${x.supplier?.name ?? ""} ${x.sku}`.toLowerCase().includes(q)),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const at = Math.min(page, pages);
  return NextResponse.json({
    counts,
    shops: [...shopsMap.values()].sort((a, b) => b.count - a.count),
    filteredCount: filtered.length,
    page: at,
    pages,
    products: filtered.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE),
  });
}

/**
 * New product: approve (optionally with the final selling price) or reject with a note the shop sees.
 * Change to a product on sale: approve_edit applies it to the store; reject_edit drops it with a note.
 */
export async function PATCH(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as {
    id?: string;
    decision?: "approve" | "reject" | "approve_edit" | "reject_edit";
    note?: string;
    price?: number;
    trackInventory?: boolean;
  } | null;
  if (!body?.id || !["approve", "reject", "approve_edit", "reject_edit"].includes(String(body.decision))) {
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  }
  const note = String(body.note ?? "").trim().slice(0, 1000) || null;

  if (body.decision === "approve_edit" || body.decision === "reject_edit") {
    const product = await db.product.findFirst({
      where: { id: body.id, approvalStatus: "approved", pendingEditAt: { not: null }, deletedAt: null },
      select: { id: true, name: true, pendingEdit: true, pendingEditAt: true, supplier: { select: { kind: true } } },
    });
    if (!product) return NextResponse.json({ error: "التعديل ده اتراجع قبل كده" }, { status: 409 });
    if (body.decision === "reject_edit") {
      if (!note) return NextResponse.json({ error: "اكتب سبب الرفض عشان المحل يعرف يعدّل" }, { status: 400 });
      await db.product.updateMany({
        where: { id: product.id, pendingEditAt: product.pendingEditAt },
        data: { pendingEdit: null, pendingEditAt: null, pendingEditNote: note },
      });
      return NextResponse.json({ ok: true });
    }
    const d = parseEdit(product.pendingEdit);
    if (!d) return NextResponse.json({ error: "بيانات التعديل مش سليمة" }, { status: 400 });
    const isMeal = product.supplier?.kind === "restaurant";
    // A restaurant names its own menu sections; a shop's category must be a store category.
    const category = isMeal
      ? (d.category.trim() ? { key: d.category.trim().slice(0, 60) } : null)
      : await db.productCategory.findUnique({ where: { key: d.category }, select: { key: true } });
    // Only if the shop didn't send a newer change meanwhile.
    const updated = await db.product.updateMany({
      where: { id: product.id, pendingEditAt: product.pendingEditAt },
      data: {
        name: d.name,
        description: d.description || null,
        ...(category ? { category: category.key } : {}),
        supplierSku: d.sku || null,
        images: d.images.length ? JSON.stringify(d.images) : null,
        sizes: d.sizes.length ? JSON.stringify(d.sizes) : null,
        colors: d.colors.length ? JSON.stringify(d.colors) : null,
        ...(isMeal ? { calories: d.calories ?? null, protein: d.protein ?? null, carbs: d.carbs ?? null, fat: d.fat ?? null } : {}),
        pendingEdit: null,
        pendingEditAt: null,
        pendingEditNote: null,
      },
    });
    if (updated.count !== 1) return NextResponse.json({ error: "المحل بعت تعديل أحدث دلوقتي — حدّث الصفحة" }, { status: 409 });
    void logAudit({ action: "approve_shop_product_edit", targetType: "Product", targetId: product.id, details: { name: d.name } });
    clearPublicApiCache();
    return NextResponse.json({ ok: true });
  }

  const product = await db.product.findFirst({ where: { id: body.id, approvalStatus: "pending" }, select: { id: true, supplierAvailable: true } });
  if (!product) return NextResponse.json({ error: "المنتج اتراجع قبل كده" }, { status: 409 });
  if (body.decision === "reject") {
    if (!note) return NextResponse.json({ error: "اكتب سبب الرفض عشان المحل يعرف يعدّل" }, { status: 400 });
    await db.product.update({ where: { id: product.id }, data: { approvalStatus: "rejected", approvalNote: note, isActive: false } });
    return NextResponse.json({ ok: true });
  }
  const data: Record<string, unknown> = { approvalStatus: "approved", approvalNote: note, isActive: product.supplierAvailable };
  if (body.price !== undefined) {
    const price = round2(Number(body.price));
    if (!(price > 0)) return NextResponse.json({ error: "سعر البيع غير صالح" }, { status: 400 });
    data.price = price;
  }
  if (typeof body.trackInventory === "boolean") data.trackInventory = body.trackInventory;
  await db.product.update({ where: { id: product.id }, data });
  clearPublicApiCache();
  return NextResponse.json({ ok: true });
}
