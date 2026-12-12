import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { logAudit } from "@/lib/audit-context";
import { makeSlug, parseProfileChange, RESTAURANT_KIND, restaurantState } from "@/lib/restaurants/catalog";
import { normalizeHoursInput, parseHours } from "@/lib/restaurants/hours";
import { resolveMapSpot } from "@/lib/store-cycle/couriers";
import { previewKey, restaurantsEnabled, setRestaurantsEnabled } from "@/lib/restaurants/settings";

export const dynamic = "force-dynamic";

const SELECT = {
  id: true, name: true, phone: true, email: true, isActive: true, deletedAt: true, slug: true,
  publicName: true, publicNameEn: true, logo: true, cover: true, publicDescription: true, openHours: true,
  instantMinutes: true, acceptsInstant: true, acceptsScheduled: true, scheduleDaysAhead: true, isPaused: true, publishedAt: true,
  pendingProfile: true, pendingProfileAt: true, pendingProfileNote: true,
  fulfillmentMode: true, settlementMode: true, commissionRate: true, commissionType: true, portalEnabled: true,
  pickupAddress: true, pickupLat: true, pickupLng: true,
  portalUsers: { where: { role: "supplier" }, select: { id: true, name: true, email: true, isActive: true } },
  _count: { select: { products: true } },
} as const;

/** Healthy restaurants with their page, hours, commission, delivery and the changes waiting for approval. */
export async function GET() {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const rows = await db.supplier.findMany({ where: { kind: RESTAURANT_KIND, deletedAt: null }, orderBy: { createdAt: "asc" }, select: SELECT });
  const [pendingMeals, liveMeals, openOrders] = await Promise.all([
    db.product.groupBy({ by: ["supplierId"], where: { supplierId: { in: rows.map((r) => r.id) }, deletedAt: null, OR: [{ approvalStatus: "pending" }, { pendingEditAt: { not: null } }] }, _count: { _all: true } }),
    db.product.groupBy({ by: ["supplierId"], where: { supplierId: { in: rows.map((r) => r.id) }, deletedAt: null, approvalStatus: "approved", isActive: true }, _count: { _all: true } }),
    db.supplierFulfillment.groupBy({ by: ["supplierId"], where: { supplierId: { in: rows.map((r) => r.id) }, status: { in: ["new", "accepted", "ready"] } }, _count: { _all: true } }),
  ]);
  const count = (list: Array<{ supplierId: string | null; _count: { _all: number } }>, id: string) => list.find((x) => x.supplierId === id)?._count._all ?? 0;
  const now = new Date();
  return NextResponse.json({
    // The one switch for the whole healthy-restaurants section on the site.
    featureEnabled: await restaurantsEnabled(),
    // Private link for trying the section (and unpublished restaurants) without showing it to customers.
    previewPath: `/api/restaurants/preview?key=${await previewKey()}`,
    restaurants: rows.map((r) => ({
      ...r,
      hours: parseHours(r.openHours),
      pendingProfile: parseProfileChange(r.pendingProfile),
      state: restaurantState(r, now),
      pendingMeals: count(pendingMeals, r.id),
      liveMeals: count(liveMeals, r.id),
      openOrders: count(openOrders, r.id),
    })),
  });
}

