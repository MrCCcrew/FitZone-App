import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { logAudit } from "@/lib/audit-context";
import { RESTAURANT_KIND } from "@/lib/restaurants/catalog";
import { planFinalPrice, validatePlanInput } from "@/lib/restaurants/meal-plans";
import { cancelMealSubscription } from "@/lib/restaurants/meal-subscriptions";

export const dynamic = "force-dynamic";

function parseEdit(raw: string | null) {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Every restaurant package (waiting ones first) and the latest subscriptions. */
export async function GET() {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const [plans, subs, restaurants] = await Promise.all([
    db.mealPlan.findMany({ where: { deletedAt: null }, orderBy: [{ updatedAt: "desc" }], take: 300 }),
    db.mealSubscription.findMany({
      where: { status: { not: "pending_payment" } },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { deliveryRuns: { select: { status: true, deliverAt: true }, orderBy: { deliverAt: "asc" } } },
    }),
    db.supplier.findMany({ where: { kind: RESTAURANT_KIND }, select: { id: true, name: true, publicName: true } }),
  ]);
  const nameOf = new Map(restaurants.map((r) => [r.id, r.publicName || r.name]));
  const users = subs.length ? await db.user.findMany({ where: { id: { in: [...new Set(subs.map((s) => s.userId))] } }, select: { id: true, name: true, phone: true } }) : [];
  const userOf = new Map(users.map((u) => [u.id, u]));
  const orders = subs.length ? await db.order.findMany({ where: { id: { in: subs.map((s) => s.orderId) } }, select: { id: true, total: true } }) : [];
  const paidOf = new Map(orders.map((o) => [o.id, o.total]));
  const rank = (p: (typeof plans)[number]) => (p.status === "pending" || p.pendingEditAt ? 0 : 1);
  return NextResponse.json({
    plans: plans
      .sort((a, b) => rank(a) - rank(b))
      .map((p) => ({ ...p, restaurantName: nameOf.get(p.restaurantId) ?? "—", finalPrice: planFinalPrice(p.price, p.discountPercent), pendingEdit: parseEdit(p.pendingEdit) })),
    subscriptions: subs.map((s) => ({
      id: s.id,
      restaurantName: nameOf.get(s.restaurantId) ?? "—",
      planName: s.planName,
      status: s.status,
      customer: userOf.get(s.userId)?.name ?? s.recipientName,
      phone: s.recipientPhone ?? userOf.get(s.userId)?.phone ?? null,
      paid: paidOf.get(s.orderId) ?? null,
      orderId: s.orderId,
      createdAt: s.createdAt,
      deliveries: s.deliveries,
      made: s.deliveryRuns.filter((d) => d.status === "created").length,
      cancelled: s.deliveryRuns.filter((d) => d.status === "cancelled").length,
      next: s.deliveryRuns.find((d) => d.status === "scheduled")?.deliverAt ?? null,
    })),
  });
}

type Body = { action?: string; id?: string; note?: string };

export async function PATCH(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Body | null;
  const id = String(body?.id ?? "");
  const action = body?.action;

  if (action === "cancel_subscription") {
    const sub = id ? await db.mealSubscription.findUnique({ where: { id }, select: { id: true, status: true, userId: true, planName: true } }) : null;
    if (!sub || sub.status !== "active") return NextResponse.json({ error: "الاشتراك مش شغال" }, { status: 400 });
    const stopped = await cancelMealSubscription(sub.id);
    void logAudit({ action: "meal_subscription_cancel", targetType: "MealSubscription", targetId: sub.id, details: { stopped } });
    await db.notification.create({ data: { userId: sub.userId, title: "اشتراك الوجبات اتوقف", body: `اشتراكك «${sub.planName}» اتوقف. هنكلمك بخصوص الباقي من فلوسك.`, type: "info" } }).catch(() => null);
    return NextResponse.json({ ok: true, stopped });
  }

  const plan = id ? await db.mealPlan.findFirst({ where: { id, deletedAt: null } }) : null;
  if (!plan) return NextResponse.json({ error: "الباقة مش موجودة" }, { status: 404 });
  const note = String(body?.note ?? "").trim().slice(0, 300);

  if (action === "approve") {
    if (plan.status !== "pending") return NextResponse.json({ error: "الباقة مش مستنية موافقة" }, { status: 400 });
    const updated = await db.mealPlan.update({ where: { id }, data: { status: "approved", reviewNote: null } });
    void logAudit({ action: "meal_plan_approve", targetType: "MealPlan", targetId: id, details: { price: plan.price, discountPercent: plan.discountPercent } });
    return NextResponse.json({ plan: updated });
  }
  if (action === "reject") {
    if (!note) return NextResponse.json({ error: "اكتب سبب الرفض علشان المطعم يعرف يعدّل" }, { status: 400 });
    const updated = await db.mealPlan.update({ where: { id }, data: { status: "rejected", reviewNote: note } });
    void logAudit({ action: "meal_plan_reject", targetType: "MealPlan", targetId: id, details: { note } });
    return NextResponse.json({ plan: updated });
  }
  if (action === "approve_edit" || action === "reject_edit") {
    const edit = parseEdit(plan.pendingEdit);
    if (!edit) return NextResponse.json({ error: "مفيش تعديل مستني" }, { status: 400 });
    if (action === "reject_edit") {
      if (!note) return NextResponse.json({ error: "اكتب سبب الرفض علشان المطعم يعرف يعدّل" }, { status: 400 });
      const updated = await db.mealPlan.update({ where: { id }, data: { pendingEdit: null, pendingEditAt: null, reviewNote: note } });
      void logAudit({ action: "meal_plan_reject_edit", targetType: "MealPlan", targetId: id, details: { note } });
      return NextResponse.json({ plan: updated });
    }
    const check = validatePlanInput(edit);
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
    const updated = await db.mealPlan.update({ where: { id }, data: { ...check.value, pendingEdit: null, pendingEditAt: null, reviewNote: null } });
    void logAudit({ action: "meal_plan_approve_edit", targetType: "MealPlan", targetId: id, details: check.value });
    return NextResponse.json({ plan: updated });
  }
  return NextResponse.json({ error: "طلب غير معروف" }, { status: 400 });
}
