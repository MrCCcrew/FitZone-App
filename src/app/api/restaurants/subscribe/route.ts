import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import { db } from "@/lib/db";
import { createPaymentTransaction } from "@/lib/payments/service";
import { previewRestaurantWhere, publicRestaurantWhere, restaurantHours, visibleMealWhere } from "@/lib/restaurants/catalog";
import { restaurantsAccess } from "@/lib/restaurants/settings";
import {
  buildDeliveryDates,
  deliveryInterval,
  mealsPerDeliveryOptions,
  planFinalPrice,
  rotateMeals,
  startDateOptions,
  subscriptionTimeOptions,
  type PlanPeriod,
} from "@/lib/restaurants/meal-plans";
import { activateMealSubscriptionForOrder, PLAN_ORDER_TYPE } from "@/lib/restaurants/meal-subscriptions";
import { externalSideEffectsAllowed } from "@/lib/staging-safety";

export const dynamic = "force-dynamic";

type Body = {
  planId?: string;
  mealsPerDelivery?: number;
  startDate?: string;
  minutes?: number;
  mealIds?: string[];
  deliveryOptionId?: string;
  address?: string;
  recipientName?: string;
  recipientPhone?: string;
  customerLat?: number;
  customerLng?: number;
};

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A customer subscribes to a restaurant package. The whole subscription is paid online now on one
 * order (no items); its deliveries are kept on the subscription and become orders shortly before each one.
 */
