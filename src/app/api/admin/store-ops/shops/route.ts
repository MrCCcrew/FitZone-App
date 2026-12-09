import { resolveMapSpot } from "@/lib/store-cycle/couriers";
import { NextResponse } from "next/server";
import bcryptjs from "bcryptjs";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { logAudit } from "@/lib/audit-context";
import { toNumber } from "@/lib/store-cycle/money";
import { sellingPriceEditors, setSellingPriceEditor } from "@/lib/store-cycle/supplier-selling-price";
import { setStockEditor, stockEditors } from "@/lib/store-cycle/supplier-stock-editors";
import { closeShopConsignment, shopConsignmentState } from "@/lib/store-cycle/shop-consignment";

export const dynamic = "force-dynamic";

/** Shops (suppliers) with their store-cycle settings and portal logins. */
export async function GET() {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const rows = await db.supplier.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      isActive: true,
      pickupAddress: true,
      pickupLat: true,
      pickupLng: true,
      fulfillmentMode: true,
      settlementMode: true,
      commissionRate: true,
      commissionType: true,
      portalEnabled: true,
      portalCanAddProducts: true,
      portalCanEditPrices: true,
      portalUsers: { where: { role: "supplier" }, select: { id: true, name: true, email: true, isActive: true, createdAt: true } },
      _count: { select: { products: true } },
    },
  });
  const due = await db.supplierFulfillment.groupBy({
    by: ["supplierId"],
    where: { status: "delivered", settlementId: null },
    _sum: { supplierTotal: true },
  });
  const editors = await sellingPriceEditors();
  const stockEditorIds = await stockEditors();
  const missingCost = await db.product.groupBy({
    by: ["supplierId"],
    where: { deletedAt: null, supplierId: { not: null }, costPrice: null },
    _count: { _all: true },
  });
  const open = await db.supplierFulfillment.groupBy({
    by: ["supplierId"],
    where: { status: { in: ["new", "accepted", "ready"] } },
    _count: { _all: true },
  });
  const consignment = await shopConsignmentState(rows.map((r) => r.id)).catch(() => new Map());
  return NextResponse.json({
    shops: rows.map((row: (typeof rows)[number]) => ({
      ...row,
      consignment: consignment.get(row.id) ?? null,
      portalCanEditSellingPrices: editors.has(row.id),
      portalCanEditStock: stockEditorIds.has(row.id),
      productsWithoutSupplyPrice: missingCost.find((m) => m.supplierId === row.id)?._count._all ?? 0,
      productCount: row._count.products,
      unsettledDue: toNumber(due.find((d: { supplierId: string }) => d.supplierId === row.id)?._sum.supplierTotal ?? 0),
      openOrders: open.find((o: { supplierId: string }) => o.supplierId === row.id)?._count._all ?? 0,
    })),
  });
}

/** Store-cycle settings of one shop. */
export async function PATCH(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });
  if (body?.closeConsignment === true) {
    try {
      const result = await closeShopConsignment(id, guard.session.user.id);
      void logAudit({ action: "close_shop_consignment", targetType: "Supplier", targetId: id, details: result });
      return NextResponse.json({ ok: true, ...result });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "تعذّر قفل الأمانات" }, { status: 409 });
    }
  }
  const data: Record<string, unknown> = {};
  if (body?.fulfillmentMode === "ship_direct" || body?.fulfillmentMode === "via_club" || body?.fulfillmentMode === "courier_pickup") data.fulfillmentMode = body.fulfillmentMode;
  if (body?.settlementMode === "cost_price" || body?.settlementMode === "commission") data.settlementMode = body.settlementMode;
  if (body?.commissionType === "percentage" || body?.commissionType === "fixed") data.commissionType = body.commissionType;
  if (body?.commissionRate !== undefined) {
    const rate = Number(body.commissionRate);
    if (!Number.isFinite(rate) || rate < 0) return NextResponse.json({ error: "العمولة غير صالحة" }, { status: 400 });
    data.commissionRate = rate;
  }
  for (const key of ["portalEnabled", "portalCanAddProducts", "portalCanEditPrices"] as const) {
    if (typeof body?.[key] === "boolean") data[key] = body[key];
  }
  if (typeof body?.email === "string") data.email = body.email.trim().slice(0, 190) || null;
  if (typeof body?.pickupAddress === "string") data.pickupAddress = body.pickupAddress.trim().slice(0, 1000) || null;
  // Shop location for our couriers: a Google Maps link or "lat,lng"; empty clears it.
  if (typeof body?.pickupLocation === "string") {
    if (!body.pickupLocation.trim()) {
      data.pickupLat = null;
      data.pickupLng = null;
    } else {
      const spot = await resolveMapSpot(body.pickupLocation);
      if (!spot) return NextResponse.json({ error: "مش قادر أقرا المكان. الصق لينك Google Maps للمحل (المختصر أو الكامل) أو اكتب lat,lng." }, { status: 400 });
      data.pickupLat = spot.lat;
      data.pickupLng = spot.lng;
    }
  }
  const current = await db.supplier.findFirst({ where: { id, deletedAt: null }, select: { id: true, settlementMode: true, commissionRate: true, commissionType: true } });
  if (!current) return NextResponse.json({ error: "المحل مش موجود" }, { status: 404 });
  if (data.settlementMode === "commission") {
    const rate = data.commissionRate !== undefined ? Number(data.commissionRate) : current.commissionRate;
    if (!rate || rate <= 0) return NextResponse.json({ error: "اكتب العمولة الأول وبعدين اختار «سعر البيع ناقص عمولة»" }, { status: 400 });
    if (!data.commissionType && !current.commissionType) data.commissionType = "percentage";
  }
  const modeAfter = (data.settlementMode as string | undefined) ?? current.settlementMode;
  if (modeAfter === "commission" && data.commissionRate !== undefined && !(Number(data.commissionRate) > 0)) {
    return NextResponse.json({ error: "المحل حسابه بالعمولة — العمولة لازم تكون أكبر من صفر" }, { status: 400 });
  }
  if (typeof body?.portalCanEditSellingPrices === "boolean") {
    await setSellingPriceEditor(id, body.portalCanEditSellingPrices);
  }
  if (typeof body?.portalCanEditStock === "boolean") {
    await setStockEditor(id, body.portalCanEditStock);
  }
  if (Object.keys(data).filter((k) => data[k] !== undefined).length > 0) {
    await db.supplier.update({ where: { id }, data });
  }
  void logAudit({ action: "update_supplier_store_cycle", targetType: "Supplier", targetId: id, details: { ...data, ...(typeof body?.portalCanEditSellingPrices === "boolean" ? { portalCanEditSellingPrices: body.portalCanEditSellingPrices } : {}), ...(typeof body?.portalCanEditStock === "boolean" ? { portalCanEditStock: body.portalCanEditStock } : {}) } });
  return NextResponse.json({ ok: true });
}

