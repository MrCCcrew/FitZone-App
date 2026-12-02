import { db } from "@/lib/db";
import { getStoreCampaignSettings } from "@/lib/store-gift-campaign-settings";
import { settleStoreGiftClaimAtomic } from "@/lib/store-gift-reward-service";

/** Orders that will never be completed: their waiting gift is cancelled. */
const DEAD_ORDER_STATUSES = new Set(["cancelled", "returned", "refunded", "rejected", "failed"]);

/**
 * When does a waiting gift become due?
 * - "Order must be completed" on (default): when the order is delivered.
 * - Off: when the sale is confirmed (paid online, or a cash order confirmed by staff).
 */
export function storeGiftOrderOutcome(
  order: { status: string; confirmedAt: Date | null } | null,
  requireCompletedStoreOrder: boolean,
): "pay" | "cancel" | "wait" {
  if (!order) return "cancel";
  if (DEAD_ORDER_STATUSES.has(order.status)) return "cancel";
  if (requireCompletedStoreOrder) return order.status === "delivered" ? "pay" : "wait";
  return order.confirmedAt || order.status === "delivered" ? "pay" : "wait";
}

/**
 * A discount / free shipping / free product used on an order that was then cancelled
 * goes back to the customer, to be used on her next order.
 */
async function giveBackUsedGift(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { status: true } });
  if (!order || !DEAD_ORDER_STATUSES.has(order.status)) return 0;
  const back = await db.storeGiftCampaignClaim.updateMany({
    where: { campaignKey: `used:${orderId}`, status: "claimed" },
    data: { status: "earned", claimedAt: null, campaignKey: "default" },
  });
  return back.count;
}

/** Settles the waiting gift of one order, if it has one. Never throws. */
export async function settleStoreGiftClaimForOrder(orderId: string) {
  try {
    await giveBackUsedGift(orderId);
    const claim = await db.storeGiftCampaignClaim.findFirst({
      where: { storeOrderId: orderId, status: "pending" },
      select: { id: true },
    });
    if (!claim) return "none";
    const settings = await getStoreCampaignSettings();
    const order = await db.order.findUnique({ where: { id: orderId }, select: { status: true, confirmedAt: true } });
    const outcome = storeGiftOrderOutcome(order, settings.requireCompletedStoreOrder);
    if (outcome === "wait") return "wait";
    return await settleStoreGiftClaimAtomic(claim.id, outcome);
  } catch (err) {
    console.error("[STORE_GIFT_SETTLE_ORDER]", err);
    return "error";
  }
}

/** Cron: settles every waiting gift whose order is now done or dead. */
export async function settlePendingStoreGiftClaims(limit = 200) {
  const result = { paid: 0, earned: 0, cancelled: 0, waiting: 0, givenBack: 0, errors: 0 };
  const used = await db.storeGiftCampaignClaim.findMany({
    where: { status: "claimed", campaignKey: { startsWith: "used:" }, claimedAt: { gte: new Date(Date.now() - 60 * 864e5) } },
    select: { campaignKey: true },
    orderBy: { claimedAt: "desc" },
    take: limit,
  });
  for (const u of used) {
    try { result.givenBack += await giveBackUsedGift(u.campaignKey.slice(5)); } catch (err) { result.errors += 1; console.error("[STORE_GIFT_GIVE_BACK]", err); }
  }
  const claims = await db.storeGiftCampaignClaim.findMany({
    where: { status: "pending" },
    select: { id: true, storeOrder: { select: { status: true, confirmedAt: true } } },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  if (claims.length === 0) return result;
  const settings = await getStoreCampaignSettings();
  for (const c of claims) {
    const outcome = storeGiftOrderOutcome(c.storeOrder, settings.requireCompletedStoreOrder);
    if (outcome === "wait") { result.waiting += 1; continue; }
    try {
      const r = await settleStoreGiftClaimAtomic(c.id, outcome);
      if (r === "paid") result.paid += 1;
      else if (r === "earned") result.earned += 1;
      else if (r === "cancelled") result.cancelled += 1;
    } catch (err) {
      result.errors += 1;
      console.error("[STORE_GIFT_SETTLE_CRON]", c.id, err);
    }
  }
  return result;
}
