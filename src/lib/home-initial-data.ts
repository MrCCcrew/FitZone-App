import { syncLaunchBanner } from "@/lib/launch-banner";
import { parseCustomTiers, type CustomTier } from "@/lib/custom-plan-terms";
import { db } from "@/lib/db";
import { readPlanBoxes, type PlanBoxInfo } from "@/lib/offer-box/plan-box";
import { visibleClassScheduleWhere } from "@/lib/public-catalog";

export type InitialHomeData = {
  memberships: Array<{
    offerBox: PlanBoxInfo | null;
    id: string;
    name: string;
    price: number;
    priceBefore: number | null;
    priceAfter: number | null;
    image: string | null;
    durationDays: number;
    cycle: string | null;
    sessionsCount: number | null;
    features: string[];
    walletBonus: number;
    gift: string | null;
    subtitle: string | null;
    kind: string;
    isFeatured: boolean;
    goalIds: string[];
    minMonths: number | null;
    maxMonths: number | null;
    discountPct: number | null;
    customTiers: CustomTier[];
    priceMode: "fixed" | "birth_year";
    birthYearDivisor: number | null;
    programKey: string | null;
    programLevelFrom: number | null;
    programLevelTo: number | null;
    showOnHome: boolean;
  }>;
  offers: Array<{
    id: string;
    title: string;
    type: "percentage" | "fixed" | "special";
    discount: number;
    specialPrice: number | null;
    priceBefore: number | null;
    description: string;
    appliesTo: string;
    membershipId: string | null;
    image: string | null;
    showOnHome: boolean;
    showMaxSubscribers: boolean;
    showCurrentSubscribers: boolean;
    maxSubscribers: number | null;
    currentSubscribers: number;
    expiresAt: string;
    durationDays: number | null;
    sessionsCount: number | null;
    features: string[];
  }>;
  hero: Record<string, unknown> | null;
  announcements: string[];
  storeEnabled?: boolean;
  /** Names for the home class ribbon, same list /api/public gives (so the page doesn't jump when it loads). */
  classNames?: string[];
};

const parseArray = (value: string | null) => {
  try {
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
};

export async function getInitialHomeData(): Promise<InitialHomeData> {
  await syncLaunchBanner().catch(() => null);
  const [memberships, offers, siteContent, classes, planBoxes] = await Promise.all([
    db.membership.findMany({
      where: { isActive: true, programHidden: false },
      include: { goals: { select: { goalId: true } } },
      orderBy: [{ sortOrder: "asc" }, { price: "asc" }],
    }),
    db.offer.findMany({
      where: { isActive: true },
      orderBy: { expiresAt: "asc" },
    }),
    db.siteContent.findMany({ where: { section: { in: ["hero", "announcements", "store_settings"] } }, select: { section: true, content: true } }),
    db.class.findMany({ where: visibleClassScheduleWhere(new Date()), select: { name: true }, orderBy: { name: "asc" } }).catch(() => []),
    readPlanBoxes().catch(() => new Map<string, PlanBoxInfo>()),
  ]);

  const heroRecord = siteContent.find((record) => record.section === "hero");
  const announcementsRecord = siteContent.find((record) => record.section === "announcements");
  let hero: Record<string, unknown> | null = null;
  let announcements: string[] = [];
  try {
    const parsed = heroRecord ? JSON.parse(heroRecord.content) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) hero = parsed as Record<string, unknown>;
  } catch { /* neutral client placeholder */ }
  try {
    const parsed = announcementsRecord ? JSON.parse(announcementsRecord.content) : [];
    announcements = Array.isArray(parsed) ? parsed.filter((item): item is { text?: unknown; active?: unknown } => Boolean(item && typeof item === "object"))
      .filter((item) => item.active === true && typeof item.text === "string")
      .map((item) => item.text as string) : [];
  } catch { /* neutral client placeholder */ }

  // Same rule as /api/public: the store is on unless the admin turned it off.
  const storeRecord = siteContent.find((record) => record.section === "store_settings");
  let storeEnabled = true;
  try {
    const parsed = storeRecord ? JSON.parse(storeRecord.content) : null;
    if (parsed && typeof parsed === "object" && (parsed as { enabled?: unknown }).enabled === false) storeEnabled = false;
  } catch { /* keep default */ }

  return {
    hero,
    announcements,
    storeEnabled,
    classNames: Array.from(new Set(classes.map((gymClass) => gymClass.name).filter(Boolean))).slice(0, 12),
    memberships: memberships.filter((membership) => membership.kind !== "trial").map((membership) => ({
      offerBox: membership.kind === "custom" ? planBoxes.get(membership.id) ?? null : null,
      id: membership.id,
      name: membership.name,
      price: membership.price,
      priceBefore: membership.priceBefore ?? null,
      priceAfter: membership.priceAfter ?? null,
      image: membership.image ?? null,
      durationDays: membership.duration,
      cycle: membership.cycle,
      sessionsCount: membership.sessionsCount ?? null,
      features: parseArray(membership.features),
      walletBonus: membership.walletBonus,
      gift: membership.gift ?? null,
      subtitle: membership.subtitle ?? null,
      kind: membership.kind,
      isFeatured: membership.isFeatured ?? false,
      goalIds: membership.goals.map((goal) => goal.goalId),
      minMonths: (membership as { minMonths?: number | null }).minMonths ?? null,
      maxMonths: (membership as { maxMonths?: number | null }).maxMonths ?? null,
      discountPct: (membership as { discountPct?: number | null }).discountPct ?? null,
      customTiers: parseCustomTiers(membership.customTiers ?? null),
      priceMode: membership.priceMode === "birth_year" ? ("birth_year" as const) : ("fixed" as const),
      birthYearDivisor: membership.birthYearDivisor ?? null,
      programKey: membership.programKey ?? null,
      programLevelFrom: membership.programLevelFrom ?? null,
      programLevelTo: membership.programLevelTo ?? null,
      showOnHome: membership.showOnHome === true,
    })),
    offers: offers.map((offer) => ({
      id: offer.id,
      title: offer.title,
      type: offer.type === "fixed" || offer.type === "special" ? offer.type : "percentage",
      discount: offer.discount,
      specialPrice: offer.specialPrice ?? null,
      priceBefore: offer.priceBefore ?? null,
      description: offer.description ?? "",
      appliesTo: offer.appliesTo ?? "",
      membershipId: offer.membershipId ?? null,
      image: offer.image ?? null,
      showOnHome: offer.showOnHome,
      showMaxSubscribers: offer.showMaxSubscribers,
      showCurrentSubscribers: offer.showCurrentSubscribers,
      maxSubscribers: offer.maxSubscribers ?? null,
      // Seats held by unfinished/box purchases are taken too, so the card never says seats are left when checkout says sold out.
      currentSubscribers: offer.currentSubscribers + (offer.offerBoxReservedCount ?? 0),
      expiresAt: offer.expiresAt.toISOString(),
      durationDays: offer.durationDays ?? null,
      sessionsCount: offer.sessionsCount ?? null,
      features: parseArray(offer.features),
    })),
  };
}
