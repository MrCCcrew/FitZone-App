import { db } from "@/lib/db";
import type { RewardPoolItem, StoreFreeGiftsGameSettings } from "@/lib/store-free-gifts-game-settings";

/**
 * The free gifts game is ONE play: the customer chooses the wheel OR the cards.
 * Whatever she wins is saved on the session (spinReward* fields, for both games),
 * extra gift slots are added at once, and the session moves straight to picking gifts (step 3).
 * A second play on the same session is refused.
 */

export const FALLBACK_POOL: RewardPoolItem[] = [
  { id: "f1", labelAr: "هدية زيادة", labelEn: "Extra Gift", type: "free_product", icon: "🎁", value: 1, weight: 30, active: true },
  { id: "f2", labelAr: "50 فيتزونة", labelEn: "50 Points", type: "points", icon: "⭐", value: 50, weight: 25, active: true },
  { id: "f3", labelAr: "شحن مجاني", labelEn: "Free Shipping", type: "free_shipping", icon: "🚚", value: 0, weight: 20, active: true },
  { id: "f4", labelAr: "خصم 10%", labelEn: "10% Off", type: "discount", icon: "🏷️", value: 10, weight: 15, active: true },
  { id: "f5", labelAr: "100 فيتزونة", labelEn: "100 Points", type: "points", icon: "🏆", value: 100, weight: 10, active: true },
];

/** Rewards that can be won right now (same list the wheel shows). */
export function playablePool(settings: StoreFreeGiftsGameSettings): RewardPoolItem[] {
  const pool = settings.rewardsPool.filter(
    (r) => r.active && r.type !== "custom_gift" && (settings.allowBonusChest || r.type !== "bonus_chest"),
  );
  return (pool.length > 0 ? pool : FALLBACK_POOL).slice(0, 8);
}

export function pickByWeight(pool: RewardPoolItem[]): { item: RewardPoolItem; index: number } {
  const total = pool.reduce((s, r) => s + Math.max(0, r.weight), 0);
  let rand = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    rand -= Math.max(0, pool[i].weight);
    if (rand <= 0) return { item: pool[i], index: i };
  }
  return { item: pool[pool.length - 1], index: pool.length - 1 };
}

/** Extra products she can pick because of what she won. */
export function extraSlotsFor(item: RewardPoolItem): number {
  if (item.type === "free_product" || item.type === "bonus_chest") return Math.max(1, Math.round(Number(item.value) || 1));
  return 0;
}

type CardData = { type: string; icon?: string; value: number; labelAr: string; labelEn?: string; revealed: boolean };

/**
 * Saves the one play of a session. Returns null if the session already played
 * (or is not active), so the caller answers "already played".
 */
export async function savePlay(
  sessionId: string,
  item: RewardPoolItem,
  extra: { slotIndex?: number; cards?: CardData[] },
): Promise<{ giftSlotsCount: number } | null> {
  const dbx = db as unknown as {
    storeFreeGiftsSession: {
      updateMany: (a: unknown) => Promise<{ count: number }>;
      findUnique: (a: unknown) => Promise<{ giftSlotsCount: number } | null>;
    };
  };
  const done = await dbx.storeFreeGiftsSession.updateMany({
    where: { id: sessionId, status: "active", spinsDone: 0, cardsDone: 0 },
    data: {
      ...(extra.cards ? { cardsDone: 1, cardsData: JSON.stringify(extra.cards) } : { spinsDone: 1 }),
      spinRewardType: item.type,
      spinRewardValue: item.value,
      spinSlotIndex: extra.slotIndex ?? null,
      spinLabelAr: item.labelAr,
      giftSlotsCount: { increment: extraSlotsFor(item) },
      step: 3,
    },
  });
  if (done.count === 0) return null;
  const after = await dbx.storeFreeGiftsSession.findUnique({ where: { id: sessionId }, select: { giftSlotsCount: true } });
  return { giftSlotsCount: after?.giftSlotsCount ?? 0 };
}
