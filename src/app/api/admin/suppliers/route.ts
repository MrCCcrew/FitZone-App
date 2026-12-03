import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit-context";

async function checkAdmin() {
  const guard = await requireAdminFeature("inventory");
  return "error" in guard
    ? { error: guard.error, userId: null }
    : { error: null, userId: guard.session.user.id };
}

function fmt(s: {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  commissionRate: number | null;
  commissionType: string | null;
  deletedAt: Date | null;
  code: string | null;
  defaultPaymentTerms: string | null;
  creditDays: number | null;
  creditLimit: unknown;
  supportsConsignment: boolean;
  supportsPrivateLabel: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count?: { products: number; receipts: number };
}) {
  return {
    id: s.id,
    name: s.name,
    phone: s.phone,
    address: s.address,
    notes: s.notes,
    isActive: s.isActive,
    commissionRate: s.commissionRate,
    commissionType: s.commissionType,
    code: s.code,
    defaultPaymentTerms: s.defaultPaymentTerms,
    creditDays: s.creditDays,
    creditLimit: s.creditLimit == null ? null : Number(s.creditLimit),
    supportsConsignment: s.supportsConsignment,
    supportsPrivateLabel: s.supportsPrivateLabel,
    deletedAt: s.deletedAt?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    productsCount: s._count?.products ?? 0,
    receiptsCount: s._count?.receipts ?? 0,
  };
}

// GET /api/admin/suppliers
export async function GET(req: Request) {
  const { error } = await checkAdmin();
  if (error) return error;

  const { searchParams } = new URL(req.url);
  const includeDeleted = searchParams.get("includeDeleted") === "true";

  const suppliers = await db.supplier.findMany({
    where: includeDeleted ? {} : { deletedAt: null },
    include: { _count: { select: { products: true, receipts: true } } },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ suppliers: suppliers.map(fmt) });
}

// POST /api/admin/suppliers — create or update
export async function POST(req: Request) {
  const { error } = await checkAdmin();
  if (error) return error;

  const body = (await req.json()) as {
    id?: string;
    name: string;
    phone?: string;
    address?: string;
    notes?: string;
    isActive?: boolean;
    commissionRate?: number;
    commissionType?: string;
    code?: string;
    defaultPaymentTerms?: string;
    creditDays?: number;
    creditLimit?: number;
    supportsConsignment?: boolean;
    supportsPrivateLabel?: boolean;
  };

  if (!body.name?.trim()) {
    return NextResponse.json({ error: "اسم المورد مطلوب" }, { status: 400 });
  }

  const allowedPaymentTerms = new Set(["cash", "credit", "mixed"]);

  if (
    body.defaultPaymentTerms != null &&
    body.defaultPaymentTerms.trim() !== "" &&
    !allowedPaymentTerms.has(body.defaultPaymentTerms.trim().toLowerCase())
  ) {
    return NextResponse.json(
      { error: "شروط السداد يجب أن تكون cash أو credit أو mixed" },
      { status: 400 },
    );
  }

  if (
    body.creditDays != null &&
    (!Number.isFinite(Number(body.creditDays)) ||
      Number(body.creditDays) < 0 ||
      !Number.isInteger(Number(body.creditDays)))
  ) {
    return NextResponse.json(
      { error: "عدد أيام الائتمان يجب أن يكون رقمًا صحيحًا غير سالب" },
      { status: 400 },
    );
  }

  if (
    body.creditLimit != null &&
    (!Number.isFinite(Number(body.creditLimit)) || Number(body.creditLimit) < 0)
  ) {
    return NextResponse.json(
      { error: "حد الائتمان يجب أن يكون رقمًا غير سالب" },
      { status: 400 },
    );
  }

  const data = {
    name: body.name.trim(),
    phone: body.phone?.trim() ?? null,
    address: body.address?.trim() ?? null,
    notes: body.notes?.trim() ?? null,
    isActive: body.isActive ?? true,
    commissionRate: body.commissionRate ?? null,
    commissionType: body.commissionType ?? null,
    code: body.code?.trim() || null,
    defaultPaymentTerms: body.defaultPaymentTerms?.trim().toLowerCase() || null,
    creditDays: body.creditDays == null ? null : Number(body.creditDays),
    creditLimit: body.creditLimit == null ? null : Number(body.creditLimit),
    supportsConsignment: body.supportsConsignment ?? false,
    supportsPrivateLabel: body.supportsPrivateLabel ?? false,
  };

  let supplier;
  if (body.id) {
    // The store-ops shop settings live on the same row: never leave a commission shop
    // without a commission (its next orders would pay the shop the full price).
    const existing = await db.supplier.findUnique({ where: { id: body.id }, select: { settlementMode: true, commissionRate: true, commissionType: true } });
    if (existing?.settlementMode === "commission") {
      if (!(Number(data.commissionRate) > 0)) {
        return NextResponse.json(
          { error: "المورد ده حسابه في عمليات المتجر «سعر البيع ناقص عمولة» — اكتب العمولة، أو غيّر حساب المحل من عمليات المتجر الأول." },
          { status: 400 },
        );
      }
      if (!data.commissionType) data.commissionType = existing.commissionType ?? "percentage";
    }
    supplier = await db.supplier.update({
      where: { id: body.id },
      data,
      include: { _count: { select: { products: true, receipts: true } } },
    });
    await logAudit({
      action: "update_supplier",
      targetType: "Supplier",
      targetId: supplier.id,
    });
  } else {
    supplier = await db.supplier.create({
      data,
      include: { _count: { select: { products: true, receipts: true } } },
    });
    await logAudit({
      action: "create_supplier",
      targetType: "Supplier",
      targetId: supplier.id,
    });
  }

  return NextResponse.json({ supplier: fmt(supplier) });
}

