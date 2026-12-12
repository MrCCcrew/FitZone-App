import { db } from "@/lib/db";
import { EDIT_CUTOFF_HOURS, parseDeliveryItems, perMealShare } from "@/lib/restaurants/meal-plans";

/**
 * Meal subscriptions — database side.
 *
 * Money: the customer pays the whole subscription once, on its own store order (orderType "meal_plan",
 * no items, total = package + delivery). That order is the sale. Each delivery later becomes its own
 * order (orderType "subscription", total 0, already paid) carrying the meals priced at their share of the
 * package, so the restaurant's part and FitZone's commission work out exactly like any restaurant order,
 * and the restaurant portal and the couriers get it like any other order — without counting the money twice.
 */

export const PLAN_ORDER_TYPE = "meal_plan";
export const DELIVERY_ORDER_TYPE = "subscription";
export const SUBSCRIPTION_PAYMENT_METHOD = "subscription";

/** The subscription order was paid: the subscription starts (idempotent, never throws). */
export async function activateMealSubscriptionForOrder(orderId: string): Promise<void> {
  try {
    const sub = await db.mealSubscription.findUnique({ where: { orderId }, select: { id: true, status: true, userId: true, planName: true } });
    if (!sub || sub.status !== "pending_payment") return;
    const done = await db.mealSubscription.updateMany({ where: { id: sub.id, status: "pending_payment" }, data: { status: "active" } });
    if (done.count !== 1) return;
    await db.notification
      .create({ data: { userId: sub.userId, title: "اشتراك الوجبات اتفعّل", body: `اشتراكك «${sub.planName}» اتفعّل. تقدري تغيّري وجبات أي توصيلة أو تأجليها من صفحة طلباتك قبل ميعادها بـ ${EDIT_CUTOFF_HOURS} ساعات.`, type: "info" } })
      .catch(() => null);
  } catch (error) {
    console.error("[MEAL_SUB_ACTIVATE]", error instanceof Error ? error.message : "unknown");
  }
}

let lastRun = 0;
let running: Promise<number> | null = null;

/**
 * Turns every delivery that is due soon (within the change window) into its own order.
 * Cheap and throttled — called from the regular polls (couriers, restaurant portal, admin).
 */
export function materializeDueDeliveries(force = false): Promise<number> {
  if (running) return running;
  if (!force && Date.now() - lastRun < 60_000) return Promise.resolve(0);
  lastRun = Date.now();
  running = runMaterialize().finally(() => {
    running = null;
  });
  return running;
}

async function runMaterialize(): Promise<number> {
  let made = 0;
  try {
    const due = await db.mealSubscriptionDelivery.findMany({
      where: {
        status: "scheduled",
        deliverAt: { lte: new Date(Date.now() + EDIT_CUTOFF_HOURS * 3600_000) },
        subscription: { status: "active" },
      },
      orderBy: { deliverAt: "asc" },
      take: 50,
      select: { id: true },
    });
    for (const d of due) {
      if (await materializeDelivery(d.id)) made += 1;
    }
    await closeFinishedSubscriptions();
  } catch (error) {
    console.error("[MEAL_SUB_MATERIALIZE]", error instanceof Error ? error.message : "unknown");
  }
  return made;
}

