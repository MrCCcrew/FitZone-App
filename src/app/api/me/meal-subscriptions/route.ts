import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import { db } from "@/lib/db";
import { restaurantHours } from "@/lib/restaurants/catalog";
import { canEditDelivery, EDIT_CUTOFF_HOURS, nextDeliveryDayAfter, normalizeDeliveryItems, parseDeliveryItems } from "@/lib/restaurants/meal-plans";
import { parseImages } from "@/lib/restaurants/catalog";

export const dynamic = "force-dynamic";

function ids(raw: string): string[] {
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data.map(String) : [];
  } catch {
    return [];
  }
}

/** The customer's meal subscriptions with every delivery. */
export async function GET() {
  const user = await getCurrentAppUser();
  if (!user) return NextResponse.json({ error: "سجّلي دخول الأول" }, { status: 401 });
  const subs = await db.mealSubscription.findMany({
    where: { userId: user.id, status: { in: ["active", "completed", "cancelled"] } },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { deliveryRuns: { orderBy: { deliverAt: "asc" } } },
  });
  // Paid but not confirmed yet: shown so the customer knows we got it.
  const pending = await db.mealSubscription.findMany({
    where: { userId: user.id, status: "pending_payment", createdAt: { gt: new Date(Date.now() - 2 * 3600_000) } },
    select: { id: true, planName: true, orderId: true },
  });
  const pendingOrders = pending.length
    ? await db.order.findMany({ where: { id: { in: pending.map((p) => p.orderId) }, status: "pending" }, select: { id: true } })
    : [];
  const stillPending = new Set(pendingOrders.map((o) => o.id));
  const waiting = pending.filter((p) => stillPending.has(p.orderId));
  const restaurantIds = [...new Set(subs.map((s) => s.restaurantId))];
  const [restaurants, meals, childOrders] = await Promise.all([
    db.supplier.findMany({ where: { id: { in: restaurantIds } }, select: { id: true, name: true, publicName: true, logo: true } }),
    db.product.findMany({
      where: { supplierId: { in: restaurantIds }, deletedAt: null },
      select: { id: true, supplierId: true, name: true, images: true, isActive: true, approvalStatus: true, calories: true },
    }),
    db.order.findMany({
      where: { id: { in: subs.flatMap((s) => s.deliveryRuns.map((d) => d.orderId).filter((x): x is string => Boolean(x))) } },
      select: { id: true, status: true },
    }),
  ]);
  const rOf = new Map(restaurants.map((r) => [r.id, r]));
  const mealOf = new Map(meals.map((m) => [m.id, m]));
  const orderStatus = new Map(childOrders.map((o) => [o.id, o.status]));
  const now = new Date();
  return NextResponse.json({
    editCutoffHours: EDIT_CUTOFF_HOURS,
    waiting,
    subscriptions: subs.map((s) => ({
      id: s.id,
      planName: s.planName,
      status: s.status,
      restaurant: { id: s.restaurantId, name: rOf.get(s.restaurantId)?.publicName || rOf.get(s.restaurantId)?.name || "", logo: rOf.get(s.restaurantId)?.logo ?? null },
      totalMeals: s.totalMeals,
      mealsPerDelivery: s.mealsPerDelivery,
      deliveries: s.deliveries,
      orderId: s.orderId,
      choices: meals
        .filter((m) => m.supplierId === s.restaurantId && m.isActive && m.approvalStatus === "approved")
        .map((m) => ({ id: m.id, name: m.name, image: parseImages(m.images)[0] ?? null, calories: m.calories, preferred: ids(s.preferredMealIds).includes(m.id) })),
      runs: s.deliveryRuns.map((d) => ({
        id: d.id,
        seq: d.seq,
        deliverAt: d.deliverAt,
        status: d.status,
        orderStatus: d.orderId ? orderStatus.get(d.orderId) ?? null : null,
        postponed: Boolean(d.postponedFrom),
        editable: s.status === "active" && d.status === "scheduled" && canEditDelivery(d.deliverAt, now),
        items: parseDeliveryItems(d.items).map((i) => ({ ...i, name: mealOf.get(i.productId)?.name ?? "وجبة" })),
      })),
    })),
  });
}

type Body = { deliveryId?: string; action?: "items" | "postpone"; items?: unknown };

/** Change the meals of a coming delivery, or postpone it to after the last one. */
export async function PATCH(req: Request) {
  const user = await getCurrentAppUser();
  if (!user) return NextResponse.json({ error: "سجّلي دخول الأول" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Body | null;
  const delivery = body?.deliveryId
    ? await db.mealSubscriptionDelivery.findUnique({ where: { id: body.deliveryId }, include: { subscription: true } })
    : null;
  if (!delivery || delivery.subscription.userId !== user.id) return NextResponse.json({ error: "التوصيلة مش موجودة" }, { status: 404 });
  const sub = delivery.subscription;
  const now = new Date();
  if (sub.status !== "active" || delivery.status !== "scheduled") return NextResponse.json({ error: "التوصيلة دي مينفعش تتغيّر" }, { status: 409 });
  if (!canEditDelivery(delivery.deliverAt, now)) {
    return NextResponse.json({ error: `التغيير متاح لحد ${EDIT_CUTOFF_HOURS} ساعات قبل التوصيلة. المطعم بدأ يجهّزها.` }, { status: 409 });
  }

  if (body?.action === "items") {
    const allowed = await db.product.findMany({ where: { supplierId: sub.restaurantId, deletedAt: null, isActive: true, approvalStatus: "approved" }, select: { id: true } });
    const items = normalizeDeliveryItems(body.items, sub.mealsPerDelivery, new Set(allowed.map((p) => p.id)));
    if (!items) return NextResponse.json({ error: `اختاري ${sub.mealsPerDelivery} من الوجبات للتوصيلة دي` }, { status: 400 });
    const done = await db.mealSubscriptionDelivery.updateMany({ where: { id: delivery.id, status: "scheduled" }, data: { items: JSON.stringify(items) } });
    if (done.count !== 1) return NextResponse.json({ error: "التوصيلة اتغيّرت. حدّثي الصفحة" }, { status: 409 });
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "postpone") {
    if (delivery.postponedFrom) return NextResponse.json({ error: "التوصيلة دي اتأجّلت قبل كده" }, { status: 409 });
    const restaurant = await db.supplier.findUnique({ where: { id: sub.restaurantId }, select: { openHours: true } });
    const last = await db.mealSubscriptionDelivery.findFirst({ where: { subscriptionId: sub.id, status: { not: "cancelled" } }, orderBy: { deliverAt: "desc" }, select: { deliverAt: true } });
    const after = last && last.deliverAt > delivery.deliverAt ? last.deliverAt : delivery.deliverAt;
    const next = nextDeliveryDayAfter(restaurantHours({ openHours: restaurant?.openHours ?? null }), after, sub.deliveryMinutes);
    if (!next) return NextResponse.json({ error: "مفيش يوم متاح للتأجيل. كلّمينا" }, { status: 409 });
    const done = await db.mealSubscriptionDelivery.updateMany({ where: { id: delivery.id, status: "scheduled" }, data: { deliverAt: next, postponedFrom: delivery.deliverAt } });
    if (done.count !== 1) return NextResponse.json({ error: "التوصيلة اتغيّرت. حدّثي الصفحة" }, { status: 409 });
    return NextResponse.json({ ok: true, deliverAt: next });
  }
  return NextResponse.json({ error: "طلب غير معروف" }, { status: 400 });
}
