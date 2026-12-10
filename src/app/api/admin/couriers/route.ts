import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { logAudit } from "@/lib/audit-context";
import {
  COURIER_STATUSES,
  COURIER_VEHICLES,
  INTERNAL_COURIER_TYPE,
  courierCashPositions,
  getCourierSettings,
  normalizeCourierPhone,
  normalizeDialPhone,
  normalizeNationalId,
  saveCourierSettings,
} from "@/lib/store-cycle/couriers";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function view(
  c: {
    id: string; deliveryCompanyId: string; name: string; phone: string; nationalIdNumber: string | null;
    address: string | null; vehicle: string | null; idFrontKey: string | null; idBackKey: string | null;
    status: string; declarationSignedAt: Date | null; cashLimit: unknown; notes: string | null; createdAt: Date;
    isOnline: boolean; lastSeenAt: Date | null; photoUrl: string | null;
  },
  position?: { cashInHand: number; carrying: number; openOrders: number },
) {
  return {
    id: c.id,
    deliveryCompanyId: c.deliveryCompanyId,
    name: c.name,
    phone: c.phone,
    nationalIdNumber: c.nationalIdNumber,
    address: c.address,
    vehicle: c.vehicle,
    hasIdFront: Boolean(c.idFrontKey),
    hasIdBack: Boolean(c.idBackKey),
    photoUrl: c.photoUrl,
    status: c.status,
    declarationSignedAt: c.declarationSignedAt?.toISOString() ?? null,
    cashLimit: Number(c.cashLimit ?? 0),
    notes: c.notes,
    createdAt: c.createdAt.toISOString(),
    // "Available" only counts while his app checked in during the last 3 minutes.
    online: c.isOnline && Boolean(c.lastSeenAt && Date.now() - c.lastSeenAt.getTime() < 3 * 60 * 1000),
    lastSeenAt: c.lastSeenAt?.toISOString() ?? null,
    cashInHand: position?.cashInHand ?? 0,
    carrying: position?.carrying ?? 0,
    openOrders: position?.openOrders ?? 0,
  };
}