/** A new restaurant (hidden until published). Commission is required: restaurants are paid the price minus it. */
export async function POST(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const name = String(body?.name ?? "").trim().slice(0, 190);
  if (!name) return NextResponse.json({ error: "اكتب اسم المطعم" }, { status: 400 });
  const rate = Number(body?.commissionRate);
  if (!Number.isFinite(rate) || rate <= 0 || rate >= 100) return NextResponse.json({ error: "اكتب نسبة عمولة FitZone (من 1 لـ 99%)" }, { status: 400 });
  const delivery = body?.fulfillmentMode === "ship_direct" ? "ship_direct" : "courier_pickup";
  const created = await db.supplier.create({
    data: {
      name,
      kind: RESTAURANT_KIND,
      publicName: name,
      phone: String(body?.phone ?? "").trim().slice(0, 40) || null,
      settlementMode: "commission",
      commissionType: "percentage",
      commissionRate: rate,
      fulfillmentMode: delivery,
      portalEnabled: true,
      portalCanAddProducts: true,
      portalCanEditPrices: false,
      openHours: JSON.stringify({ 0: [["10:00", "21:00"]], 1: [["10:00", "21:00"]], 2: [["10:00", "21:00"]], 3: [["10:00", "21:00"]], 4: [["10:00", "21:00"]], 5: [["10:00", "21:00"]], 6: [["10:00", "21:00"]] }),
    },
    select: { id: true },
  });
  await db.supplier.update({ where: { id: created.id }, data: { slug: makeSlug(name, created.id) } });
  void logAudit({ action: "create_restaurant", targetType: "Supplier", targetId: created.id, details: { name, commissionRate: rate, delivery } });
  return NextResponse.json({ ok: true, id: created.id });
}

/**
 * Change a restaurant:
 *  - action "save": page, hours, commission, delivery (applied at once — the admin is the approver)
 *  - action "publish" / "unpublish": show / hide the restaurant to customers
 *  - action "approve_profile" / "reject_profile": the restaurant's own change request
 */
