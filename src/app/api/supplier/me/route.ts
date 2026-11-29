import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSupplierPortal } from "@/lib/store-cycle/supplier-session";
import { toNumber } from "@/lib/store-cycle/money";

export const dynamic = "force-dynamic";

/** The shop's own summary for the portal home. */
export async function GET() {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const { supplier } = guard.ctx;

  const [open, waiting, products, pendingProducts, unsettled] = await Promise.all([
    db.supplierFulfillment.count({ where: { supplierId: supplier.id, status: { in: ["new", "accepted", "ready"] } } }),
    db.supplierFulfillment.count({ where: { supplierId: supplier.id, status: "new" } }),
    db.product.count({ where: { supplierId: supplier.id, deletedAt: null } }),
    db.product.count({ where: { supplierId: supplier.id, deletedAt: null, approvalStatus: "pending" } }),
    db.supplierFulfillment.aggregate({
      where: { supplierId: supplier.id, status: "delivered", settlementId: null },
      _sum: { supplierTotal: true },
    }),
  ]);

  return NextResponse.json({
    supplier,
    counts: { open, waiting, products, pendingProducts },
    unsettledDue: toNumber(unsettled._sum.supplierTotal),
  });
}
