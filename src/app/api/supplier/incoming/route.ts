import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSupplierPortal } from "@/lib/store-cycle/supplier-session";
import { SUPPLIER_ORDER_RING_MS } from "@/lib/store-cycle/supplier-ring";

export const dynamic = "force-dynamic";

/** New orders that should ring right now on the shop's open portal pages. */
export async function GET() {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const since = new Date(Date.now() - SUPPLIER_ORDER_RING_MS);
  const rows = await db.supplierFulfillment.findMany({
    where: { supplierId: guard.ctx.supplier.id, status: "new", acknowledgedAt: null, createdAt: { gte: since } },
    orderBy: { createdAt: "asc" },
    take: 10,
    select: { id: true, createdAt: true, order: { select: { id: true } }, lines: { select: { quantity: true } } },
  });
  return NextResponse.json({
    calls: rows.map((row: { id: string; createdAt: Date; order: { id: string }; lines: Array<{ quantity: number }> }) => ({
      id: row.id,
      orderNumber: `ORD-${row.order.id.slice(-8).toUpperCase()}`,
      pieces: row.lines.reduce((sum, line) => sum + line.quantity, 0),
      requestedAt: row.createdAt,
    })),
  });
}

/** Stop ringing for one order (the shop saw it). */
export async function POST(req: Request) {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { id?: string } | null;
  if (!body?.id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });
  await db.supplierFulfillment.updateMany({
    where: { id: body.id, supplierId: guard.ctx.supplier.id, acknowledgedAt: null },
    data: { acknowledgedAt: new Date() },
  });
  return NextResponse.json({ ok: true });
}
