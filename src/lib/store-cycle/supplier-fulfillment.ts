import { db } from "@/lib/db";
import { round2, toNumber } from "@/lib/store-cycle/money";

/**
 * Shop fulfilments: the part of a customer order that a shop (supplier with the portal on) prepares.
 * One row per order and shop, created once the order is real (cash on delivery placed, or online
 * payment confirmed). Creating them never touches the order, stock or accounting.
 */

export type FulfillmentStatus =
  | "new"
  | "accepted"
  | "rejected"
  | "ready"
  | "handed_over"
  | "delivered"
  | "cancelled"
  | "returned";

/** Statuses a shop can move its own fulfilment to, from the portal. */
const SHOP_TRANSITIONS: Record<string, FulfillmentStatus[]> = {
  new: ["accepted", "rejected"],
  accepted: ["ready", "rejected"],
  ready: ["handed_over"],
};

export function canShopMove(from: string, to: string): boolean {
  return (SHOP_TRANSITIONS[from] ?? []).includes(to as FulfillmentStatus);
}

type SupplierTerms = {
  settlementMode: string;
  commissionRate: number | null;
  commissionType: string | null;
};

/** What the shop gets for one unit sold at `unitPrice`. */
export function unitSupplierAmount(
  terms: SupplierTerms,
  unitPrice: number,
  costPrice: number | null | undefined,
): { amount: number; commission: number } {
  if (terms.settlementMode === "commission") {
    const rate = Number(terms.commissionRate ?? 0);
    const commission =
      terms.commissionType === "fixed" ? Math.min(unitPrice, Math.max(0, rate)) : unitPrice * Math.max(0, Math.min(100, rate)) / 100;
    return { amount: round2(unitPrice - commission), commission: round2(commission) };
  }
  const cost = Math.max(0, Number(costPrice ?? 0));
  return { amount: round2(cost), commission: round2(unitPrice - cost) };
}

/**
 * Creates the shop fulfilments of an order (idempotent: a second call adds nothing).
 * Returns the ids of fulfilments created by this call, so the caller can ring the shops.
 */
export async function dispatchSupplierFulfillments(orderId: string): Promise<string[]> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      paymentMethod: true,
      items: {
        select: {
          id: true,
          productId: true,
          quantity: true,
          price: true,
          costPrice: true,
          product: {
            select: {
              costPrice: true,
              supplier: {
                select: {
                  id: true,
                  isActive: true,
                  portalEnabled: true,
                  fulfillmentMode: true,
                  settlementMode: true,
                  commissionRate: true,
                  commissionType: true,
                  deletedAt: true,
                },
              },
            },
          },
        },
      },
      supplierFulfillments: { select: { supplierId: true } },
      // Lines the gym covers from its own stock don't go to the shop.
      inventoryAllocations: { where: { status: { in: ["reserved", "sold"] } }, select: { orderItemId: true, quantity: true } },
    },
  });
  if (!order || order.status === "cancelled") return [];
  // Cash on delivery: the shop only sees the order after a staff member confirmed it with the customer.
  if (order.paymentMethod === "cod" && order.status === "pending") return [];

  const existing = new Set(order.supplierFulfillments.map((f: { supplierId: string }) => f.supplierId));
  type Item = (typeof order.items)[number];
  const bySupplier = new Map<string, { supplier: NonNullable<Item["product"]["supplier"]>; items: Item[] }>();
  const fromGym = new Map<string, number>();
  for (const a of order.inventoryAllocations) fromGym.set(a.orderItemId, (fromGym.get(a.orderItemId) ?? 0) + a.quantity);
  for (const item of order.items) {
    const supplier = item.product?.supplier;
    if (!supplier || !supplier.portalEnabled || !supplier.isActive || supplier.deletedAt) continue;
    if (existing.has(supplier.id)) continue;
    if ((fromGym.get(item.id) ?? 0) >= item.quantity) continue; // the gym sends it from its own stock
    const group = bySupplier.get(supplier.id) ?? { supplier, items: [] };
    group.items.push(item);
    bySupplier.set(supplier.id, group);
  }

  const created: string[] = [];
  for (const { supplier, items } of bySupplier.values()) {
    const terms = {
      settlementMode: supplier.settlementMode,
      commissionRate: supplier.commissionRate,
      commissionType: supplier.commissionType,
    };
    let salesTotal = 0;
    let supplierTotal = 0;
    let commissionTotal = 0;
    const lines = items.map((item: Item) => {
      const unitPrice = Number(item.price);
      const { amount, commission } = unitSupplierAmount(terms, unitPrice, item.costPrice ?? item.product.costPrice);
      salesTotal += unitPrice * item.quantity;
      supplierTotal += amount * item.quantity;
      commissionTotal += commission * item.quantity;
      return {
        orderItemId: item.id,
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: round2(unitPrice),
        unitSupplierAmount: amount,
      };
    });
    try {
      const row = await db.supplierFulfillment.create({
        data: {
          orderId: order.id,
          supplierId: supplier.id,
          mode: supplier.fulfillmentMode === "ship_direct" || supplier.fulfillmentMode === "courier_pickup" ? supplier.fulfillmentMode : "via_club",
          settlementMode: supplier.settlementMode === "commission" ? "commission" : "cost_price",
          salesTotal: round2(salesTotal),
          supplierTotal: round2(supplierTotal),
          commissionTotal: round2(commissionTotal),
          lines: { create: lines },
        },
        select: { id: true },
      });
      created.push(row.id);
    } catch (error) {
      // Another request created it at the same moment (unique orderId + supplierId): nothing to do.
      if ((error as { code?: string })?.code !== "P2002") throw error;
    }
  }
  return created;
}

