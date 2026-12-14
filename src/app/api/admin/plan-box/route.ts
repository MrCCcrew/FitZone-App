import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit-context";
import {
  PLAN_BOX_EXPIRES_AT,
  PLAN_BOX_PREFIX,
  isPlanBoxCarrier,
  normalizePlanBoxDiscount,
  planBoxOfferId,
} from "@/lib/offer-box/plan-box";

export const dynamic = "force-dynamic";

/** Box settings of every custom plan: { [planId]: { enabled, extraDiscountPct } }. */
export async function GET() {
  const guard = await requireAdminFeature("memberships");
  if ("error" in guard) return guard.error;

  const rows = await db.offer.findMany({
    where: { id: { startsWith: PLAN_BOX_PREFIX } },
    select: { id: true, membershipId: true, discount: true, offerBoxEnabled: true, offerBoxApplyDiscount: true, offerBoxReservedCount: true, currentSubscribers: true },
  });
  const boxes: Record<string, { enabled: boolean; extraDiscountPct: number; sold: number; pending: number }> = {};
  for (const row of rows) {
    if (!isPlanBoxCarrier(row)) continue;
    boxes[row.membershipId!] = {
      enabled: row.offerBoxEnabled === true,
      extraDiscountPct: row.offerBoxApplyDiscount ? row.discount : 0,
      sold: row.currentSubscribers,
      pending: row.offerBoxReservedCount,
    };
  }
  return NextResponse.json({ boxes });
}

/** Turn a custom plan's Box on/off and set its optional extra discount (%). */
export async function PUT(req: Request) {
  const guard = await requireAdminFeature("memberships");
  if ("error" in guard) return guard.error;

  const body = (await req.json().catch(() => ({}))) as { planId?: unknown; enabled?: unknown; extraDiscountPct?: unknown };
  const planId = typeof body.planId === "string" ? body.planId.trim() : "";
  const enabled = body.enabled === true;
  const pct = normalizePlanBoxDiscount(body.extraDiscountPct);
  if (!planId) return NextResponse.json({ error: "الاشتراك مش محدد." }, { status: 400 });
  if (pct === null) return NextResponse.json({ error: "الخصم الإضافي لازم يكون من 0 لـ 90%." }, { status: 400 });

  const plan = await db.membership.findUnique({ where: { id: planId }, select: { id: true, kind: true, name: true, nameEn: true, image: true } });
  if (!plan || plan.kind !== "custom") {
    return NextResponse.json({ error: "صندوق العروض هنا متاح لعروض التخصيص بس." }, { status: 400 });
  }

  const id = planBoxOfferId(plan.id);
  const data = {
    title: plan.name,
    titleEn: plan.nameEn || null,
    appliesTo: plan.name,
    type: "percentage",
    discount: pct,
    offerBoxEnabled: enabled,
    offerBoxApplyDiscount: pct > 0,
    membershipId: plan.id,
    image: plan.image ?? null,
    // Never listed anywhere: the plan's own card sells it.
    isActive: false,
    showOnHome: false,
    expiresAt: PLAN_BOX_EXPIRES_AT,
  };
  await db.offer.upsert({ where: { id }, create: { id, ...data }, update: data });

  void logAudit({
    action: enabled ? "enable_plan_offer_box" : "disable_plan_offer_box",
    targetType: "membership",
    targetId: plan.id,
    details: { extraDiscountPct: pct },
  });
  return NextResponse.json({ ok: true, enabled, extraDiscountPct: pct });
}
