import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSupplierPortal } from "@/lib/store-cycle/supplier-session";
import { RESTAURANT_KIND } from "@/lib/restaurants/catalog";
import { mealsPerDeliveryOptions, parseDeliveryItems, planFinalPrice, validatePlanInput } from "@/lib/restaurants/meal-plans";
import { logAudit } from "@/lib/audit-context";

export const dynamic = "force-dynamic";

async function guardRestaurant() {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard;
  if (guard.ctx.supplier.kind !== RESTAURANT_KIND) return { error: NextResponse.json({ error: "الصفحة دي للمطاعم بس" }, { status: 403 }) };
  return guard;
}

function parseEdit(raw: string | null) {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function alertOffice(restaurantName: string, title: string) {
  try {
    const { raiseStaffAlert } = await import("@/lib/store-cycle/staff-alerts");
    await raiseStaffAlert({
      kind: "restaurant_plan",
      features: ["store-ops-shops"],
      title: `🥗 ${restaurantName}: ${title}`,
      body: "راجع الباقة من «المطاعم الهيلثي» ووافق أو ارفض.",
      dedupeKey: `restaurant_plan:${Date.now()}`,
      url: "/admin?section=store-ops&tab=restaurants",
    });
  } catch {
    /* the waiting package shows in the admin list either way */
  }
}

/** The restaurant's packages + the subscription deliveries coming in the next 7 days. */
export async function GET() {
  const guard = await guardRestaurant();
  if ("error" in guard) return guard.error;
  const restaurantId = guard.ctx.supplier.id;
  const [plans, upcoming, activeCount] = await Promise.all([
    db.mealPlan.findMany({ where: { restaurantId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    db.mealSubscriptionDelivery.findMany({
      where: { status: { in: ["scheduled", "created"] }, deliverAt: { gte: new Date(Date.now() - 3 * 3600_000), lte: new Date(Date.now() + 7 * 24 * 3600_000) }, subscription: { restaurantId, status: { in: ["active", "completed"] } } },
      orderBy: { deliverAt: "asc" },
      take: 200,
      select: { id: true, seq: true, deliverAt: true, items: true, status: true, subscription: { select: { planName: true, deliveries: true, recipientName: true } } },
    }),
    db.mealSubscription.count({ where: { restaurantId, status: "active" } }),
  ]);
  const mealIds = [...new Set(upcoming.flatMap((d) => parseDeliveryItems(d.items).map((i) => i.productId)))];
  const meals = mealIds.length ? await db.product.findMany({ where: { id: { in: mealIds } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(meals.map((m) => [m.id, m.name]));
  return NextResponse.json({
    activeSubscriptions: activeCount,
    plans: plans.map((p) => ({ ...p, finalPrice: planFinalPrice(p.price, p.discountPercent), pendingEdit: parseEdit(p.pendingEdit), splits: mealsPerDeliveryOptions(p.totalMeals, p.period as "weekly" | "monthly") })),
    upcoming: upcoming.map((d) => ({
      id: d.id,
      seq: d.seq,
      deliverAt: d.deliverAt,
      status: d.status,
      planName: d.subscription.planName,
      deliveries: d.subscription.deliveries,
      customer: d.subscription.recipientName,
      meals: parseDeliveryItems(d.items).map((i) => ({ name: nameOf.get(i.productId) ?? "وجبة", qty: i.qty })),
    })),
  });
}

/** A new package: waits for the admin before customers see it. */
export async function POST(req: Request) {
  const guard = await guardRestaurant();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const check = validatePlanInput(body ?? {});
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
  const count = await db.mealPlan.count({ where: { restaurantId: guard.ctx.supplier.id, deletedAt: null } });
  if (count >= 12) return NextResponse.json({ error: "أقصى عدد 12 باقة" }, { status: 400 });
  const plan = await db.mealPlan.create({ data: { ...check.value, restaurantId: guard.ctx.supplier.id, status: "pending", sortOrder: count } });
  void logAudit({ action: "meal_plan_create", targetType: "MealPlan", targetId: plan.id, details: { ...check.value, byUserId: guard.ctx.userId } });
  await alertOffice(guard.ctx.supplier.publicName || guard.ctx.supplier.name, `باقة جديدة «${plan.name}» مستنية موافقتك`);
  return NextResponse.json({ plan });
}

/** Change a package. Not approved yet → changed in place; already live → the change waits for the admin. */
export async function PUT(req: Request) {
  const guard = await guardRestaurant();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = String(body?.id ?? "");
  const plan = id ? await db.mealPlan.findFirst({ where: { id, restaurantId: guard.ctx.supplier.id, deletedAt: null } }) : null;
  if (!plan) return NextResponse.json({ error: "الباقة مش موجودة" }, { status: 404 });
  const check = validatePlanInput(body ?? {});
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
  if (plan.status !== "approved") {
    const updated = await db.mealPlan.update({ where: { id }, data: { ...check.value, status: "pending", reviewNote: null } });
    await alertOffice(guard.ctx.supplier.publicName || guard.ctx.supplier.name, `باقة «${updated.name}» اتعدّلت ومستنية موافقتك`);
    return NextResponse.json({ plan: updated });
  }
  const updated = await db.mealPlan.update({ where: { id }, data: { pendingEdit: JSON.stringify(check.value), pendingEditAt: new Date(), reviewNote: null } });
  void logAudit({ action: "meal_plan_edit_request", targetType: "MealPlan", targetId: id, details: { ...check.value, byUserId: guard.ctx.userId } });
  await alertOffice(guard.ctx.supplier.publicName || guard.ctx.supplier.name, `عايز يعدّل باقة «${plan.name}»`);
  return NextResponse.json({ plan: updated });
}

/** Show / hide a package for new subscribers (immediate — hiding never needs approval; showing an approved one is safe). */
export async function PATCH(req: Request) {
  const guard = await guardRestaurant();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { id?: string; isActive?: boolean; cancelEdit?: boolean } | null;
  const plan = body?.id ? await db.mealPlan.findFirst({ where: { id: body.id, restaurantId: guard.ctx.supplier.id, deletedAt: null } }) : null;
  if (!plan) return NextResponse.json({ error: "الباقة مش موجودة" }, { status: 404 });
  if (body?.cancelEdit) {
    const updated = await db.mealPlan.update({ where: { id: plan.id }, data: { pendingEdit: null, pendingEditAt: null } });
    return NextResponse.json({ plan: updated });
  }
  if (typeof body?.isActive !== "boolean") return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  const updated = await db.mealPlan.update({ where: { id: plan.id }, data: { isActive: body.isActive } });
  return NextResponse.json({ plan: updated });
}

/** Remove a package. Customers already subscribed keep their deliveries. */
export async function DELETE(req: Request) {
  const guard = await guardRestaurant();
  if ("error" in guard) return guard.error;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const plan = id ? await db.mealPlan.findFirst({ where: { id, restaurantId: guard.ctx.supplier.id, deletedAt: null } }) : null;
  if (!plan) return NextResponse.json({ error: "الباقة مش موجودة" }, { status: 404 });
  await db.mealPlan.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
  void logAudit({ action: "meal_plan_delete", targetType: "MealPlan", targetId: id, details: { byUserId: guard.ctx.userId } });
  return NextResponse.json({ ok: true });
}
