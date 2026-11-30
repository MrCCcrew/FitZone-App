import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { toNumber } from "@/lib/store-cycle/money";
import { createSettlement, moveSettlement, previewSettlement } from "@/lib/store-cycle/supplier-settlement";

export const dynamic = "force-dynamic";

const MONEY = ["salesTotal", "supplierDue", "commissionTotal", "returnsDeduction", "adjustments", "netPayable", "paidAmount"] as const;

export async function GET(req: Request) {
  const guard = await requireAdminFeature("store-ops-finance");
  if ("error" in guard) return guard.error;
  const supplierId = new URL(req.url).searchParams.get("supplierId");
  const [rows, shops] = await Promise.all([
    db.supplierSettlement.findMany({
      where: supplierId ? { supplierId } : {},
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { supplier: { select: { id: true, name: true } }, _count: { select: { fulfillments: true } } },
    }),
    // Shop names for the "new statement" picker (finance staff may not hold the shops permission).
    db.supplier.findMany({ where: { portalEnabled: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return NextResponse.json({
    shops,
    settlements: rows.map((row: (typeof rows)[number]) => {
      const out: Record<string, unknown> = { ...row, orders: row._count.fulfillments };
      for (const key of MONEY) out[key] = toNumber(row[key]);
      return out;
    }),
  });
}

function day(value: unknown, endOfDay = false) {
  const d = new Date(String(value ?? ""));
  if (Number.isNaN(d.getTime())) return null;
  if (endOfDay) d.setHours(23, 59, 59, 999);
  else d.setHours(0, 0, 0, 0);
  return d;
}

/** action preview | create | issue | pay | void */
export async function POST(req: Request) {
  const guard = await requireAdminFeature("store-ops-finance");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    id?: string;
    supplierId?: string;
    from?: string;
    to?: string;
    adjustments?: number;
    notes?: string;
    amount?: number;
    reference?: string;
  } | null;
  try {
    if (body?.action === "issue" || body?.action === "pay" || body?.action === "void") {
      if (!body.id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });
      const row = await moveSettlement(body.id, body.action, { amount: body.amount, reference: body.reference });
      return NextResponse.json({ ok: true, status: row.status });
    }
    const from = day(body?.from);
    const to = day(body?.to, true);
    if (!body?.supplierId || !from || !to || from > to) return NextResponse.json({ error: "اختار المحل والفترة" }, { status: 400 });
    if (body.action === "preview") return NextResponse.json({ preview: await previewSettlement(body.supplierId, from, to) });
    const row = await createSettlement({
      supplierId: body.supplierId,
      periodFrom: from,
      periodTo: to,
      adjustments: body.adjustments,
      notes: body.notes,
      userId: guard.session.user.id,
    });
    return NextResponse.json({ ok: true, id: row.id, number: row.number });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر تنفيذ العملية" }, { status: 400 });
  }
}
