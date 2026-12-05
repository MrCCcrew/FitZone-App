import { settleStoreGiftClaimForOrder } from "@/lib/store-gift-claim-settlement";
import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit-context";

const STATUS_AR: Record<string, string> = {
  pending: "مستني التأكيد", confirmed: "مؤكد", preparing: "بيتجهز", ready_to_ship: "جاهز للشحن",
  shipped_to_courier: "مع شركة الشحن", in_transit: "في الطريق", delivered: "اتسلّم", cancelled: "ملغي", returned: "مرتجع",
};

const VALID_STATUSES = [
  "pending", "confirmed", "preparing", "ready_to_ship",
  "shipped_to_courier", "in_transit", "delivered", "cancelled", "returned",
];

async function checkAdmin() {
  const guard = await requireAdminFeature("orders");
  return "error" in guard
    ? { error: guard.error, userId: null }
    : { error: null, userId: guard.session.user.id };
}

function fmtOrder(o: {
  id: string; userId: string | null; businessUnit: string;
  subtotal: number; discountTotal: number; shippingFee: number; total: number;
  status: string; paymentMethod: string; notes: string | null; adminNotes: string | null;
  recipientName: string | null; recipientPhone: string | null;
  governorate: string | null; city: string | null; address: string | null;
  deliveryOptionId: string | null; deliveryLabel: string | null;
  deliveryCompanyId: string | null; trackingNumber: string | null;
  inventoryDeducted: boolean; cancelledAt: Date | null; deliveredAt: Date | null;
  createdAt: Date; updatedAt: Date;
  isClubPickup: boolean; codStatus: string | null;
  customerLat: number | null; customerLng: number | null;
  staffConfirmedAt: Date | null; staffCallNote: string | null;
  courierAssignedAt: Date | null; courierPickedUpAt: Date | null;
  courierShippingCost: { toString(): string } | null;
  user: { id: string; name: string | null; email: string | null; phone: string | null } | null;
  items: {
    id: string; quantity: number; price: number; costPrice: number | null;
    vatAmount: number; size: string | null; color: string | null;
    product: { id: string; name: string; sku: string | null; images: string | null };
    variant: { id: string; size: string | null; color: string | null; sku: string | null } | null;
  }[];
  deliveryCompany: { id: string; name: string; phone: string | null } | null;
  statusHistory: {
    id: string; fromStatus: string | null; toStatus: string;
    notes: string | null; createdAt: Date;
    performedBy: { id: string; name: string | null } | null;
  }[];
  paymentTransactions: { id: string; status: string; amount: number; paymentMethod: string; paidAt: Date | null }[];
}) {
  return {
    id: o.id,
    userId: o.userId,
    businessUnit: o.businessUnit,
    subtotal: o.subtotal,
    discountTotal: o.discountTotal,
    shippingFee: o.shippingFee,
    total: o.total,
    status: o.status,
    paymentMethod: o.paymentMethod,
    notes: o.notes,
    adminNotes: o.adminNotes,
    recipientName: o.recipientName,
    recipientPhone: o.recipientPhone,
    governorate: o.governorate,
    city: o.city,
    address: o.address,
    deliveryOptionId: o.deliveryOptionId,
    deliveryLabel: o.deliveryLabel,
    deliveryCompanyId: o.deliveryCompanyId,
    trackingNumber: o.trackingNumber,
    inventoryDeducted: o.inventoryDeducted,
    cancelledAt: o.cancelledAt?.toISOString() ?? null,
    deliveredAt: o.deliveredAt?.toISOString() ?? null,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    isClubPickup: o.isClubPickup,
    codStatus: o.codStatus,
    customerLat: o.customerLat,
    customerLng: o.customerLng,
    staffConfirmedAt: o.staffConfirmedAt?.toISOString() ?? null,
    staffCallNote: o.staffCallNote,
    courierAssignedAt: o.courierAssignedAt?.toISOString() ?? null,
    courierPickedUpAt: o.courierPickedUpAt?.toISOString() ?? null,
    courierFee: o.courierShippingCost === null ? null : Number(o.courierShippingCost.toString()),
    customer: o.user,
    items: o.items.map((i) => ({
      id: i.id,
      quantity: i.quantity,
      price: i.price,
      costPrice: i.costPrice,
      vatAmount: i.vatAmount,
      size: i.size,
      color: i.color,
      product: {
        id: i.product.id,
        name: i.product.name,
        sku: i.product.sku,
        image: (() => { try { return (JSON.parse(i.product.images ?? "[]") as string[])[0] ?? null; } catch { return null; } })(),
      },
      variant: i.variant,
    })),
    deliveryCompany: o.deliveryCompany,
    statusHistory: o.statusHistory.map((h) => ({
      id: h.id,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      notes: h.notes,
      createdAt: h.createdAt.toISOString(),
      performedBy: h.performedBy,
    })),
    payment: o.paymentTransactions[0] ?? null,
  };
}

