import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { toNumber } from "@/lib/store-cycle/money";
import { confirmRemittance, createRemittanceDraft, matchRemittanceLines, remittanceTotals, type RemittanceLineInput } from "@/lib/store-cycle/courier-remittance";

export const dynamic = "force-dynamic";

function serialize(row: Record<string, unknown> & { lines?: Array<Record<string, unknown>> }) {
  const num = (v: unknown) => (v === null || v === undefined ? null : toNumber(v as never));
  return {
    ...row,
    grossCollected: num(row.grossCollected),
    totalFees: num(row.totalFees),
    netTransferred: num(row.netTransferred),
    lines: (row.lines ?? []).map((l) => ({
      ...l,
      orderNumber: typeof l.orderId === "string" ? `ORD-${l.orderId.slice(-8).toUpperCase()}` : null,
      collectedAmount: num(l.collectedAmount),
      shippingFee: num(l.shippingFee),
      codFee: num(l.codFee),
      netAmount: num(l.netAmount),
      expectedAmount: num(l.expectedAmount),
    })),
  };
}

export async function GET() {
  const guard = await requireAdminFeature("store-ops-finance");
  if ("error" in guard) return guard.error;
  const rows = await db.courierRemittance.findMany({
    orderBy: { statementDate: "desc" },
    take: 60,
    include: { lines: true, deliveryCompany: { select: { id: true, name: true } } },
  });
  const companies = await db.deliveryCompany.findMany({ where: { deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return NextResponse.json({ remittances: rows.map(serialize), companies });
}

type Body = {
  action?: "preview" | "create" | "confirm" | "delete";
  id?: string;
  deliveryCompanyId?: string;
  reference?: string;
  statementDate?: string;
  transferredAt?: string;
  netTransferred?: number;
  notes?: string;
  lines?: RemittanceLineInput[];
};

/** preview: match a pasted statement without saving · create: save as draft · confirm: lock and apply · delete: drop a draft. */
export async function POST(req: Request) {
  const guard = await requireAdminFeature("store-ops-finance");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Body | null;
  try {
    if (body?.action === "confirm" && body.id) {
      const row = await confirmRemittance(body.id);
      return NextResponse.json({ remittance: row ? serialize(row as never) : null });
    }
    if (body?.action === "delete" && body.id) {
      const removed = await db.courierRemittance.deleteMany({ where: { id: body.id, status: "draft" } });
      if (removed.count !== 1) return NextResponse.json({ error: "الكشف المؤكَّد مايتمسحش" }, { status: 409 });
      return NextResponse.json({ ok: true });
    }
    if (!body?.deliveryCompanyId || !Array.isArray(body.lines)) return NextResponse.json({ error: "اختار شركة الشحن وضيف سطور الكشف" }, { status: 400 });
    if (body.lines.length > 2000) return NextResponse.json({ error: "الكشف كبير جدًا، قسّمه" }, { status: 400 });
    if (body.action === "preview") {
      const lines = await matchRemittanceLines(body.deliveryCompanyId, body.lines);
      return NextResponse.json({ lines, totals: remittanceTotals(lines) });
    }
    const statementDate = body.statementDate ? new Date(body.statementDate) : new Date();
    if (Number.isNaN(statementDate.getTime())) return NextResponse.json({ error: "تاريخ الكشف غير صالح" }, { status: 400 });
    const row = await createRemittanceDraft({
      deliveryCompanyId: body.deliveryCompanyId,
      reference: body.reference,
      statementDate,
      transferredAt: body.transferredAt ? new Date(body.transferredAt) : null,
      netTransferred: body.netTransferred ?? null,
      notes: body.notes,
      lines: body.lines,
      userId: guard.session.user.id,
    });
    return NextResponse.json({ remittance: serialize(row as never) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر حفظ الكشف" }, { status: 400 });
  }
}
