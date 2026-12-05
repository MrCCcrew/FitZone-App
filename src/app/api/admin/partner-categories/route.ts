import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { db } from "@/lib/db";
import { cleanName, makeCategoryKey } from "@/lib/partner-categories";

async function guard() {
  const g = await requireAdminFeature("partners");
  if ("error" in g) return g.error;
  if (g.role !== "admin" && g.role !== "staff") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return null;
}

async function list() {
  const [rows, used] = await Promise.all([
    db.partnerCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    db.partner.groupBy({ by: ["category"], _count: { _all: true } }),
  ]);
  const count = new Map(used.map((u) => [u.category, u._count._all]));
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    nameAr: r.nameAr,
    nameEn: r.nameEn,
    isActive: r.isActive,
    sortOrder: r.sortOrder,
    partnerCount: count.get(r.key) ?? 0,
  }));
}

export async function GET() {
  const err = await guard();
  if (err) return err;
  return NextResponse.json(await list());
}

/** Add a category. */
export async function POST(req: Request) {
  const err = await guard();
  if (err) return err;
  const body = (await req.json().catch(() => ({}))) as { nameAr?: string; nameEn?: string };
  const nameAr = cleanName(body.nameAr);
  const nameEn = cleanName(body.nameEn) || null;
  if (!nameAr) return NextResponse.json({ error: "اكتب اسم الفئة بالعربي." }, { status: 400 });

  const existing = await db.partnerCategory.findMany({ select: { key: true, nameAr: true, sortOrder: true } });
  if (existing.some((c) => c.nameAr === nameAr)) {
    return NextResponse.json({ error: "الفئة دي موجودة بالفعل." }, { status: 409 });
  }
  const key = makeCategoryKey(nameEn, new Set(existing.map((c) => c.key)));
  const sortOrder = existing.reduce((m, c) => Math.max(m, c.sortOrder), 0) + 1;
  await db.partnerCategory.create({ data: { key, nameAr, nameEn, sortOrder } });
  return NextResponse.json(await list(), { status: 201 });
}

/** Rename, hide/show, or move a category. The key never changes, so partners keep their category. */
export async function PATCH(req: Request) {
  const err = await guard();
  if (err) return err;
  const body = (await req.json().catch(() => ({}))) as {
    id?: string;
    nameAr?: string;
    nameEn?: string | null;
    isActive?: boolean;
    move?: "up" | "down";
  };
  if (!body.id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });
  const current = await db.partnerCategory.findUnique({ where: { id: body.id } });
  if (!current) return NextResponse.json({ error: "الفئة مش موجودة." }, { status: 404 });

  if (body.move === "up" || body.move === "down") {
    const all = await db.partnerCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } });
    const i = all.findIndex((c) => c.id === current.id);
    const j = body.move === "up" ? i - 1 : i + 1;
    if (i >= 0 && j >= 0 && j < all.length) {
      [all[i], all[j]] = [all[j], all[i]];
      await db.$transaction(all.map((c, n) => db.partnerCategory.update({ where: { id: c.id }, data: { sortOrder: n + 1 } })));
    }
    return NextResponse.json(await list());
  }

  const data: { nameAr?: string; nameEn?: string | null; isActive?: boolean } = {};
  if (body.nameAr !== undefined) {
    const nameAr = cleanName(body.nameAr);
    if (!nameAr) return NextResponse.json({ error: "اكتب اسم الفئة بالعربي." }, { status: 400 });
    const clash = await db.partnerCategory.findFirst({ where: { nameAr, NOT: { id: current.id } }, select: { id: true } });
    if (clash) return NextResponse.json({ error: "في فئة تانية بنفس الاسم." }, { status: 409 });
    data.nameAr = nameAr;
  }
  if (body.nameEn !== undefined) data.nameEn = cleanName(body.nameEn) || null;
  if (typeof body.isActive === "boolean") data.isActive = body.isActive;
  await db.partnerCategory.update({ where: { id: current.id }, data });
  return NextResponse.json(await list());
}
