/**
 * R19 D136 isolated offer routing.
 *
 * Pure intent routing; intentionally independent from Prisma,
 * catalog tools, authenticated sessions, and customer memory.
 *
 * A recognized offer intent is sufficient even when the customer
 * does not repeat the word "offer" in a follow-up.
 */
export function shouldUseCoachOfferReply(
  intent: string,
  message: string,
): boolean {
  return intent === "offer_lookup" ||
    /عرض|عروض|offer|discount|خصم/i.test(message);
}