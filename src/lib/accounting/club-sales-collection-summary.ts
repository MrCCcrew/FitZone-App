export type ClubSalesCollectionInput = {
  membershipRevenue: number;
  bookingRevenue: number;
  offerBoxCollected: number;
  /** Friends-offer shares paid (each friend pays herself) — money in, even before the group completes. */
  friendOfferCollected?: number;
};

/**
 * Operational club sales/collection indicator, NOT GL revenue
 * or confirmed net cash across the entire website.
 *
 * Offer Box is counted once from verified collection,
 * never again from redemption/activation journals.
 */
export function calculateClubSalesAndOfferCollections(
  input: ClubSalesCollectionInput,
): number {
  const values = [
    input.membershipRevenue,
    input.bookingRevenue,
    input.offerBoxCollected,
    input.friendOfferCollected ?? 0,
  ];

  if (values.some((value) => !Number.isFinite(value))) {
    throw new Error("CLUB_SALES_COLLECTION_INVALID_AMOUNT");
  }

  return Math.round(
    (values.reduce((sum, value) => sum + value, 0) +
      Number.EPSILON) * 100,
  ) / 100;
}