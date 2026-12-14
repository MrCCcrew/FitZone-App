import { db } from "@/lib/db";

/**
 * Offer Box on a custom plan (عرض تخصيص, e.g. the birth-year offer).
 *
 * The Offer Box system works on Offer records, so a custom plan's Box is carried by one hidden
 * Offer with a fixed id ("planbox_" + plan id). It is never active (so no public list, AI coach
 * answer or home card ever shows it); checkout accepts it only while its Box switch is on and it
 * points at its own plan. The admin turns it on, and sets the optional extra discount, from the
 * plan's card; the customer buys it from the plan's card.
 */
export const PLAN_BOX_PREFIX = "planbox_";

/** Far future: the carrier never expires by date; the admin switch is what opens or closes it. */
export const PLAN_BOX_EXPIRES_AT = new Date("2099-12-31T21:59:59.000Z");

export function planBoxOfferId(planId: string): string {
  return `${PLAN_BOX_PREFIX}${planId}`;
}

export function isPlanBoxOfferId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(PLAN_BOX_PREFIX);
}

/** True only for the carrier of exactly this plan. */
export function isPlanBoxCarrier(offer: { id: string; membershipId: string | null }): boolean {
  return Boolean(offer.membershipId) && offer.id === planBoxOfferId(offer.membershipId!);
}

/** Prisma filter that leaves the carriers out of an admin list of offers. */
export const NOT_PLAN_BOX_OFFER = { NOT: { id: { startsWith: PLAN_BOX_PREFIX } } } as const;

export type PlanBoxInfo = {
  offerId: string;
  /** Extra discount (%) applied on her price inside the Box; 0 = none. */
  discount: number;
  applyDiscount: boolean;
};

type OfferReader = {
  offer: {
    findMany: (args: {
      where: Record<string, unknown>;
      select: Record<string, boolean>;
    }) => Promise<Array<{ id: string; membershipId: string | null; discount: number; offerBoxApplyDiscount: boolean }>>;
  };
};

/** The custom plans whose Box is switched on, by plan id. */
export async function readPlanBoxes(client: OfferReader = db as unknown as OfferReader): Promise<Map<string, PlanBoxInfo>> {
  const rows = await client.offer.findMany({
    where: { id: { startsWith: PLAN_BOX_PREFIX }, offerBoxEnabled: true },
    select: { id: true, membershipId: true, discount: true, offerBoxApplyDiscount: true },
  });
  const map = new Map<string, PlanBoxInfo>();
  for (const row of rows) {
    if (!isPlanBoxCarrier(row)) continue;
    const applyDiscount = row.offerBoxApplyDiscount === true && row.discount > 0;
    map.set(row.membershipId!, { offerId: row.id, discount: applyDiscount ? row.discount : 0, applyDiscount });
  }
  return map;
}

/** Checks the admin's extra discount: 0 (none) up to 90%. */
export function normalizePlanBoxDiscount(value: unknown): number | null {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0 || n > 90) return null;
  return Math.round(n * 100) / 100;
}