/** Dispatch and ring, never throwing: called after an order is committed, where nothing may fail. */
export async function dispatchAndRingSuppliers(orderId: string): Promise<void> {
  try {
    const created = await dispatchSupplierFulfillments(orderId);
    if (created.length === 0) return;
    const { ringSuppliersForFulfillments } = await import("@/lib/store-cycle/supplier-ring");
    await ringSuppliersForFulfillments(created);
  } catch (error) {
    console.error("[SUPPLIER_FULFILLMENT_DISPATCH]", { orderId, error: error instanceof Error ? error.message : String(error) });
  }
}

/** Keeps shop fulfilments in step when the admin moves the order itself. */
export async function syncFulfillmentsWithOrderStatus(orderId: string, orderStatus: string): Promise<void> {
  const now = new Date();
  if (orderStatus === "cancelled") {
    await db.supplierFulfillment.updateMany({
      // A refused part is closed too: the whole order is off.
      where: { orderId, status: { notIn: ["delivered", "returned", "cancelled"] } },
      data: { status: "cancelled", cancelledAt: now },
    });
  } else if (orderStatus === "delivered") {
    await db.supplierFulfillment.updateMany({
      where: { orderId, status: { notIn: ["rejected", "cancelled", "returned", "delivered"] } },
      data: { status: "delivered", deliveredAt: now },
    });
  } else if (orderStatus === "returned") {
    await db.supplierFulfillment.updateMany({
      where: { orderId, status: { in: ["delivered", "handed_over", "ready", "accepted"] } },
      data: { status: "returned" },
    });
  } else if (orderStatus === "shipped_to_courier" || orderStatus === "in_transit") {
    await db.supplierFulfillment.updateMany({
      where: { orderId, status: { in: ["accepted", "ready"] } },
      data: { status: "handed_over", handedOverAt: now },
    });
  }
}

/** Shop-side view of a fulfilment: the customer's address only when the shop ships it itself. */
export function shopView(row: {
  id: string;
  status: string;
  mode: string;
  settlementMode: string;
  salesTotal: unknown;
  supplierTotal: unknown;
  commissionTotal: unknown;
  rejectReason: string | null;
  supplierNote: string | null;
  acknowledgedAt: Date | null;
  acceptedAt: Date | null;
  readyAt: Date | null;
  handedOverAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  order: {
    id: string;
    status: string;
    paymentMethod: string;
    total: number;
    recipientName: string | null;
    recipientPhone: string | null;
    governorate: string | null;
    city: string | null;
    address: string | null;
    notes: string | null;
    trackingNumber: string | null;
    deliveryCompany: { name: string } | null;
    orderType?: string | null;
    scheduledFor?: Date | null;
  };
  lines: Array<{
    id: string;
    quantity: number;
    unitPrice: unknown;
    unitSupplierAmount: unknown;
    returnedQuantity: number;
    orderItem: { size: string | null; color: string | null };
    product: { id: string; name: string; images: string | null; supplierSku: string | null };
  }>;
}) {
  const direct = row.mode === "ship_direct";
  return {
    id: row.id,
    orderNumber: `ORD-${row.order.id.slice(-8).toUpperCase()}`,
    status: row.status,
    mode: row.mode,
    settlementMode: row.settlementMode,
    supplierTotal: toNumber(row.supplierTotal as never),
    salesTotal: toNumber(row.salesTotal as never),
    rejectReason: row.rejectReason,
    supplierNote: row.supplierNote,
    acknowledgedAt: row.acknowledgedAt,
    acceptedAt: row.acceptedAt,
    readyAt: row.readyAt,
    handedOverAt: row.handedOverAt,
    deliveredAt: row.deliveredAt,
    cancelledAt: row.cancelledAt,
    createdAt: row.createdAt,
    orderStatus: row.order.status,
    // Restaurant orders: instant (deliver within the set minutes) or a pre-order for a time.
    orderType: row.order.orderType ?? null,
    scheduledFor: row.order.scheduledFor ?? null,
    // When the shop ships itself it needs the address and how much cash to collect.
    delivery: direct
      ? {
          recipientName: row.order.recipientName,
          recipientPhone: row.order.recipientPhone,
          governorate: row.order.governorate,
          city: row.order.city,
          address: row.order.address,
          notes: row.order.notes,
          collectOnDelivery: row.order.paymentMethod === "cod" ? row.order.total : 0,
          courier: row.order.deliveryCompany?.name ?? null,
          trackingNumber: row.order.trackingNumber,
        }
      : null,
    lines: row.lines.map((line) => ({
      id: line.id,
      productId: line.product.id,
      name: line.product.name,
      sku: line.product.supplierSku,
      image: firstImage(line.product.images),
      quantity: line.quantity,
      returnedQuantity: line.returnedQuantity,
      size: line.orderItem.size,
      color: line.orderItem.color,
      unitSupplierAmount: toNumber(line.unitSupplierAmount as never),
    })),
  };
}

