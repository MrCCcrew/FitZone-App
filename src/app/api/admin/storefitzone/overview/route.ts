import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { storeViewer } from "@/lib/storefitzone/access";
import { storeCodPicture, storeCollectionsForPeriod, storeNetSalesForPeriod } from "@/lib/accounting/store-collections";
import { cairoDay, cairoDayStart } from "@/lib/store-cycle/courier-days";
import { CLUB_SPOT, ONLINE_FRESH_MS } from "@/lib/store-cycle/courier-dispatch";
import { courierCashPositions } from "@/lib/store-cycle/couriers";
import { alertVisibleTo } from "@/lib/store-cycle/staff-alerts";
import { runStoreOpsChecks } from "@/lib/store-cycle/store-ops-checks";

export const dynamic = "force-dynamic";

const OPEN = ["confirmed", "preparing", "ready_to_ship", "shipped_to_courier", "in_transit"];
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** How a courier is doing right now (drives the map colors and the legend). */
type CourierState = "available" | "pickup" | "multi" | "delivering" | "offline";

/**
 * The store dashboard's live picture: couriers on the map with their orders, today's numbers,
 * the month's store money (same function the admin dashboard uses), shops and queues.
 * Polled every few seconds by /storefitzone.
 */
export async function GET(req: Request) {
  const me = await storeViewer();
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  void runStoreOpsChecks();

  const area = new URL(req.url).searchParams.get("area") || null;
  const now = new Date();
  const todayStart = cairoDayStart(cairoDay(now)) ?? new Date(now.getTime() - 86400000);
  const monthKey = cairoDay(now).slice(0, 8) + "01";
  const monthStart = cairoDayStart(monthKey) ?? todayStart;
  const areaFilter = area ? { deliveryOption: { area } } : {};

  const [couriers, openOrders, todayOrders, deliveredToday, openNow, month, shops, shopQueues, events, areas, alerts, pendingConfirm, late] = await Promise.all([
    db.courier.findMany({
      where: { status: { not: "archived" } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, phone: true, photoUrl: true, status: true, isOnline: true, lastSeenAt: true, lastLat: true, lastLng: true, deliveryCompanyId: true, cashLimit: true },
    }),
    db.order.findMany({
      where: { businessUnit: "store", isClubPickup: false, status: { in: OPEN }, ...areaFilter },
      orderBy: { createdAt: "asc" },
      take: 2000,
      select: {
        id: true, status: true, total: true, paymentMethod: true, createdAt: true, recipientName: true, address: true,
        customerLat: true, customerLng: true, deliveryCompanyId: true, courierAssignedAt: true, courierPickedUpAt: true,
        deliveryOption: { select: { area: true, name: true } },
        supplierFulfillments: { where: { status: { notIn: ["cancelled"] } }, select: { mode: true, status: true, supplier: { select: { name: true, pickupLat: true, pickupLng: true } } } },
      },
    }),
    db.order.groupBy({
      by: ["status"],
      where: { businessUnit: "store", createdAt: { gte: todayStart }, ...areaFilter },
      _count: { _all: true },
    }),
    db.order.count({ where: { businessUnit: "store", deliveredAt: { gte: todayStart }, ...areaFilter } }),
    // Right now, whatever day they were ordered.
    db.order.groupBy({
      by: ["status"],
      where: { businessUnit: "store", status: { in: [...OPEN, "pending"] }, ...areaFilter },
      _count: { _all: true },
    }),
    storeCollectionsForPeriod({ from: monthStart, to: new Date(now.getTime() + 60_000) }),
    db.supplier.findMany({ where: { deletedAt: null, isActive: true, portalEnabled: true }, select: { id: true, name: true, pickupLat: true, pickupLng: true } }),
    db.supplierFulfillment.groupBy({
      by: ["status"],
      where: { status: { in: ["new", "accepted", "ready", "rejected"] }, order: { status: { notIn: ["cancelled", "returned", "delivered"] } } },
      _count: { _all: true },
    }),
    db.orderStatusHistory.findMany({
      where: { order: { businessUnit: "store" } },
      orderBy: { createdAt: "desc" },
      take: 14,
      select: { id: true, orderId: true, notes: true, toStatus: true, createdAt: true },
    }),
    db.deliveryOption.findMany({ where: { isActive: true, area: { not: null } }, select: { area: true }, distinct: ["area"] }).catch(() => []),
    db.staffAlert.findMany({ where: { resolvedAt: null }, select: { features: true, severity: true } }),
    db.order.count({ where: { businessUnit: "store", status: "pending", paymentMethod: "cod" } }),
    // Late = an open delay alert on the order (courier slow to collect/deliver, nobody took it, shop silent).
    db.staffAlert.findMany({
      where: { resolvedAt: null, orderId: { not: null }, kind: { in: ["courier_late", "courier_stalled", "no_courier", "shop_late"] } },
      select: { orderId: true },
      distinct: ["orderId"],
    }),
  ]);

  const cod = me.allowed.includes("store-ops-finance") ? await storeCodPicture() : null;
  const netSales = cod ? await storeNetSalesForPeriod({ from: monthStart, to: new Date(now.getTime() + 60_000) }) : 0;

  // Late orders inside the chosen area only, like the other numbers.
  const lateCount = area && late.length
    ? await db.order.count({ where: { id: { in: late.map((l) => l.orderId!).filter(Boolean) }, ...areaFilter } })
    : late.length;

  // Cash with each courier: same numbers as his app's wallet and the admin's courier screens.
  const cashOf = await courierCashPositions(couriers.map((c) => c.deliveryCompanyId));

  // Couriers with their open orders.
  const byCompany = new Map<string, typeof openOrders>();
  for (const o of openOrders) {
    if (!o.deliveryCompanyId) continue;
    const list = byCompany.get(o.deliveryCompanyId) ?? [];
    list.push(o);
    byCompany.set(o.deliveryCompanyId, list);
  }
  const fresh = (c: { isOnline: boolean; lastSeenAt: Date | null }) => c.isOnline && Boolean(c.lastSeenAt) && now.getTime() - c.lastSeenAt!.getTime() < ONLINE_FRESH_MS;
  const pickupsOf = (o: (typeof openOrders)[number]) => {
    const shopsStops = o.supplierFulfillments
      .filter((f) => f.mode === "courier_pickup" && f.supplier.pickupLat != null && f.supplier.pickupLng != null)
      .map((f) => ({ name: f.supplier.name, lat: f.supplier.pickupLat!, lng: f.supplier.pickupLng! }));
    const needsGym = o.supplierFulfillments.length === 0 || o.supplierFulfillments.some((f) => f.mode === "via_club");
    return needsGym || shopsStops.length === 0 ? [...shopsStops, { name: "FIT ZONE (الجيم)", lat: CLUB_SPOT.lat, lng: CLUB_SPOT.lng }] : shopsStops;
  };
  const courierView = couriers
    .filter((c) => c.status === "active" || (byCompany.get(c.deliveryCompanyId)?.length ?? 0) > 0)
    .map((c) => {
      const mine = byCompany.get(c.deliveryCompanyId) ?? [];
      const online = fresh(c);
      const carrying = mine.filter((o) => o.courierPickedUpAt);
      const state: CourierState = !online && mine.length === 0
        ? "offline"
        : mine.length > 1
          ? "multi"
          : carrying.length > 0
            ? "delivering"
            : mine.length === 1
              ? "pickup"
              : online
                ? "available"
                : "offline";
      return {
        id: c.id,
        name: c.name,
        phone: c.phone,
        photoUrl: c.photoUrl,
        active: c.status === "active",
        state,
        online,
        gps: online && c.lastLat != null && c.lastLng != null,
        lastSeenAt: c.lastSeenAt?.toISOString() ?? null,
        lat: c.lastLat,
        lng: c.lastLng,
        cash: { ...(cashOf.get(c.deliveryCompanyId) ?? { cashInHand: 0, feesOnCash: 0, toHandOver: 0, carryingNow: 0, carrying: 0, openOrders: 0 }), limit: r2(Number(c.cashLimit ?? 0)) },
        orders: mine.map((o) => ({
          id: o.id,
          ref: o.id.slice(-8).toUpperCase(),
          pickedUp: Boolean(o.courierPickedUpAt),
          cash: o.paymentMethod === "cod" ? r2(Number(o.total)) : 0,
          customer: { name: o.recipientName ?? "عميلة", address: o.address, lat: o.customerLat, lng: o.customerLng },
          pickups: pickupsOf(o),
        })),
      };
    });

  const nowCount = (statuses: string[]) => openNow.filter((g) => statuses.includes(g.status)).reduce((s, g) => s + g._count._all, 0);
  const count = (statuses: string[]) => todayOrders.filter((g) => statuses.includes(g.status)).reduce((s, g) => s + g._count._all, 0);
  const visibleAlerts = alerts.filter((a) => alertVisibleTo(a.features, me.allowed));
  const totalCouriers = courierView.length;
  const onlineCouriers = courierView.filter((c) => c.online).length;
  const shopCount = (s: string) => shopQueues.find((q) => q.status === s)?._count._all ?? 0;

  return NextResponse.json(
    {
      serverTime: now.toISOString(),
      areas: areas.map((a) => a.area).filter(Boolean),
      couriers: courierView,
      unassigned: openOrders
        .filter((o) => !o.deliveryCompanyId)
        .map((o) => ({ id: o.id, ref: o.id.slice(-8).toUpperCase(), status: o.status, customer: { name: o.recipientName ?? "عميلة", lat: o.customerLat, lng: o.customerLng }, pickups: pickupsOf(o) })),
      shops: shops.filter((s) => s.pickupLat != null && s.pickupLng != null).map((s) => ({ id: s.id, name: s.name, lat: s.pickupLat!, lng: s.pickupLng! })),
      gym: { name: "FIT ZONE (الجيم)", lat: CLUB_SPOT.lat, lng: CLUB_SPOT.lng },
      summary: {
        couriers: totalCouriers,
        online: onlineCouriers,
        withOrders: courierView.filter((c) => c.orders.length > 0).length,
        waiting: courierView.filter((c) => c.state === "available").length,
        delivering: courierView.filter((c) => c.state === "delivering" || c.orders.some((o) => o.pickedUp)).length,
        activity: totalCouriers ? Math.round((onlineCouriers / totalCouriers) * 100) : 0,
      },
      today: {
        total: todayOrders.reduce((s, g) => s + g._count._all, 0),
        delivered: deliveredToday,
        preparing: nowCount(["confirmed", "preparing", "ready_to_ship"]),
        inTransit: nowCount(["shipped_to_courier", "in_transit"]),
        pending: count(["pending"]),
        cancelled: count(["cancelled"]),
        late: lateCount,
      },
      // Money only for whoever handles the store's money.
      month: me.allowed.includes("store-ops-finance") && cod ? { cash: month.cash, online: month.online, total: month.total, orders: month.orders, uncollectedCash: month.uncollectedCash, uncollectedOrders: month.uncollectedOrders, netSales, cod } : null,
      queues: {
        confirm: pendingConfirm,
        shopNew: shopCount("new"),
        shopRejected: shopCount("rejected"),
        shopPreparing: shopCount("accepted") + shopCount("ready"),
        noCourier: openOrders.filter((o) => !o.deliveryCompanyId && ["confirmed", "preparing", "ready_to_ship"].includes(o.status)).length,
      },
      alerts: { open: visibleAlerts.length, urgent: visibleAlerts.filter((a) => a.severity === "urgent").length },
      events: events.map((e) => ({ id: e.id, ref: e.orderId.slice(-8).toUpperCase(), orderId: e.orderId, text: e.notes || e.toStatus, status: e.toStatus, at: e.createdAt.toISOString() })),
      allowed: me.allowed,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