function normalizeLogin(raw: unknown) {
  return String(raw ?? "").trim().toLowerCase();
}

/** Creates a portal login (email or username + password) for a shop. */
export async function POST(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { supplierId?: string; login?: string; name?: string; password?: string } | null;
  const login = normalizeLogin(body?.login);
  const password = String(body?.password ?? "");
  if (!body?.supplierId) return NextResponse.json({ error: "اختار المحل" }, { status: 400 });
  if (!/^[a-z0-9._@+-]{3,120}$/.test(login)) {
    return NextResponse.json({ error: "اسم المستخدم أو الإيميل: حروف إنجليزي وأرقام و . _ - @ بس (3 حروف على الأقل)" }, { status: 400 });
  }
  if (password.length < 8) return NextResponse.json({ error: "كلمة المرور 8 حروف على الأقل" }, { status: 400 });
  const supplier = await db.supplier.findFirst({ where: { id: body.supplierId, deletedAt: null }, select: { id: true, name: true } });
  if (!supplier) return NextResponse.json({ error: "المحل مش موجود" }, { status: 404 });
  const taken = await db.user.findUnique({ where: { email: login }, select: { id: true } });
  if (taken) return NextResponse.json({ error: "الاسم ده مستخدم لحساب تاني" }, { status: 409 });

  const user = await db.user.create({
    data: {
      email: login,
      name: String(body.name ?? "").trim().slice(0, 120) || supplier.name,
      password: await bcryptjs.hash(password, 12),
      role: "supplier",
      adminAccess: true,
      adminPermissions: JSON.stringify(["supplier-portal"]),
      supplierId: supplier.id,
      isActive: true,
    },
    select: { id: true, email: true, name: true },
  });
  await db.supplier.update({ where: { id: supplier.id }, data: { portalEnabled: true } });
  void logAudit({ action: "create_supplier_login", targetType: "User", targetId: user.id, details: { supplierId: supplier.id, login } });
  return NextResponse.json({ ok: true, user });
}

/** Reset a portal login's password, or turn it off/on. */
export async function PUT(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { userId?: string; password?: string; isActive?: boolean } | null;
  if (!body?.userId) return NextResponse.json({ error: "userId مطلوب" }, { status: 400 });
  const user = await db.user.findFirst({ where: { id: body.userId, role: "supplier" }, select: { id: true } });
  if (!user) return NextResponse.json({ error: "الحساب مش موجود" }, { status: 404 });
  const data: Record<string, unknown> = {};
  if (typeof body.password === "string") {
    if (body.password.length < 8) return NextResponse.json({ error: "كلمة المرور 8 حروف على الأقل" }, { status: 400 });
    data.password = await bcryptjs.hash(body.password, 12);
  }
  if (typeof body.isActive === "boolean") data.isActive = body.isActive;
  await db.user.update({ where: { id: user.id }, data });
  void logAudit({ action: "update_supplier_login", targetType: "User", targetId: user.id, details: { passwordReset: Boolean(data.password), isActive: data.isActive } });
  return NextResponse.json({ ok: true });
}