function firstImage(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) && typeof list[0] === "string" ? list[0] : null;
  } catch {
    return raw.startsWith("http") || raw.startsWith("/") ? raw : null;
  }
}

export const SHOP_FULFILLMENT_INCLUDE = {
  order: {
    select: {
      id: true,
      status: true,
      paymentMethod: true,
      total: true,
      recipientName: true,
      recipientPhone: true,
      governorate: true,
      city: true,
      address: true,
      notes: true,
      trackingNumber: true,
      deliveryCompany: { select: { name: true } },
      orderType: true,
      scheduledFor: true,
    },
  },
  lines: {
    select: {
      id: true,
      quantity: true,
      unitPrice: true,
      unitSupplierAmount: true,
      returnedQuantity: true,
      orderItem: { select: { size: true, color: true } },
      product: { select: { id: true, name: true, images: true, supplierSku: true } },
    },
  },
} as const;

/**
 * A shop refused its part: nothing moves until the office decides. Offers waiting in couriers' apps are
 * withdrawn, a courier already on his way is told to wait, and the office is alerted (store-ops + orders).
 */
export async function afterShopRejected(fulfillmentId: string, by: "shop" | "admin") {
  try {
    const { db } = await import("@/lib/db");
    const f = await db.supplierFulfillment.findUnique({
      where: { id: fulfillmentId },
      select: { id: true, orderId: true, rejectReason: true, supplier: { select: { name: true } }, order: { select: { status: true, deliveryCompanyId: true, courierPickedUpAt: true, total: true } } },
    });
    if (!f) return;
    const { orderRef, raiseStaffAlert } = await import("@/lib/store-cycle/staff-alerts");
    await db.courierOffer.updateMany({ where: { orderId: f.orderId, status: "offered" }, data: { status: "cancelled" } });
    await db.orderStatusHistory.create({
      data: { orderId: f.orderId, fromStatus: f.order.status, toStatus: f.order.status, notes: `🚫 ${f.supplier.name} رفض نصيبه${f.rejectReason ? `: ${f.rejectReason}` : ""}` },
    });
    if (f.order.deliveryCompanyId && !f.order.courierPickedUpAt) {
      const courier = await db.courier.findUnique({ where: { deliveryCompanyId: f.order.deliveryCompanyId }, select: { id: true } });
      if (courier) {
        const { notifyCourier } = await import("@/lib/store-cycle/courier-dispatch");
        void notifyCourier(courier.id, "⏸️ الطلب اتوقف", `${orderRef(f.orderId)}: المحل رفض. ماتروحش لحد ما الإدارة تكلمك.`, { type: "paused", orderId: f.orderId });
      }
    }
    await raiseStaffAlert({
      kind: "shop_rejected",
      features: ["store-ops", "orders"],
      severity: "urgent",
      title: `🚫 ${f.supplier.name} رفض ${orderRef(f.orderId)}`,
      body: `${f.rejectReason ? `السبب: ${f.rejectReason}. ` : ""}الطلب واقف. من «طلبات المحلات»: أكّد نيابة عن المحل لو اتحلت، أو الغي نصيبه، أو الغي الطلب كله وبلّغ العميلة.`,
      orderId: f.orderId,
      dedupeKey: `shop_rejected:${f.id}:${Date.now()}`,
      url: "/admin?section=store-ops&tab=orders",
    });
    void by;
  } catch (error) {
    console.error("[SHOP_REJECTED_FOLLOWUP]", error instanceof Error ? error.message : "unknown");
  }
}

/** The shop answered / the office re-opened: close shop alerts of the order and let dispatch run. */
export async function afterShopMoved(orderId: string) {
  try {
    const { db } = await import("@/lib/db");
    const rows = await db.supplierFulfillment.findMany({ where: { orderId }, select: { status: true } });
    const { resolveStaffAlerts } = await import("@/lib/store-cycle/staff-alerts");
    if (!rows.some((r) => r.status === "new")) await resolveStaffAlerts({ orderId, kinds: ["shop_late"] });
    if (!rows.some((r) => r.status === "rejected")) await resolveStaffAlerts({ orderId, kinds: ["shop_rejected", "shop_missing"] });
    const { sweepDispatch } = await import("@/lib/store-cycle/courier-dispatch");
    void sweepDispatch();
  } catch (error) {
    console.error("[SHOP_MOVED_FOLLOWUP]", error instanceof Error ? error.message : "unknown");
  }
}