/** Makes the order of one delivery. Returns true when an order was made. */
export async function materializeDelivery(deliveryId: string): Promise<boolean> {
  const delivery = await db.mealSubscriptionDelivery.findUnique({
    where: { id: deliveryId },
    include: { subscription: true },
  });
  if (!delivery || delivery.status !== "scheduled" || delivery.orderId) return false;
  const sub = delivery.subscription;
  if (sub.status !== "active") return false;

  const parent = await db.order.findUnique({ where: { id: sub.orderId }, select: { id: true, subtotal: true, discountTotal: true, status: true } });
  if (!parent || parent.status === "cancelled") return false;
  const packagePaid = Math.max(0, Number(parent.subtotal) - Number(parent.discountTotal));
  const share = perMealShare(packagePaid, sub.totalMeals);

  let items = parseDeliveryItems(delivery.items);
  // A meal the restaurant stopped making is swapped for another of the customer's meals.
  const ids = [...new Set([...items.map((i) => i.productId), ...safeIds(sub.preferredMealIds)])];
  const live = await db.product.findMany({ where: { id: { in: ids }, supplierId: sub.restaurantId, deletedAt: null }, select: { id: true, isActive: true, approvalStatus: true } });
  const liveIds = new Set(live.filter((p) => p.isActive && p.approvalStatus === "approved").map((p) => p.id));
  const fallback = ids.find((id) => liveIds.has(id)) ?? live[0]?.id;
  if (!fallback) return false;
  items = items.map((i) => (liveIds.has(i.productId) ? i : { productId: fallback, qty: i.qty }));
  const merged = new Map<string, number>();
  for (const i of items) merged.set(i.productId, (merged.get(i.productId) ?? 0) + i.qty);

  const mealsCount = [...merged.values()].reduce((a, b) => a + b, 0);
  try {
    const orderId = await db.$transaction(async (tx) => {
      const claimed = await tx.mealSubscriptionDelivery.updateMany({ where: { id: delivery.id, status: "scheduled", orderId: null }, data: { status: "created" } });
      if (claimed.count !== 1) return null;
      const order = await tx.order.create({
        data: {
          userId: sub.userId,
          businessUnit: "store",
          subtotal: 0,
          discountTotal: 0,
          shippingFee: 0,
          total: 0,
          status: "confirmed",
          paymentMethod: SUBSCRIPTION_PAYMENT_METHOD,
          inventoryDeducted: true,
          deliveryOptionId: sub.deliveryOptionId,
          deliveryLabel: `توصيلة اشتراك ${delivery.seq} من ${sub.deliveries}`,
          isClubPickup: false,
          restaurantId: sub.restaurantId,
          orderType: DELIVERY_ORDER_TYPE,
          scheduledFor: delivery.deliverAt,
          adminNotes: `اشتراك وجبات «${sub.planName}» — توصيلة ${delivery.seq} من ${sub.deliveries} (${mealsCount} وجبة). مدفوع مقدماً في الطلب ${sub.orderId}.`,
          recipientName: sub.recipientName,
          recipientPhone: sub.recipientPhone,
          address: sub.address,
          customerLat: sub.customerLat,
          customerLng: sub.customerLng,
          items: {
            create: [...merged.entries()].map(([productId, qty]) => ({ productId, quantity: qty, price: share, vatAmount: 0 })),
          },
        },
        select: { id: true },
      });
      await tx.mealSubscriptionDelivery.update({ where: { id: delivery.id }, data: { orderId: order.id } });
      return order.id;
    });
    if (!orderId) return false;
    const { dispatchAndRingSuppliers } = await import("@/lib/store-cycle/supplier-fulfillment");
    void dispatchAndRingSuppliers(orderId);
    return true;
  } catch (error) {
    console.error("[MEAL_SUB_DELIVERY]", error instanceof Error ? error.message : "unknown");
    return false;
  }
}

function safeIds(raw: string): string[] {
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/** The subscription's remaining deliveries are stopped (admin). Deliveries already made stay. */
export async function cancelMealSubscription(subscriptionId: string): Promise<number> {
  const res = await db.$transaction(async (tx) => {
    await tx.mealSubscription.update({ where: { id: subscriptionId }, data: { status: "cancelled" } });
    return tx.mealSubscriptionDelivery.updateMany({ where: { subscriptionId, status: "scheduled" }, data: { status: "cancelled" } });
  });
  return res.count;
}

/** Marks subscriptions finished once every delivery was made or stopped. */
export async function closeFinishedSubscriptions(): Promise<void> {
  const open = await db.mealSubscription.findMany({
    where: { status: "active", deliveryRuns: { none: { status: "scheduled" } } },
    select: { id: true },
    take: 50,
  });
  for (const s of open) await db.mealSubscription.update({ where: { id: s.id }, data: { status: "completed" } }).catch(() => null);
}
