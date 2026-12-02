import { NextResponse } from "next/server";
import { getStoreCampaignSettings, type StoreGiftCampaignSettings } from "@/lib/store-gift-campaign-settings";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";

const SECTION = "store_gift_campaign_settings";

export async function GET() {
  const auth = await requireAdminFeature("store-campaigns");
  if ("error" in auth) return auth.error;
  const settings = await getStoreCampaignSettings();

  const byStatus = await db.storeGiftCampaignClaim.groupBy({ by: ["status"], _count: { _all: true } });
  const count = (st: string) => byStatus.find((x) => x.status === st)?._count._all ?? 0;
  const paid = await db.storeGiftCampaignClaim.groupBy({
    by: ["rewardType"],
    where: { status: "claimed" },
    _sum: { rewardValue: true },
  });
  const sum = (t: string) => Number(paid.find((x) => x.rewardType === t)?._sum.rewardValue ?? 0);
  const totalClaims = byStatus.reduce((n, x) => n + x._count._all, 0);

  return NextResponse.json({
    settings,
    stats: {
      totalClaims,
      earnedClaims: count("earned") + count("claimed"),
      pending: count("pending"),
      earned: count("earned"),
      claimed: count("claimed"),
      cancelled: count("cancelled"),
      walletGiven: sum("wallet"),
      pointsGiven: sum("points"),
    },
  });
}

export async function PUT(req: Request) {
  const auth = await requireAdminFeature("store-campaigns");
  if ("error" in auth) return auth.error;

  try {
    const body = (await req.json().catch(() => null)) as Partial<StoreGiftCampaignSettings> | null;
    if (!body || typeof body !== "object") return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    const current = await getStoreCampaignSettings();
    const num = (v: unknown, min: number, max: number, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };
    const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
    const text = (v: unknown, fallback: string) => (typeof v === "string" ? v.trim().slice(0, 120) : fallback);
    const when = (v: unknown, fallback: string | null) => {
      if (v === null || v === "") return null;
      if (typeof v !== "string") return fallback;
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? fallback : d.toISOString();
    };
    const TYPES = ["free_product", "wallet", "points", "free_shipping", "discount"] as const;
    const rewardType = TYPES.includes(body.rewardType as (typeof TYPES)[number])
      ? (body.rewardType as StoreGiftCampaignSettings["rewardType"])
      : current.rewardType;
    const active = bool(body.isActive, current.isActive);
    const merged: StoreGiftCampaignSettings = {
      ...current,
      isActive: active,
      campaignEnabled: active, // one switch: the two flags never disagree
      campaignTitleAr: text(body.campaignTitleAr, current.campaignTitleAr),
      campaignTitleEn: text(body.campaignTitleEn, current.campaignTitleEn),
      campaignSubtitleAr: text(body.campaignSubtitleAr, current.campaignSubtitleAr),
      campaignSubtitleEn: text(body.campaignSubtitleEn, current.campaignSubtitleEn),
      minStoreCartSubtotal: num(body.minStoreCartSubtotal, 0, 1000000, current.minStoreCartSubtotal),
      requiredStoreReferralCount: Math.round(num(body.requiredStoreReferralCount, 0, 100, current.requiredStoreReferralCount)),
      rewardType,
      rewardProductId: body.rewardProductId === null ? null : typeof body.rewardProductId === "string" ? body.rewardProductId.slice(0, 64) : current.rewardProductId,
      rewardWalletAmount: num(body.rewardWalletAmount, 0, 100000, current.rewardWalletAmount),
      rewardPoints: Math.round(num(body.rewardPoints, 0, 1000000, current.rewardPoints)),
      discountAmount: num(body.discountAmount, 0, 100000, current.discountAmount),
      startsAt: when(body.startsAt, current.startsAt),
      endsAt: when(body.endsAt, current.endsAt),
      maxClaimsPerUser: Math.round(num(body.maxClaimsPerUser, 1, 100, current.maxClaimsPerUser)),
      onlyForNewStoreCustomers: bool(body.onlyForNewStoreCustomers, current.onlyForNewStoreCustomers),
      requireCompletedStoreOrder: bool(body.requireCompletedStoreOrder, current.requireCompletedStoreOrder),
      requireSuccessfulReferralSignup: bool(body.requireSuccessfulReferralSignup, current.requireSuccessfulReferralSignup),
      requireReferralFirstStoreOrder: bool(body.requireReferralFirstStoreOrder, current.requireReferralFirstStoreOrder),
    };
    if (merged.startsAt && merged.endsAt && new Date(merged.endsAt) <= new Date(merged.startsAt)) {
      return NextResponse.json({ error: "تاريخ النهاية لازم يكون بعد تاريخ البداية." }, { status: 400 });
    }
    if (merged.isActive) {
      const v = merged.rewardType === "wallet" ? merged.rewardWalletAmount
        : merged.rewardType === "points" ? merged.rewardPoints
        : merged.rewardType === "discount" ? merged.discountAmount : 1;
      if (!(v > 0)) return NextResponse.json({ error: "قيمة الهدية لازم تكون أكبر من صفر قبل تشغيل الحملة." }, { status: 400 });
      if (merged.rewardType === "free_product" && !merged.rewardProductId) {
        return NextResponse.json({ error: "اختار المنتج المجاني قبل تشغيل الحملة." }, { status: 400 });
      }
    }

    await db.siteContent.upsert({
      where: { section: SECTION },
      create: { section: SECTION, content: JSON.stringify(merged) },
      update: { content: JSON.stringify(merged) },
    });

    return NextResponse.json({ success: true, settings: merged });
  } catch (err) {
    console.error("[ADMIN_STORE_GIFT_CAMPAIGN_PUT]", err);
    return NextResponse.json({ error: "تعذر حفظ إعدادات الحملة." }, { status: 500 });
  }
}