// DELETE /api/admin/suppliers?id=xxx — soft delete
export async function DELETE(req: Request) {
  const { error } = await checkAdmin();
  if (error) return error;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });

  const supplier = await db.supplier.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          purchaseInvoices: true,
          payments: true,
        },
      },
    },
  });

  if (!supplier) {
    return NextResponse.json({ error: "المورد غير موجود" }, { status: 404 });
  }

  if (supplier._count.purchaseInvoices > 0 || supplier._count.payments > 0) {
    return NextResponse.json(
      {
        error:
          "لا يمكن حذف المورد لوجود مستندات مالية مرتبطة به. يمكن إلغاء تنشيطه بدلًا من ذلك.",
      },
      { status: 400 },
    );
  }

  await db.$transaction(async (tx) => {
    await tx.product.updateMany({
      where: { supplierId: id },
      data: { supplierId: null },
    });

    await tx.supplier.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        isActive: false,
        portalEnabled: false,
      },
    });
    // Its shop-portal logins stop with it.
    await tx.user.updateMany({ where: { supplierId: id, role: "supplier" }, data: { isActive: false } });
  });

  await logAudit({
    action: "delete_supplier",
    targetType: "Supplier",
    targetId: id,
  });
  return NextResponse.json({ ok: true });
}

// PATCH /api/admin/suppliers — toggle active
export async function PATCH(req: Request) {
  const { error } = await checkAdmin();
  if (error) return error;

  const body = (await req.json()) as { id: string; isActive: boolean };
  if (!body.id)
    return NextResponse.json({ error: "id مطلوب" }, { status: 400 });

  const supplier = await db.supplier.update({
    where: { id: body.id },
    data: { isActive: body.isActive },
    include: { _count: { select: { products: true, receipts: true } } },
  });

  await logAudit({
    action: body.isActive ? "activate_supplier" : "deactivate_supplier",
    targetType: "Supplier",
    targetId: body.id,
  });
  return NextResponse.json({ supplier: fmt(supplier) });
}
