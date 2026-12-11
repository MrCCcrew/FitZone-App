import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSupplierPortal } from "@/lib/store-cycle/supplier-session";
import { parseProfileChange, PROFILE_FIELDS, RESTAURANT_KIND, restaurantState, type ProfileChange } from "@/lib/restaurants/catalog";
import { normalizeHoursInput, parseHours } from "@/lib/restaurants/hours";
import { logAudit } from "@/lib/audit-context";

export const dynamic = "force-dynamic";

async function guardRestaurant() {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard;
  if (guard.ctx.supplier.kind !== RESTAURANT_KIND) return { error: NextResponse.json({ error: "الصفحة دي للمطاعم بس" }, { status: 403 }) };
  return guard;
}

const SELECT = {
  id: true, publicName: true, publicNameEn: true, logo: true, cover: true, publicDescription: true, openHours: true,
  instantMinutes: true, acceptsInstant: true, acceptsScheduled: true, scheduleDaysAhead: true, isPaused: true, publishedAt: true,
  pendingProfile: true, pendingProfileAt: true, pendingProfileNote: true, fulfillmentMode: true, commissionRate: true, slug: true,
} as const;

/** The restaurant's own page as customers see it, plus its change waiting for the admin. */
export async function GET() {
  const guard = await guardRestaurant();
  if ("error" in guard) return guard.error;
  const r = await db.supplier.findUnique({ where: { id: guard.ctx.supplier.id }, select: SELECT });
  if (!r) return NextResponse.json({ error: "المطعم مش موجود" }, { status: 404 });
  return NextResponse.json({
    restaurant: { ...r, hours: parseHours(r.openHours), pendingProfile: parseProfileChange(r.pendingProfile), state: restaurantState(r) },
  });
}

/** The restaurant asks to change its page / hours / order options: kept aside until the admin approves. */
export async function PUT(req: Request) {
  const guard = await guardRestaurant();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  const change: ProfileChange = {};
  for (const key of ["publicName", "publicNameEn", "publicDescription"] as const) {
    if (typeof body[key] === "string") change[key] = (body[key] as string).trim().slice(0, key === "publicDescription" ? 3000 : 190) || null;
  }
  if (change.publicName === null) return NextResponse.json({ error: "اكتب اسم المطعم" }, { status: 400 });
  for (const key of ["logo", "cover"] as const) {
    if (typeof body[key] === "string") {
      const url = (body[key] as string).trim();
      if (url && !/^https:\/\//.test(url) && !url.startsWith("/")) return NextResponse.json({ error: "رابط الصورة غير صالح" }, { status: 400 });
      change[key] = url || null;
    }
  }
  if (body.hours !== undefined) {
    const h = normalizeHoursInput(body.hours);
    if (!h.ok) return NextResponse.json({ error: h.error }, { status: 400 });
    change.openHours = h.value;
  }
  if (body.instantMinutes !== undefined) {
    const n = Number(body.instantMinutes);
    if (!Number.isInteger(n) || n < 15 || n > 180) return NextResponse.json({ error: "وقت التوصيل الفوري من 15 لـ 180 دقيقة" }, { status: 400 });
    change.instantMinutes = n;
  }
  if (body.scheduleDaysAhead !== undefined) {
    const n = Number(body.scheduleDaysAhead);
    if (!Number.isInteger(n) || n < 0 || n > 30) return NextResponse.json({ error: "أيام الطلب المسبق من 0 لـ 30" }, { status: 400 });
    change.scheduleDaysAhead = n;
  }
  for (const key of ["acceptsInstant", "acceptsScheduled"] as const) if (typeof body[key] === "boolean") change[key] = body[key] as boolean;

  // Keep only what actually differs from the live page.
  const live = await db.supplier.findUnique({ where: { id: guard.ctx.supplier.id }, select: SELECT });
  if (!live) return NextResponse.json({ error: "المطعم مش موجود" }, { status: 404 });
  const diff: ProfileChange = {};
  for (const key of PROFILE_FIELDS) {
    if (!(key in change)) continue;
    const before = (live as Record<string, unknown>)[key] ?? null;
    if (key === "openHours" ? JSON.stringify(parseHours(before as string | null)) !== JSON.stringify(parseHours(change.openHours as string)) : before !== change[key]) {
      diff[key] = change[key] as never;
    }
  }
  if (Object.keys(diff).length === 0) {
    // Nothing new: withdraw a waiting request instead.
    await db.supplier.update({ where: { id: live.id }, data: { pendingProfile: null, pendingProfileAt: null } });
    return NextResponse.json({ ok: true, waiting: false });
  }
  await db.supplier.update({ where: { id: live.id }, data: { pendingProfile: JSON.stringify(diff), pendingProfileAt: new Date(), pendingProfileNote: null } });
  void logAudit({ action: "restaurant_profile_request", targetType: "Supplier", targetId: live.id, details: { fields: Object.keys(diff), byUserId: guard.ctx.userId } });
  try {
    const { raiseStaffAlert } = await import("@/lib/store-cycle/staff-alerts");
    await raiseStaffAlert({
      kind: "restaurant_profile",
      features: ["store-ops-shops"],
      title: `🍽️ ${live.publicName || guard.ctx.supplier.name} عايز يعدّل صفحته`,
      body: "راجع التعديل من «المطاعم الهيلثي» ووافق أو ارفض.",
      dedupeKey: `restaurant_profile:${live.id}:${Date.now()}`,
      url: "/admin?section=store-ops&tab=restaurants",
    });
  } catch {
    /* the waiting change shows in the admin list either way */
  }
  return NextResponse.json({ ok: true, waiting: true });
}

/** Pause / resume taking orders: at once (it can only make the restaurant unavailable). */
export async function PATCH(req: Request) {
  const guard = await guardRestaurant();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { paused?: boolean } | null;
  if (typeof body?.paused !== "boolean") return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  await db.supplier.update({ where: { id: guard.ctx.supplier.id }, data: { isPaused: body.paused } });
  void logAudit({ action: body.paused ? "restaurant_paused" : "restaurant_resumed", targetType: "Supplier", targetId: guard.ctx.supplier.id, details: { byUserId: guard.ctx.userId } });
  return NextResponse.json({ ok: true, paused: body.paused });
}
