import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { round2 } from "@/lib/store-cycle/money";

export const dynamic = "force-dynamic";

/** Products shops submitted from their portal, waiting for review. */
export async function GET() {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const rows = await db.product.findMany({
    where: { approvalStatus: "pending", deletedAt: null },
    orderBy: { submittedAt: "asc" },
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
      supplier: { select: { id: true, name: true, settlementMode: true, commissionRate: true, commissionType: true } },
    },
  });
  const parse = (raw: string | null) => {
    try {
      const v = JSON.parse(raw || "[]");
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  return NextResponse.json({
    products: rows.map((p: (typeof rows)[number]) => ({ ...p, images: parse(p.images), sizes: parse(p.sizes), colors: parse(p.colors) })),
  });
}

/** Approve (optionally with the final selling price) or reject with a note the shop sees. */
export async function PATCH(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { id?: string; decision?: "approve" | "reject"; note?: string; price?: number; trackInventory?: boolean } | null;
  if (!body?.id || (body.decision !== "approve" && body.decision !== "reject")) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  const product = await db.product.findFirst({ where: { id: body.id, approvalStatus: "pending" }, select: { id: true, supplierAvailable: true } });
  if (!product) return NextResponse.json({ error: "المنتج اتراجع قبل كده" }, { status: 409 });
  const note = String(body.note ?? "").trim().slice(0, 1000) || null;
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
  return NextResponse.json({ ok: true });
}