export async function GET() {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const [couriers, settings, options] = await Promise.all([
    db.courier.findMany({ orderBy: [{ status: "asc" }, { name: "asc" }] }),
    getCourierSettings(),
    db.deliveryOption.findMany({ where: { type: "courier", area: { not: null } }, select: { area: true, isActive: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  const positions = await courierCashPositions(couriers.map((c) => c.deliveryCompanyId));
  // The delivery areas customers pick at checkout (each can have its own courier fee).
  const areas = Array.from(new Set(options.map((o) => (o.area ?? "").trim().replace(/\s+/g, " ")).filter(Boolean)));
  return NextResponse.json(
    { couriers: couriers.map((c) => view(c, positions.get(c.deliveryCompanyId))), settings, areas },
    { headers: NO_STORE },
  );
}

type Body = {
  id?: string;
  name?: string;
  phone?: string;
  nationalIdNumber?: string;
  address?: string;
  vehicle?: string;
  status?: string;
  cashLimit?: number | string;
  notes?: string;
  declarationSigned?: boolean;
  signOut?: boolean;
  removePhoto?: boolean;
  settings?: { feePerDelivery?: number; defaultCashLimit?: number; adminPhone?: string; areaFees?: Array<{ area: string; fee: number }> };
};

const clean = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Body | null;
  if (!body) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });

  // Settings only
  if (body.settings) {
    if (typeof body.settings.adminPhone === "string" && body.settings.adminPhone.trim() && !normalizeDialPhone(body.settings.adminPhone)) {
      return NextResponse.json({ error: "رقم الإدارة غير صحيح (أرقام بس، من 8 لـ 15 رقم)." }, { status: 400 });
    }
    const settings = await saveCourierSettings(body.settings);
    void logAudit({ action: "update_courier_settings", targetType: "SiteContent", targetId: "courier_settings", details: settings }).catch(() => null);
    return NextResponse.json({ settings }, { headers: NO_STORE });
  }

  const name = clean(body.name, 120);
  const phone = normalizeCourierPhone(body.phone);
  if (!name) return NextResponse.json({ error: "اكتب اسم المندوب." }, { status: 400 });
  if (!phone) return NextResponse.json({ error: "رقم الموبايل لازم يكون رقم مصري صحيح (01xxxxxxxxx)." }, { status: 400 });
  const nationalId = body.nationalIdNumber ? normalizeNationalId(body.nationalIdNumber) : null;
  if (body.nationalIdNumber && !nationalId) return NextResponse.json({ error: "الرقم القومي لازم يكون 14 رقم." }, { status: 400 });
  const vehicle = COURIER_VEHICLES.includes(body.vehicle as (typeof COURIER_VEHICLES)[number]) ? body.vehicle! : null;
  if (await db.courier.findUnique({ where: { phone }, select: { id: true } })) {
    return NextResponse.json({ error: "فيه مندوب متسجل بنفس الرقم." }, { status: 409 });
  }
  const settings = await getCourierSettings();

  const courier = await db.$transaction(async (tx) => {
    const company = await tx.deliveryCompany.create({
      data: {
        name: `مندوب: ${name}`,
        type: INTERNAL_COURIER_TYPE,
        phone,
        contactPerson: name,
        defaultFee: settings.feePerDelivery,
        supportsCOD: true,
        collectsPayment: true,
        isActive: false, // becomes active with the courier
      },
      select: { id: true },
    });
    return tx.courier.create({
      data: {
        deliveryCompanyId: company.id,
        name,
        phone,
        nationalIdNumber: nationalId,
        address: clean(body.address, 500) || null,
        vehicle,
        cashLimit: settings.defaultCashLimit,
        notes: clean(body.notes, 1000) || null,
      },
    });
  });
  void logAudit({ action: "create_courier", targetType: "Courier", targetId: courier.id, details: { name } }).catch(() => null);
  return NextResponse.json({ courier: view(courier) }, { headers: NO_STORE });
}

export async function PATCH(req: Request) {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as Body | null;
  if (!body?.id) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  const courier = await db.courier.findUnique({ where: { id: body.id } });
  if (!courier) return NextResponse.json({ error: "المندوب مش موجود." }, { status: 404 });

  const data: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = clean(body.name, 120);
    if (!name) return NextResponse.json({ error: "اكتب اسم المندوب." }, { status: 400 });
    data.name = name;
  }
  if (body.phone !== undefined) {
    const phone = normalizeCourierPhone(body.phone);
    if (!phone) return NextResponse.json({ error: "رقم الموبايل لازم يكون رقم مصري صحيح (01xxxxxxxxx)." }, { status: 400 });
    if (phone !== courier.phone && (await db.courier.findUnique({ where: { phone }, select: { id: true } }))) {
      return NextResponse.json({ error: "فيه مندوب متسجل بنفس الرقم." }, { status: 409 });
    }
    data.phone = phone;
  }
  if (body.nationalIdNumber !== undefined) {
    if (!body.nationalIdNumber) data.nationalIdNumber = null;
    else {
      const nationalId = normalizeNationalId(body.nationalIdNumber);
      if (!nationalId) return NextResponse.json({ error: "الرقم القومي لازم يكون 14 رقم." }, { status: 400 });
      data.nationalIdNumber = nationalId;
    }
  }
  if (body.address !== undefined) data.address = clean(body.address, 500) || null;
  // Sign him out of the courier app on every phone.
  if (body.signOut) {
    data.sessionVersion = { increment: 1 };
    data.isOnline = false;
  }
  // The photo he uploaded from the app (he can upload another one).
  if (body.removePhoto) data.photoUrl = null;
  if (body.notes !== undefined) data.notes = clean(body.notes, 1000) || null;
  if (body.vehicle !== undefined) data.vehicle = COURIER_VEHICLES.includes(body.vehicle as (typeof COURIER_VEHICLES)[number]) ? body.vehicle : null;
  if (body.cashLimit !== undefined) {
    const limit = Number(body.cashLimit);
    if (!Number.isFinite(limit) || limit < 0 || limit > 1_000_000) return NextResponse.json({ error: "حد الكاش غير صحيح." }, { status: 400 });
    data.cashLimit = Math.round(limit * 100) / 100;
  }
  if (body.declarationSigned !== undefined) {
    if (body.declarationSigned) {
      const missing = [
        !(data.nationalIdNumber ?? courier.nationalIdNumber) && "الرقم القومي",
        !courier.idFrontKey && "صورة البطاقة (وش)",
        !courier.idBackKey && "صورة البطاقة (ضهر)",
      ].filter(Boolean);
      if (missing.length) return NextResponse.json({ error: `كمّل الأول: ${missing.join("، ")}.` }, { status: 400 });
      data.declarationSignedAt = courier.declarationSignedAt ?? new Date();
      data.declarationSignedByUserId = courier.declarationSignedAt ? courier.declarationSignedByUserId : guard.session.user.id;
    } else {
      data.declarationSignedAt = null;
      data.declarationSignedByUserId = null;
    }
  }
  if (body.status !== undefined) {
    if (!COURIER_STATUSES.includes(body.status as (typeof COURIER_STATUSES)[number])) {
      return NextResponse.json({ error: "حالة غير صالحة." }, { status: 400 });
    }
    const signed = data.declarationSignedAt !== undefined ? data.declarationSignedAt : courier.declarationSignedAt;
    if (body.status === "active" && !signed) {
      return NextResponse.json({ error: "مايتفعّلش غير بعد ما يوقّع الإقرار في الشركة." }, { status: 400 });
    }
    data.status = body.status;
    if (body.status !== "active") data.isOnline = false;
  }

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.courier.update({ where: { id: courier.id }, data });
    await tx.deliveryCompany.update({
      where: { id: courier.deliveryCompanyId },
      data: {
        name: `مندوب: ${row.name}`,
        phone: row.phone,
        contactPerson: row.name,
        isActive: row.status === "active",
      },
    });
    return row;
  });
  void logAudit({
    action: "update_courier",
    targetType: "Courier",
    targetId: courier.id,
    details: { fields: Object.keys(data).filter((k) => k !== "nationalIdNumber") },
  }).catch(() => null);
  const positions = await courierCashPositions([updated.deliveryCompanyId]);
  return NextResponse.json({ courier: view(updated, positions.get(updated.deliveryCompanyId)) }, { headers: NO_STORE });
}
