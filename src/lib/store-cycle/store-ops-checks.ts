import { db } from "@/lib/db";
import { dispatchBlocker } from "@/lib/store-cycle/dispatch-rules";
import { orderRef, raiseStaffAlert } from "@/lib/store-cycle/staff-alerts";

/**
 * Time-based checks of the store cycle (no background job needed): run when a courier's app checks in
 * and when an office page polls its alerts, at most once a minute.
 */

export const CONFIRM_LATE_MINUTES = 15; // cash-on-delivery order nobody confirmed with the customer
export const SHOP_LATE_MINUTES = 20; // shop hasn't answered its part
export const NO_COURIER_MINUTES = 15; // ready order nobody took
export const STALL_MINUTES = 30; // courier took it but didn't collect it
export const RELEASE_MINUTES = 60; // ...and his app is off: give it to someone else
export const LATE_HOURS = 3; // collected but not delivered

let lastRun = 0;
let running: Promise<void> | null = null;

export function runStoreOpsChecks(force = false): Promise<void> {
  const now = Date.now();
  if (running) return running;
  if (!force && now - lastRun < 60_000) return Promise.resolve();
  lastRun = now;
  running = checks()
    .catch((error) => console.error("[STORE_OPS_CHECKS]", error instanceof Error ? error.message : "unknown"))
    .finally(() => {
      running = null;
    });
  return running;
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

async function checks() {
  // 1. Cash-on-delivery orders waiting for the phone call.
  const unconfirmed = await db.order.findMany({
    where: { businessUnit: "store", status: "pending", paymentMethod: "cod", createdAt: { lt: minutesAgo(CONFIRM_LATE_MINUTES) } },
    select: { id: true, total: true, recipientName: true },
    take: 50,
  });
  for (const o of unconfirmed) {
    await raiseStaffAlert({
      kind: "confirm_late",
      features: ["orders"],
      severity: "info",
      title: `☎️ ${orderRef(o.id)} مستني تأكيد بالتليفون`,
      body: `${o.recipientName ?? "عميلة"} — ${o.total} ج دفع عند الاستلام. كلّمها وأكّد أو الغي.`,
      orderId: o.id,
      dedupeKey: `confirm_late:${o.id}`,
    });
  }

  // 2. Shops that haven't answered.
  const shopLate = await db.supplierFulfillment.findMany({
    where: { status: "new", createdAt: { lt: minutesAgo(SHOP_LATE_MINUTES) }, order: { status: { notIn: ["cancelled", "returned", "delivered"] } } },
    select: { id: true, orderId: true, supplier: { select: { name: true, phone: true } } },
    take: 50,
  });
  for (const f of shopLate) {
    await raiseStaffAlert({
      kind: "shop_late",
      features: ["store-ops"],
      title: `⏰ ${f.supplier.name} مارّدش على ${orderRef(f.orderId)}`,
      body: `عدّى ${SHOP_LATE_MINUTES} دقيقة. كلّم المحل${f.supplier.phone ? ` (${f.supplier.phone})` : ""} وأكّد نيابة عنه أو الغي نصيبه.`,
      orderId: f.orderId,
      dedupeKey: `shop_late:${f.id}`,
    });
  }

  // 3. Ready orders no courier took.
  const unassigned = await db.order.findMany({
    where: {
      businessUnit: "store",
      isClubPickup: false,
      status: { in: ["confirmed", "preparing", "ready_to_ship"] },
      deliveryCompanyId: null,
      inventoryDeducted: true,
      updatedAt: { lt: minutesAgo(NO_COURIER_MINUTES) },
      // A restaurant pre-order is only due for a courier shortly before its time.
      AND: [
        { OR: [{ scheduledFor: null }, { scheduledFor: { lt: minutesAgo(-30) } }] },
        // A meal-subscription payment is not delivered itself (each delivery is its own order).
        { OR: [{ orderType: null }, { orderType: { not: "meal_plan" } }] },
      ],
    },
    select: {
      id: true,
      items: { select: { id: true, product: { select: { supplierId: true } } } },
      supplierFulfillments: { select: { status: true, mode: true, supplierId: true, lines: { select: { orderItemId: true } } } },
    },
    take: 50,
  });
  for (const o of unassigned) {
    if (dispatchBlocker(o)) continue;
    await raiseStaffAlert({
      kind: "no_courier",
      features: ["orders"],
      title: `🛵 ${orderRef(o.id)} جاهز ومفيش مندوب خده`,
      body: "ابعته لمندوب من شاشة التوصيل أو لشركة شحن.",
      orderId: o.id,
      dedupeKey: `no_courier:${o.id}`,
    });
  }

  // 4. Courier took it but didn't collect it.
  const stalled = await db.order.findMany({
    where: {
      status: { in: ["confirmed", "preparing", "ready_to_ship"] },
      courierAssignedAt: { not: null, lt: minutesAgo(STALL_MINUTES) },
      courierPickedUpAt: null,
      deliveryCompanyId: { not: null },
    },
    select: {
      id: true, deliveryCompanyId: true, courierAssignedAt: true, courierStallAlertedAt: true,
      items: { select: { id: true, product: { select: { supplierId: true } } } },
      supplierFulfillments: { select: { status: true, mode: true, supplierId: true, lines: { select: { orderItemId: true } } } },
    },
    take: 50,
  });
  if (stalled.length) {
    const couriers = await db.courier.findMany({
      where: { deliveryCompanyId: { in: stalled.map((o) => o.deliveryCompanyId!) } },
      select: { id: true, name: true, deliveryCompanyId: true, isOnline: true, lastSeenAt: true },
    });
    const byCompany = new Map(couriers.map((c) => [c.deliveryCompanyId, c]));
    const { notifyCourier } = await import("@/lib/store-cycle/courier-dispatch");
    for (const o of stalled) {
      const courier = byCompany.get(o.deliveryCompanyId!);
      if (!courier) continue; // a shipping company, not our app courier
      const shopsWaiting = Boolean(dispatchBlocker(o));
      if (!o.courierStallAlertedAt) {
        await db.order.update({ where: { id: o.id }, data: { courierStallAlertedAt: new Date() } });
        void notifyCourier(courier.id, "⏰ الطلب لسه مستنيك", `${orderRef(o.id)} — استلمه أو كلّم الإدارة لو فيه مشكلة.`, { type: "reminder", orderId: o.id });
        await raiseStaffAlert({
          kind: "courier_stalled",
          features: ["orders"],
          title: `⏰ ${courier.name} قبل ${orderRef(o.id)} من ${STALL_MINUTES}+ دقيقة ولسه مااستلمهوش`,
          body: shopsWaiting ? "المحل كمان لسه مخلّصش نصيبه." : "كلّمه، أو شيله وابعته لمندوب تاني من شاشة التوصيل.",
          orderId: o.id,
          dedupeKey: `courier_stalled:${o.id}:${o.courierAssignedAt?.getTime()}`,
        });
        continue;
      }
      // Still nothing after an hour and his app is off: hand it to the next courier.
      const appOff = !courier.isOnline || !courier.lastSeenAt || courier.lastSeenAt < minutesAgo(10);
      if (!shopsWaiting && appOff && o.courierAssignedAt && o.courierAssignedAt < minutesAgo(RELEASE_MINUTES)) {
        const released = await db.order.updateMany({
          where: { id: o.id, deliveryCompanyId: o.deliveryCompanyId, courierPickedUpAt: null },
          data: { deliveryCompanyId: null, courierAssignedAt: null, courierShippingCost: null, courierStallAlertedAt: null },
        });
        if (released.count !== 1) continue;
        await db.orderStatusHistory.create({
          data: { orderId: o.id, fromStatus: "confirmed", toStatus: "confirmed", notes: `الطلب اتسحب من المندوب ${courier.name} أوتوماتيك (ماستلمهوش وتطبيقه مقفول)` },
        });
        void notifyCourier(courier.id, "الطلب اتسحب منك", `${orderRef(o.id)} اتحوّل لمندوب تاني علشان ماتستلمش.`, { type: "released", orderId: o.id });
        await raiseStaffAlert({
          kind: "courier_stalled",
          features: ["orders"],
          severity: "info",
          title: `↩️ ${orderRef(o.id)} اتسحب من ${courier.name} واتعرض على مندوب تاني`,
          body: "ماستلمهوش في ساعة وتطبيقه كان مقفول.",
          orderId: o.id,
          dedupeKey: `released:${o.id}:${o.courierAssignedAt.getTime()}`,
        });
      }
    }
  }

  // 5. Collected but not delivered for hours.
  const late = await db.order.findMany({
    where: { status: "in_transit", courierPickedUpAt: { not: null, lt: minutesAgo(LATE_HOURS * 60) }, courierLateAlertedAt: null },
    select: { id: true, deliveryCompanyId: true },
    take: 50,
  });
  for (const o of late) {
    await db.order.update({ where: { id: o.id }, data: { courierLateAlertedAt: new Date() } });
    const courier = o.deliveryCompanyId ? await db.courier.findUnique({ where: { deliveryCompanyId: o.deliveryCompanyId }, select: { name: true } }) : null;
    await raiseStaffAlert({
      kind: "courier_late",
      features: ["orders"],
      title: `🐢 ${orderRef(o.id)} مع ${courier?.name ?? "المندوب"} من ${LATE_HOURS}+ ساعات ولسه ماوصلش`,
      body: "كلّم المندوب والعميلة.",
      orderId: o.id,
    });
  }

  // 6. Close alerts whose order moved on (nothing left to do on it).
  const open = await db.staffAlert.findMany({
    where: { resolvedAt: null, orderId: { not: null }, kind: { in: ["confirm_late", "shop_late", "no_courier", "courier_stalled", "courier_late", "shop_rejected"] } },
    select: { id: true, kind: true, orderId: true },
    take: 300,
  });
  if (open.length) {
    const orders = await db.order.findMany({
      where: { id: { in: [...new Set(open.map((a) => a.orderId!))] } },
      select: { id: true, status: true, deliveryCompanyId: true, courierPickedUpAt: true, supplierFulfillments: { select: { status: true } } },
    });
    const byId = new Map(orders.map((o) => [o.id, o]));
    const done = open
      .filter((a) => {
        const o = byId.get(a.orderId!);
        if (!o || ["delivered", "cancelled", "returned"].includes(o.status)) return true;
        if (a.kind === "confirm_late") return o.status !== "pending";
        if (a.kind === "no_courier") return Boolean(o.deliveryCompanyId);
        if (a.kind === "courier_stalled") return Boolean(o.courierPickedUpAt);
        if (a.kind === "shop_late") return !o.supplierFulfillments.some((f) => f.status === "new");
        if (a.kind === "shop_rejected") return !o.supplierFulfillments.some((f) => f.status === "rejected");
        return false;
      })
      .map((a) => a.id);
    if (done.length) await db.staffAlert.updateMany({ where: { id: { in: done } }, data: { resolvedAt: new Date() } });
  }
}