const ORDER_INCLUDE = {
  user: { select: { id: true, name: true, email: true, phone: true } },
  items: {
    include: {
      product: { select: { id: true, name: true, sku: true, images: true } },
      variant: { select: { id: true, size: true, color: true, sku: true } },
    },
  },
  deliveryCompany: { select: { id: true, name: true, phone: true } },
  statusHistory: {
    orderBy: { createdAt: "desc" as const },
    include: { performedBy: { select: { id: true, name: true } } },
  },
  paymentTransactions: {
    select: { id: true, status: true, amount: true, paymentMethod: true, paidAt: true },
    orderBy: { createdAt: "desc" as const },
    take: 1,
  },
} as const;

// GET /api/admin/orders
export async function GET(req: Request) {
  const { error } = await checkAdmin();
  if (error) return error;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const search = searchParams.get("search")?.trim();
  const dateFrom = searchParams.get("dateFrom");
  const dateTo = searchParams.get("dateTo");
  const paymentMethod = searchParams.get("paymentMethod");
  const deliveryCompanyId = searchParams.get("deliveryCompanyId");
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1"));
  const limit = Math.min(100, parseInt(searchParams.get("limit") ?? "50"));
  const single = searchParams.get("id");

  // Single order detail
  if (single) {
    const order = await db.order.findUnique({ where: { id: single }, include: ORDER_INCLUDE });
    if (!order) return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
    return NextResponse.json({ order: fmtOrder(order) });
  }

  const where: Record<string, unknown> = {};
  if (status && status !== "all") where.status = status;
  if (paymentMethod && paymentMethod !== "all") where.paymentMethod = paymentMethod;
  if (deliveryCompanyId && deliveryCompanyId !== "all") where.deliveryCompanyId = deliveryCompanyId;
  if (dateFrom || dateTo) {
    where.createdAt = {
      ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
      ...(dateTo ? { lte: new Date(dateTo + "T23:59:59.999Z") } : {}),
    };
  }
  if (search) {
    where.OR = [
      { id: { contains: search } },
      { recipientPhone: { contains: search } },
      { recipientName: { contains: search } },
      { user: { name: { contains: search } } },
      { user: { phone: { contains: search } } },
    ];
  }

  const [total, orders] = await Promise.all([
    db.order.count({ where }),
    db.order.findMany({
      where,
      include: ORDER_INCLUDE,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  // Stats for today
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const [todayStats, statusCounts] = await Promise.all([
    db.order.aggregate({
      where: { createdAt: { gte: todayStart } },
      _count: { id: true },
      _sum: { total: true },
    }),
    db.order.groupBy({ by: ["status"], _count: { id: true } }),
  ]);

  const countMap: Record<string, number> = {};
  for (const row of statusCounts) countMap[row.status] = row._count.id;

  return NextResponse.json({
    orders: orders.map(fmtOrder),
    pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    stats: {
      todayCount: todayStats._count.id,
      todayRevenue: todayStats._sum.total ?? 0,
      byStatus: countMap,
    },
  });
}

// PATCH /api/admin/orders — update order (status, tracking, notes, delivery company)
export async function PATCH(req: Request) {
  const { error, userId } = await checkAdmin();
  if (error) return error;

  const body = await req.json() as {
    id: string;
    status?: string;
    trackingNumber?: string;
    deliveryCompanyId?: string;
    adminNotes?: string;
    shippingFee?: number;
    staffCallNote?: string;
  };

  if (!body.id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });

  const order = await db.order.findUnique({
    where: { id: body.id },
    include: { items: { include: { product: true, variant: true } } },
  });
  if (!order) return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });

  const updateData: Record<string, unknown> = {};

  // Status change
  if (body.status !== undefined) {
    if (!VALID_STATUSES.includes(body.status)) {
      return NextResponse.json({ error: "حالة غير صالحة" }, { status: 400 });
    }

    const prevStatus = order.status;
    const newStatus = body.status;

    // Only real moves: a delivered order can only be returned, a cancelled one never comes back, etc.
    const { canChangeOrderStatus } = await import("@/lib/store-cycle/dispatch-rules");
    if (!canChangeOrderStatus(prevStatus, newStatus)) {
      return NextResponse.json({ error: `مينفعش الطلب يتنقل من «${STATUS_AR[prevStatus] ?? prevStatus}» لـ «${STATUS_AR[newStatus] ?? newStatus}».` }, { status: 409 });
    }

    // Phase 2C+: Atomic COD/admin sale completion
    // Convert reservation → physical sale using shared atomic logic
    const shouldConvertToSale = ["confirmed", "preparing"].includes(newStatus) && !order.inventoryDeducted;
    const shouldRestore = newStatus === "cancelled" && order.inventoryDeducted;
    const shouldRestoreReturn = newStatus === "returned" && order.inventoryDeducted;

    if (shouldConvertToSale) {
      // Payment method validation: block unpaid online payments
      // Store orders use: "paymob" or "wallet" (online) or "cod" (offline)
      if (["paymob", "wallet"].includes(order.paymentMethod)) {
        const paidTx = await db.paymentTransaction.findFirst({
          where: { orderId: order.id, status: "paid" },
        });

        if (!paidTx) {
          return NextResponse.json({
            error: "لا يمكن تأكيد طلب الدفع الإلكتروني بدون معاملة مدفوعة. استخدم نظام الدفع الإلكتروني.",
          }, { status: 400 });
        }
      }

      // Admin completion only allowed for COD orders
      if (order.paymentMethod !== "cod") {
        return NextResponse.json({
          error: "تأكيد الطلب يدوياً متاح فقط لطلبات الدفع عند الاستلام (COD).",
        }, { status: 400 });
      }

      // Use Phase 2C atomic sale conversion (reuse shared logic)
      const { confirmOrderInventoryAllocationSale } =
        await import("@/lib/order-inventory-allocation-service");

      try {
        // ATOMIC: All operations in ONE transaction
        await db.$transaction(async (tx) => {
          // Race-safe claim: only proceed if not already processed
          const claimed = await tx.order.updateMany({
            where: {
              id: order.id,
              inventoryDeducted: false,
              confirmedAt: null, // Immutable accounting marker - must be unset
              status: { in: ["pending", "confirmed"] }, // Only allow from pre-completion states
            },
            data: { status: newStatus }, // Claim by setting new status
          });

          if (claimed.count === 0) {
            throw new Error("الطلب تم تأكيده مسبقاً أو في حالة غير صالحة للتأكيد");
          }

          // Capture single event timestamp for entire sale
          const saleCompletionTime = new Date();

          // Convert reservation → sale (stock-=qty, reservedStock-=qty, create movements)
          const saleResults =
            await confirmOrderInventoryAllocationSale(
              tx,
              order.id
            );

          try {
            const { postAllocatedSaleJournal } =
              await import("@/lib/accounting-service");

            await postAllocatedSaleJournal(
              tx,
              order.id,
              order.total,
              saleResults,
              order.paymentMethod
            );
          } catch (err) {
            console.error(
              "[GL_ALLOCATED_SALE_JOURNAL]",
              err
            );
          }

          // Final atomic update: mark completion and set timestamp
          await tx.order.update({
            where: { id: order.id },
            data: {
              inventoryDeducted: true,
              confirmedAt: saleCompletionTime,
              status: newStatus,
              // A staff member confirmed this cash-on-delivery order with the customer.
              ...(order.staffConfirmedAt ? {} : { staffConfirmedAt: saleCompletionTime, staffConfirmedByUserId: userId ?? null }),
              ...(body.staffCallNote !== undefined ? { staffCallNote: String(body.staffCallNote ?? "").trim().slice(0, 2000) || null } : {}),
            },
          });

          // Record status history inside same transaction
          await tx.orderStatusHistory.create({
            data: {
              orderId: order.id,
              fromStatus: prevStatus,
              toStatus: newStatus,
              performedByUserId: userId,
            },
          });
        });

        // Confirmed: now the shops that prepare the products get the order.
        {
          const { syncFulfillmentsWithOrderStatus, dispatchAndRingSuppliers } = await import("@/lib/store-cycle/supplier-fulfillment");
          await syncFulfillmentsWithOrderStatus(order.id, newStatus).catch((err) => console.error("[SUPPLIER_FULFILLMENT_SYNC]", err));
          void dispatchAndRingSuppliers(order.id);
          // Offer it to the nearest available courier right away.
          void import("@/lib/store-cycle/courier-dispatch").then((m) => m.sweepDispatch()).catch(() => null);
        }

        // Atomic completion succeeded - return updated order
        const completedOrder = await db.order.findUnique({
          where: { id: order.id },
          include: ORDER_INCLUDE,
        });

        return NextResponse.json({
          order: fmtOrder(completedOrder!)
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "تعذر تأكيد الطلب.";
        return NextResponse.json({ error: message }, { status: 400 });
      }
    }

    if (shouldRestoreReturn) {
      // Pieces already went back to stock through a return request: a full return here would add them twice.
      const partlyRestocked = await db.returnItem.count({ where: { restocked: true, returnRequest: { orderId: order.id } } });
      if (partlyRestocked > 0) {
        return NextResponse.json({ error: "فيه مرتجع جزئي اترجّع للمخزون للطلب ده. كمّلي المرتجع من شاشة المرتجعات." }, { status: 409 });
      }
    }

    if (shouldRestore || shouldRestoreReturn) {
      await db.$transaction(async (tx) => {
        const {
          returnOrderInventoryAllocations,
        } = await import(
          "@/lib/order-inventory-allocation-service"
        );

        const returnResults =
          await returnOrderInventoryAllocations(
            tx,
            order.id
          );

        try {
          const {
            postAllocatedReturnJournal,
          } = await import(
            "@/lib/accounting-service"
          );

          await postAllocatedReturnJournal(
            tx,
            order.id,
            order.total,
            returnResults,
            order.paymentMethod
          );
        } catch (err) {
          console.error(
            "[GL_ALLOCATED_RETURN_JOURNAL]",
            err
          );
        }
      });

      updateData.inventoryDeducted = false;
    }

    updateData.status = newStatus;
    // Do NOT set confirmedAt on generic status change
    // confirmedAt must only be set at atomic inventory sale conversion
    if (newStatus === "cancelled" && !order.cancelledAt) {
      updateData.cancelledAt = new Date(); // Immutable: set once at cancellation
    }
    if (newStatus === "delivered") updateData.deliveredAt = new Date();
    // Cash on delivery: confirming the order means a staff member called the customer.
    if (order.paymentMethod === "cod" && prevStatus === "pending" && ["confirmed", "preparing"].includes(newStatus) && !order.staffConfirmedAt) {
      updateData.staffConfirmedAt = new Date();
      updateData.staffConfirmedByUserId = userId ?? null;
    }
    // Our own courier left the shop with the order.
    if (newStatus === "in_transit" && order.courierAssignedAt && !order.courierPickedUpAt) updateData.courierPickedUpAt = new Date();
    if ((newStatus === "shipped_to_courier" || newStatus === "in_transit") && !order.shippedAt) updateData.shippedAt = new Date();
    // Cash on delivery: once delivered, the cash is with the courier (or already at the club for pickup).
    if (order.paymentMethod === "cod") {
      if (newStatus === "delivered" && (!order.codStatus || order.codStatus === "pending")) {
        updateData.codStatus = order.isClubPickup ? "remitted" : "collected";
        updateData.codCollectedAmount = order.total;
        updateData.codCollectedAt = new Date();
      } else if (newStatus === "cancelled" && order.codStatus === "pending") {
        updateData.codStatus = "cancelled";
      }
    }

    // Record status history
    await db.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: prevStatus,
        toStatus: newStatus,
        performedByUserId: userId,
      },
    });
  }

  if (body.trackingNumber !== undefined) updateData.trackingNumber = body.trackingNumber || null;
  if (body.deliveryCompanyId !== undefined) updateData.deliveryCompanyId = body.deliveryCompanyId || null;
  if (body.adminNotes !== undefined) updateData.adminNotes = body.adminNotes || null;
  if (body.staffCallNote !== undefined) updateData.staffCallNote = String(body.staffCallNote ?? "").trim().slice(0, 2000) || null;
  if (body.shippingFee !== undefined) {
    updateData.shippingFee = body.shippingFee;
    updateData.total = order.subtotal - order.discountTotal + body.shippingFee;
  }

  const updated = await db.order.update({
    where: { id: body.id },
    data: updateData,
    include: ORDER_INCLUDE,
  });

  if (body.status !== undefined) {
    const { syncFulfillmentsWithOrderStatus, dispatchAndRingSuppliers } = await import("@/lib/store-cycle/supplier-fulfillment");
    await syncFulfillmentsWithOrderStatus(body.id, body.status).catch((err) => console.error("[SUPPLIER_FULFILLMENT_SYNC]", err));
    if (["confirmed", "preparing"].includes(body.status)) void dispatchAndRingSuppliers(body.id);
    if (body.status === "cancelled" && order.status !== "cancelled") {
      // Courier told, points back, money marked to refund, customer notified.
      const { afterOrderCancelled } = await import("@/lib/store-cycle/order-cancel");
      await afterOrderCancelled(body.id, userId);
    }
    if (["delivered", "returned"].includes(body.status)) {
      const { resolveStaffAlerts } = await import("@/lib/store-cycle/staff-alerts");
      await resolveStaffAlerts({ orderId: body.id }, userId);
    }
  }

  void logAudit({
    action: "update_order",
    targetType: "Order",
    targetId: body.id,
    details: { status: body.status, tracking: body.trackingNumber },
  });

  // A store gift waiting for this order is paid when it is delivered, cancelled if the order is cancelled.
  if (body.status !== undefined) void settleStoreGiftClaimForOrder(body.id);

  return NextResponse.json({ order: fmtOrder(updated) });
}

export async function DELETE(req: Request) {
  const { error } = await checkAdmin();
  if (error) return error;
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });
  // "Delete" is a cancellation: same path as any cancel, so stock, accounting, shops, courier and refund all follow.
  return PATCH(new Request(req.url, { method: "PATCH", headers: req.headers, body: JSON.stringify({ id, status: "cancelled" }) }));
}