export async function POST(req: Request) {
  const user = await getCurrentAppUser();
  if (!user) return bad("سجّلي دخول الأول علشان تشتركي", 401);
  const access = await restaurantsAccess();
  if (access === "off") return bad("الاشتراكات مش متاحة دلوقتي.", 403);
  const body = (await req.json().catch(() => null)) as Body | null;
  if (!body) return bad("طلب غير صالح");

  const plan = body.planId ? await db.mealPlan.findFirst({ where: { id: body.planId, status: "approved", isActive: true, deletedAt: null } }) : null;
  if (!plan) return bad("الباقة دي مش متاحة دلوقتي.", 404);
  const preview = access === "preview";
  const restaurant = await db.supplier.findFirst({
    where: { id: plan.restaurantId, ...(preview ? previewRestaurantWhere() : publicRestaurantWhere()) },
    select: { id: true, name: true, publicName: true, openHours: true, isPaused: true },
  });
  if (!restaurant) return bad("المطعم ده مش متاح دلوقتي.", 404);
  if (restaurant.isPaused) return bad("المطعم موقّف الطلبات مؤقتاً. جربي بعد شوية.", 409);

  const period = plan.period as PlanPeriod;
  const m = Math.round(Number(body.mealsPerDelivery));
  if (!mealsPerDeliveryOptions(plan.totalMeals, period).includes(m)) return bad("اختاري عدد الوجبات في كل توصيلة");
  const deliveries = plan.totalMeals / m;
  const intervalDays = deliveryInterval(plan.totalMeals, m, period);

  const now = new Date();
  const startDate = String(body.startDate ?? "");
  if (!startDateOptions(now).includes(startDate)) return bad("اختاري يوم أول توصيلة");
  const hours = restaurantHours(restaurant);
  const minutes = Math.round(Number(body.minutes));
  if (!subscriptionTimeOptions(hours).some((t) => t.minutes === minutes)) return bad("اختاري ميعاد التوصيل من المواعيد المتاحة");
  const dates = buildDeliveryDates({ hours, startDateKey: startDate, minutes, deliveries, intervalDays });
  if (!dates) return bad("المطعم مش بيوصّل في الميعاد ده. اختاري ميعاد تاني");

  const wanted = [...new Set((Array.isArray(body.mealIds) ? body.mealIds : []).map(String))].slice(0, 12);
  if (wanted.length === 0) return bad("اختاري الوجبات اللي بتحبيها");
  const meals = await db.product.findMany({ where: { ...visibleMealWhere(restaurant.id, preview), id: { in: wanted } }, select: { id: true } });
  if (meals.length !== wanted.length) return bad("فيه وجبة اخترتيها مش متاحة. حدّثي الصفحة واختاري تاني");

  const address = String(body.address ?? "").trim();
  const recipientPhone = String(body.recipientPhone ?? "").trim();
  if (address.length < 5) return bad("اكتبي عنوان التوصيل");
  if (recipientPhone.replace(/\D/g, "").length < 10) return bad("اكتبي رقم موبايل صحيح");
  const option = body.deliveryOptionId
    ? await db.deliveryOption.findFirst({ where: { id: body.deliveryOptionId, isActive: true }, select: { id: true, name: true, type: true, fee: true } })
    : null;
  if (!option || option.type === "pickup") return bad("اختاري منطقة التوصيل");

  const packagePrice = round2(plan.price);
  const finalPrice = planFinalPrice(plan.price, plan.discountPercent);
  const discount = round2(packagePrice - finalPrice);
  const shippingFee = round2(Math.max(0, Number(option.fee) || 0) * deliveries);
  const total = round2(finalPrice + shippingFee);
  if (total <= 0) return bad("قيمة الاشتراك غير صحيحة");

  const lat = Number(body.customerLat);
  const lng = Number(body.customerLng);
  const spot =
    Number.isFinite(lat) && Number.isFinite(lng) && lat >= 21 && lat <= 32 && lng >= 24 && lng <= 37
      ? { customerLat: Math.round(lat * 1e6) / 1e6, customerLng: Math.round(lng * 1e6) / 1e6 }
      : { customerLat: null, customerLng: null };
  const recipientName = String(body.recipientName ?? "").trim().slice(0, 80) || user.name || null;
  const restaurantName = restaurant.publicName || restaurant.name;
  const itemsPlan = rotateMeals(wanted, m, deliveries);

  const { order, sub } = await db.$transaction(async (tx) => {
    const order = await tx.order.create({
      data: {
        userId: user.id,
        businessUnit: "store",
        subtotal: packagePrice,
        discountTotal: discount,
        shippingFee,
        total,
        status: "pending",
        paymentMethod: "paymob",
        deliveryOptionId: option.id,
        deliveryLabel: `${option.name} × ${deliveries} توصيلة`,
        isClubPickup: false,
        restaurantId: restaurant.id,
        orderType: PLAN_ORDER_TYPE,
        adminNotes: `اشتراك وجبات «${plan.name}» من ${restaurantName}: ${plan.totalMeals} وجبة على ${deliveries} توصيلة. التوصيلات بتتعمل طلبات لوحدها قبل ميعادها.`,
        recipientName,
        recipientPhone,
        address,
        ...spot,
      },
      select: { id: true, total: true },
    });
    const sub = await tx.mealSubscription.create({
      data: {
        userId: user.id,
        restaurantId: restaurant.id,
        planId: plan.id,
        orderId: order.id,
        planName: plan.name,
        period: plan.period,
        totalMeals: plan.totalMeals,
        mealsPerDelivery: m,
        deliveries,
        intervalDays,
        deliveryMinutes: minutes,
        preferredMealIds: JSON.stringify(wanted),
        recipientName,
        recipientPhone,
        address,
        ...spot,
        deliveryOptionId: option.id,
        deliveryRuns: { create: dates.map((at, i) => ({ seq: i + 1, deliverAt: at, items: JSON.stringify(itemsPlan[i]) })) },
      },
      select: { id: true },
    });
    return { order, sub };
  });

  // Test copy on a laptop (APP_ENV=staging, no payment keys): the subscription counts as paid so the
  // whole flow can be tried. Never on the real site (APP_ENV is not "staging" there).
  if (process.env.APP_ENV === "staging" && !externalSideEffectsAllowed()) {
    await db.order.update({
      where: { id: order.id },
      data: { status: "confirmed", inventoryDeducted: true, confirmedAt: new Date(), adminNotes: `[نسخة تجربة: من غير دفع] ${restaurantName} — ${plan.name}` },
    });
    await activateMealSubscriptionForOrder(order.id);
    return NextResponse.json({ success: true, orderId: order.id, subscriptionId: sub.id, total, checkoutUrl: null, testPaid: true });
  }

  try {
    const transaction = await createPaymentTransaction({
      userId: user.id,
      provider: "paymob",
      purpose: "order",
      businessUnit: "store",
      amount: total,
      paymentMethod: "paymob",
      orderId: order.id,
      description: `Meal subscription ${order.id}`,
      metadata: { mealSubscriptionId: sub.id, deliveryOptionId: option.id, deliveryLabel: option.name, shippingFee },
    });
    return NextResponse.json({ success: true, orderId: order.id, subscriptionId: sub.id, total, checkoutUrl: transaction.checkoutUrl ?? null });
  } catch (error) {
    const committed = await db.paymentTransaction.findFirst({ where: { orderId: order.id }, select: { id: true } });
    if (committed) {
      console.error("[MEAL_SUB_PAYMENT_RECONCILIATION_REQUIRED]", { orderId: order.id });
      return NextResponse.json({ error: "PAYMENT_RECONCILIATION_REQUIRED", message: "حالة الدفع لم تُحسم بعد. يُرجى عدم تكرار الدفع والتواصل مع الإدارة." }, { status: 503 });
    }
    await db.$transaction([
      db.mealSubscription.update({ where: { id: sub.id }, data: { status: "cancelled" } }),
      db.mealSubscriptionDelivery.updateMany({ where: { subscriptionId: sub.id }, data: { status: "cancelled" } }),
      db.order.update({ where: { id: order.id }, data: { status: "cancelled", cancelledAt: new Date() } }),
    ]);
    const message = error instanceof Error ? error.message : "تعذر تهيئة صفحة الدفع.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
