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

/** Settles the waiting gift of one order, if it has one. Never throws. */
export async function settleStoreGiftClaimForOrder(orderId: string) {
  try {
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
  const result = { paid: 0, earned: 0, cancelled: 0, waiting: 0, errors: 0 };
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
