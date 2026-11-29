import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSupplierPortal } from "@/lib/store-cycle/supplier-session";
import { toNumber } from "@/lib/store-cycle/money";

export const dynamic = "force-dynamic";

/** The shop's issued statements (drafts stay internal until the admin issues them). */
export async function GET() {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const rows = await db.supplierSettlement.findMany({
    where: { supplierId: guard.ctx.supplier.id, status: { in: ["issued", "paid"] } },
    orderBy: { periodTo: "desc" },
    take: 50,
  });
  return NextResponse.json({
    statements: rows.map((row: Record<string, unknown> & { id: string }) => ({
      id: row.id,
      number: row.number,
      periodFrom: row.periodFrom,
      periodTo: row.periodTo,
      status: row.status,
      salesTotal: toNumber(row.salesTotal as never),
      supplierDue: toNumber(row.supplierDue as never),
      returnsDeduction: toNumber(row.returnsDeduction as never),
      adjustments: toNumber(row.adjustments as never),
      netPayable: toNumber(row.netPayable as never),
      paidAmount: toNumber(row.paidAmount as never),
      paidAt: row.paidAt,
      paymentReference: row.paymentReference,
    })),
  });
}