export async function PATCH(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" ? body.id : "";
  const action = String(body?.action ?? "");
  if (action === "renew_preview") {
    await previewKey(true);
    void logAudit({ action: "renew_restaurants_preview", targetType: "SiteContent", targetId: "healthy_restaurants_settings" });
    return NextResponse.json({ ok: true });
  }
  if (action === "feature") {
    if (typeof body?.enabled !== "boolean") return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
    await setRestaurantsEnabled(body.enabled);
    void logAudit({ action: body.enabled ? "show_healthy_restaurants" : "hide_healthy_restaurants", targetType: "SiteContent", targetId: "healthy_restaurants_settings" });
    return NextResponse.json({ ok: true, featureEnabled: body.enabled });
  }
  const r = id ? await db.supplier.findFirst({ where: { id, kind: RESTAURANT_KIND, deletedAt: null }, select: SELECT }) : null;
  if (!r) return NextResponse.json({ error: "المطعم مش موجود" }, { status: 404 });

  if (action === "publish" || action === "unpublish") {
    if (action === "publish") {
      if (!r.publicName?.trim()) return NextResponse.json({ error: "اكتب اسم المطعم اللي هيظهر للعميلات" }, { status: 400 });
      if (!r.logo && !r.cover) return NextResponse.json({ error: "ضيف لوجو أو صورة غلاف للمطعم قبل النشر" }, { status: 400 });
      if (r.portalUsers.length === 0) return NextResponse.json({ error: "اعمل حساب دخول للمطعم الأول (من «المحلات والبوابة») علشان يستقبل الطلبات" }, { status: 400 });
      if (r.fulfillmentMode === "courier_pickup" && (r.pickupLat == null || r.pickupLng == null)) {
        return NextResponse.json({ error: "حدّد مكان المطعم على الخريطة علشان مندوب FitZone يوصله" }, { status: 400 });
      }
    }
    await db.supplier.update({ where: { id }, data: { publishedAt: action === "publish" ? r.publishedAt ?? new Date() : null } });
    void logAudit({ action: `${action}_restaurant`, targetType: "Supplier", targetId: id });
    return NextResponse.json({ ok: true });
  }

  if (action === "approve_profile" || action === "reject_profile") {
    if (!r.pendingProfileAt) return NextResponse.json({ error: "مفيش تعديل مستني" }, { status: 409 });
    if (action === "reject_profile") {
      const note = String(body?.note ?? "").trim().slice(0, 1000);
      if (!note) return NextResponse.json({ error: "اكتب سبب الرفض علشان المطعم يعرف يعدّل" }, { status: 400 });
      await db.supplier.updateMany({ where: { id, pendingProfileAt: r.pendingProfileAt }, data: { pendingProfile: null, pendingProfileAt: null, pendingProfileNote: note } });
      return NextResponse.json({ ok: true });
    }
    const change = parseProfileChange(r.pendingProfile) ?? {};
    const updated = await db.supplier.updateMany({
      where: { id, pendingProfileAt: r.pendingProfileAt },
      data: { ...change, pendingProfile: null, pendingProfileAt: null, pendingProfileNote: null } as Record<string, unknown>,
    });
    if (updated.count !== 1) return NextResponse.json({ error: "المطعم بعت تعديل أحدث — حدّث الصفحة" }, { status: 409 });
    void logAudit({ action: "approve_restaurant_profile", targetType: "Supplier", targetId: id, details: change });
    return NextResponse.json({ ok: true });
  }

  if (action !== "save") return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  const data: Record<string, unknown> = {};
  const text = (key: string, max: number) => {
    if (typeof body?.[key] === "string") data[key] = (body[key] as string).trim().slice(0, max) || null;
  };
  text("publicName", 190);
  text("publicNameEn", 190);
  text("publicDescription", 3000);
  text("phone", 40);
  text("email", 190);
  text("pickupAddress", 1000);
  for (const key of ["logo", "cover"] as const) {
    if (typeof body?.[key] === "string") {
      const url = (body[key] as string).trim();
      if (url && !/^https:\/\//.test(url) && !url.startsWith("/")) return NextResponse.json({ error: "رابط الصورة غير صالح" }, { status: 400 });
      data[key] = url || null;
    }
  }
  if (body?.hours !== undefined) {
    const h = normalizeHoursInput(body.hours);
    if (!h.ok) return NextResponse.json({ error: h.error }, { status: 400 });
    data.openHours = h.value;
  }
  const int = (key: string, min: number, max: number, label: string) => {
    if (body?.[key] === undefined) return null;
    const n = Number(body[key]);
    if (!Number.isInteger(n) || n < min || n > max) return `${label} لازم يكون من ${min} لـ ${max}`;
    data[key] = n;
    return null;
  };
  const problem = int("instantMinutes", 15, 180, "وقت التوصيل الفوري") ?? int("scheduleDaysAhead", 0, 30, "أيام الطلب المسبق");
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  for (const key of ["acceptsInstant", "acceptsScheduled", "isPaused", "isActive", "portalEnabled"] as const) {
    if (typeof body?.[key] === "boolean") data[key] = body[key];
  }
  if (body?.commissionRate !== undefined) {
    const rate = Number(body.commissionRate);
    if (!Number.isFinite(rate) || rate <= 0 || rate >= 100) return NextResponse.json({ error: "نسبة العمولة من 1 لـ 99%" }, { status: 400 });
    data.commissionRate = rate;
    data.commissionType = "percentage";
    data.settlementMode = "commission";
  }
  if (body?.fulfillmentMode === "ship_direct" || body?.fulfillmentMode === "courier_pickup") data.fulfillmentMode = body.fulfillmentMode;
  if (typeof body?.pickupLocation === "string") {
    if (!body.pickupLocation.trim()) {
      data.pickupLat = null;
      data.pickupLng = null;
    } else {
      const spot = await resolveMapSpot(body.pickupLocation);
      if (!spot) return NextResponse.json({ error: "مش قادر أقرا المكان. الصق لينك Google Maps للمطعم أو اكتب lat,lng." }, { status: 400 });
      data.pickupLat = spot.lat;
      data.pickupLng = spot.lng;
    }
  }
  if (Object.keys(data).length > 0) await db.supplier.update({ where: { id }, data });
  void logAudit({ action: "update_restaurant", targetType: "Supplier", targetId: id, details: data });
  return NextResponse.json({ ok: true });
}
