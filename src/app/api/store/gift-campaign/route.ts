import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import { db } from "@/lib/db";
import { getStoreCampaignSettings } from "@/lib/store-gift-campaign-settings";

export const dynamic = "force-dynamic";

/** A discount / free shipping / free product she earned and has not used yet (used on her next store order). */
async function readyRewardFor(userId: string | null) {
  if (!userId) return null;
  const claim = await db.storeGiftCampaignClaim.findFirst({
    where: { userId, status: "earned", rewardType: { in: ["discount", "free_shipping", "free_product"] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, rewardType: true, rewardValue: true, rewardProductId: true },
  }).catch(() => null);
  if (!claim) return null;
  let product: { id: string; name: string; image: string | null; vatEnabled: boolean } | null = null;
  if (claim.rewardType === "free_product" && claim.rewardProductId) {
    const p = await db.product.findFirst({
      where: { id: claim.rewardProductId, isActive: true, deletedAt: null, stock: { gt: 0 } },
      select: { id: true, name: true, images: true, vatEnabled: true },
    }).catch(() => null);
    if (!p) return null; // product gone or out of stock: nothing to add yet
    let image: string | null = null;
    try { const imgs = JSON.parse(String(p.images ?? "[]")); image = Array.isArray(imgs) ? imgs[0] ?? null : null; } catch { image = null; }
    product = { id: p.id, name: p.name, image, vatEnabled: Boolean(p.vatEnabled) };
  }
  return { type: claim.rewardType, discountAmount: claim.rewardType === "discount" ? Number(claim.rewardValue ?? 0) : 0, product };
}

export async function GET() {
  const settings = await getStoreCampaignSettings();
  const currentUser = await getCurrentAppUser();
  const userId = currentUser?.id ?? null;
  // Shown even after the campaign ended: she already earned it.
  const readyReward = await readyRewardFor(userId);

  // Campaign not active — return nothing so UI shows no banner
  if (!settings.isActive) {
    return NextResponse.json({ active: false, readyReward }, { headers: { "Cache-Control": "no-store" } });
  }

  // Check date range
  const now = new Date();
  if (settings.startsAt && new Date(settings.startsAt) > now) {
    return NextResponse.json({ active: false, readyReward });
  }
  if (settings.endsAt && new Date(settings.endsAt) < now) {
    return NextResponse.json({ active: false, readyReward });
  }

  let referralProgress = 0;
  let alreadyClaimed = false;
  let referralCode: string | null = null;

  if (userId) {
    try {
      // Check if user already claimed max times
      const claimCount = await (db as any).storeGiftCampaignClaim.count({
        where: { userId, status: { in: ["pending", "earned", "claimed"] } },
      });
      alreadyClaimed = claimCount >= settings.maxClaimsPerUser;
    } catch {
      // Table may not exist yet — treat as not claimed
      alreadyClaimed = false;
    }

    try {
      // Get referral progress (how many of their referrals have placed a store order)
      const referral = await db.referral.findUnique({
        where: { userId },
        select: { code: true, usages: { select: { referredUserId: true } } },
      });

      if (referral) {
        referralCode = referral.code;
        if (referral.usages.length > 0) {
          const referredIds = referral.usages.map((u) => u.referredUserId);
          const referredWithOrders = await db.order.groupBy({
            by: ["userId"],
            where: {
              userId: { in: referredIds },
              businessUnit: "store",
              status: { in: ["confirmed", "preparing", "ready_to_ship", "shipped_to_courier", "in_transit", "delivered"] },
            },
          });
          referralProgress = referredWithOrders.length;
        }
      }
    } catch {
      // Referral data unavailable — show campaign without referral progress
    }
  }

  return NextResponse.json({
    active: true,
    settings: {
      titleAr: settings.campaignTitleAr,
      titleEn: settings.campaignTitleEn,
      subtitleAr: settings.campaignSubtitleAr,
      subtitleEn: settings.campaignSubtitleEn,
      minSubtotal: settings.minStoreCartSubtotal,
      requiredReferrals: settings.requiredStoreReferralCount,
      rewardType: settings.rewardType,
      rewardWalletAmount: settings.rewardWalletAmount,
      rewardPoints: settings.rewardPoints,
      discountAmount: settings.discountAmount,
      endsAt: settings.endsAt,
    },
    referralProgress,
    referralCode,
    alreadyClaimed,
    readyReward,
    authenticated: !!userId,
  });
}
