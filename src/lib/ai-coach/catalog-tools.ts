import { parseCustomTiers } from "@/lib/custom-plan-terms";
import { db } from "@/lib/db";
import { sumMembershipBookingUnits } from "@/lib/membership-session-units";
import { activePublicOfferWhere } from "@/lib/offers";
import { visibleClassScheduleWhere, visibleMembershipWhere, visibleProductWhere, visibleScheduleWhere, visibleTrainerWhere } from "@/lib/public-catalog";
import { requestedOfferSubtype } from "@/lib/ai-coach/site-taxonomy";
import { scheduleReadState } from "@/lib/ai-coach/catalog-read-status";
import { scheduleTemporalDayWindow, type ScheduleTemporalFilter } from "@/lib/ai-coach/schedule-temporal";

const MAX = 8;
const MEMBERSHIP_MAX = 50;
// Arabic-Indic digits as Latin ("٦" → "6") and a space between a number and the word glued to it
// ("٦شهور" → "6 شهور"), so customers' typing matches offer titles.
const norm = (value: string) => value
  .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
  .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
  .toLowerCase()
  .replace(/[أإآ]/g, "ا")
  .replace(/ة/g, "ه")
  .replace(/ى/g, "ي")
  .replace(/(\d)([^\d\s.,])/g, "$1 $2")
  .replace(/([^\d\s.,])(\d)/g, "$1 $2")
  .trim();
const json = <T>(value: string | null | undefined, fallback: T): T => { try { return value ? JSON.parse(value) as T : fallback; } catch { return fallback; } };
const STOP_WORDS = new Set([
  "هل", "يوجد", "عندكم", "ايه", "العروض", "عرض", "خاصه", "خصومات", "اللي", "في", "عن", "كلمني", "علي", "على", "الجيم", "باقه", "الباقات",
  // Words of a "when does it end?" question are not part of the offer's name.
  "اخر", "يوم", "امتي", "امته", "هيخلص", "بيخلص", "يخلص", "خلص", "هينتهي", "بينتهي", "ينتهي", "انتهاء", "تاريخ", "ميعاد", "لحد", "معاد", "متاح", "موجود", "لسه", "شغال",
]);
function searchTerms(query: string) {
  return norm(query)
    .split(/\s+/)
    .map((term) => term.replace(/^[؟?!.,،]+|[؟?!.,،]+$/g, ""))
    .filter((term) => (term.length > 2 || /^\d+$/.test(term)) && !STOP_WORDS.has(term));
}

/** "When does the offer end / last day?" */
export function asksOfferEndDate(message: string): boolean {
  return /(?:اخر|آخر)\s*(?:يوم|ميعاد|معاد)|هيخلص|بيخلص|يخلص\s*امت|هينتهي|بينتهي|ينتهي\s*امت|امتى?\s*(?:هيخلص|ينتهي)|لحد\s*امت|تاريخ\s*(?:ال)?انتهاء|ends?\b|expir|last\s*day|until\s*when/i.test(message);
}

/**
 * The end of an offer as the admin typed it (12-hour clock). The admin's date-time field is saved
 * as written, without a time zone, so it is read back the same way (UTC wall clock) — otherwise
 * "31 Dec 11:59 PM" would show as "1 Jan 1:59 AM".
 */
export function formatCoachOfferEnd(expiresAt: Date | string, lang: "ar" | "en"): string {
  const d = new Date(expiresAt);
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "ar-EG", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}
const GENERIC_OFFER_TERMS = /^(?:(?:\u0647\u0644|\u064a\u0648\u062c\u062f|\u0639\u0646\u062f\u0643\u0645|\u0625\u064a\u0647|\u0627\u064a\u0647|\u0627\u0644\u0639\u0631\u0648\u0636|\u0639\u0631\u0636|\u0627\u0644\u0639\u0631\u0636|\u062e\u0635\u0648\u0645\u0627\u062a|\u0627\u0644\u0645\u062a\u0627\u062d\u0629|\u0627\u0644\u062d\u0627\u0644\u064a\u0629|\u062d\u0627\u0644\u064a\u0627|\u062f\u0644\u0648\u0642\u062a\u064a|\u0641\u064a|\u0639\u0646|\u0639\u0644\u0649)\s*)+[?!؟.،]*$/u;
function isGenericOfferQuery(query: string) { return GENERIC_OFFER_TERMS.test(query.replace(/[\u064B-\u065F\u0670]/g, "").trim()); }
function looselyMatches(text: string, query: string) {
  if (isGenericOfferQuery(query)) return true;
  const terms = searchTerms(query); if (!terms.length) return true;
  const haystack = norm(text);
  // "الطلبه" should find "للطلبه", "بالصحاب" should find "الصحاب".
  const core = (term: string) => term.replace(/^(?:وال|بال|لل|ال|و)(?=..)/, "");
  return terms.some((term) => haystack.includes(term) || (core(term).length >= 3 && haystack.includes(core(term))) || (term.length >= 4 && [...haystack].some((_, index) => haystack.slice(index, index + term.length - 1) === term.slice(0, -1))));
}

/** Read-only, bounded catalog tools. They accept search terms only, never SQL/Prisma input. */
export async function searchAvailableMemberships(query = "", filters: MembershipCatalogFilters = {}) {
  return searchMembershipKind("subscription", query, filters);
}

export type MembershipCatalogFilters = {
  listAll?: boolean;
  searchTerm?: string;
  goalId?: string;
  classId?: string;
  sort?: "price_asc";
  priceMin?: number;
  priceMax?: number;
  duration?: "monthly" | "quarterly" | "semiannual" | "annual";
};

const durationMatches = (duration: number | null, filter?: MembershipCatalogFilters["duration"]) => {
  if (!filter || duration == null) return true;
  if (filter === "monthly") return duration >= 25 && duration <= 35;
  if (filter === "quarterly") return duration >= 80 && duration <= 100;
  if (filter === "semiannual") return duration >= 170 && duration <= 195;
  return duration >= 350;
};

async function searchMembershipKind(kind: "subscription" | "package", query = "", filters: MembershipCatalogFilters = {}) {
  const searchTerm = filters.searchTerm ?? query;
  const rows = await db.membership.findMany({ where: { ...visibleMembershipWhere(), kind }, orderBy: filters.sort === "price_asc" ? [{ price: "asc" }] : [{ sortOrder: "asc" }, { price: "asc" }], take: MEMBERSHIP_MAX, select: { id: true, name: true, nameEn: true, kind: true, duration: true, sessionsCount: true, price: true, priceBefore: true, priceAfter: true, features: true, classSessions: true, goals: { select: { goalId: true, goal: { select: { name: true, nameEn: true } } } } } });
  return rows.filter((row) => {
    const allowedClasses = json<Array<{ classId: string; classType?: string }>>(row.classSessions, []);
    const finalPrice = row.priceAfter ?? row.price;
    return looselyMatches(`${row.name} ${row.nameEn ?? ""} ${row.features} ${row.goals.map((g) => `${g.goal.name} ${g.goal.nameEn ?? ""}`).join(" ")} ${allowedClasses.map((item) => item.classType ?? "").join(" ")}`, searchTerm)
      && (!filters.goalId || row.goals.some((g) => g.goalId === filters.goalId))
      && (!filters.classId || allowedClasses.some((item) => item.classId === filters.classId))
      && (filters.priceMin == null || finalPrice >= filters.priceMin)
      && (filters.priceMax == null || finalPrice <= filters.priceMax)
      && durationMatches(row.duration, filters.duration);
  }).map((row) => ({ ...row, allowedClasses: json<Array<{ classId: string; classType?: string }>>(row.classSessions, []), features: json<string[]>(row.features, []), goals: row.goals.map((g) => g.goal.name) }));
}

/** Public memberships only — never packages or customization offers. */
export async function searchMemberships(query = "", filters: MembershipCatalogFilters = {}) {
  return searchMembershipKind("subscription", query, filters);
}

/** Public packages only — never subscriptions or customization offers. */
export async function searchPackages(query = "", filters: MembershipCatalogFilters = {}) {
  return searchMembershipKind("package", query, filters);
}

/** R19 D126 named offer matching.
 * Require all meaningful words for a named offer;
 * generic listing requests keep their existing behavior.
 */
export function matchesOfferSearch(text: string, query: string): boolean {
  if (isGenericOfferQuery(query)) return true;
  const terms = searchTerms(query);
  if (!terms.length) return true;
  return terms.every((term) => looselyMatches(text, term));
}
/** R19 D128 offer response truth: render only values actually returned by the catalog. */
export function formatCoachOfferDetails(
  row: { offerType: string; finalPrice?: number | null; durationDays?: number | null; sessionsCount?: number | null; expiresAt?: Date | string | null },
  lang: "ar" | "en",
): string {
  const parts: string[] = [];
  if (row.offerType === "customization") {
    parts.push(lang === "ar" ? "عرض تخصيص" : "Custom offer");
  }
  if (row.finalPrice != null && Number.isFinite(row.finalPrice)) {
    parts.push(lang === "ar" ? `السعر: ${row.finalPrice} جنيه` : `Price: ${row.finalPrice} EGP`);
  }
  if (row.durationDays != null && Number.isFinite(row.durationDays) && row.durationDays > 0) {
    parts.push(lang === "ar" ? `المدة: ${row.durationDays} يوم` : `Duration: ${row.durationDays} days`);
  }
  if (row.sessionsCount != null && Number.isFinite(row.sessionsCount) && row.sessionsCount >= 0) {
    parts.push(lang === "ar" ? `عدد الحصص: ${row.sessionsCount}` : `Sessions: ${row.sessionsCount}`);
  }
  if (row.expiresAt) {
    parts.push(lang === "ar" ? `متاح لحد: ${formatCoachOfferEnd(row.expiresAt, lang)}` : `Available until: ${formatCoachOfferEnd(row.expiresAt, lang)}`);
  }
  return parts.join(" - ");
}

/** A conversational statement is not verified eligibility evidence. */
export function appendCoachOfferEligibilityNote(
  answer: string,
  note: unknown,
  lang: "ar" | "en",
): string {
  if (note !== "not_student") return answer;
  const caution = lang === "ar"
    ? "فهمت إنك مش طالبة. ده توضيح منك، لكن أهلية العرض لازم تتأكد من شروطه الحالية قبل الاشتراك."
    : "I understand you're not a student. Eligibility still needs to be checked against the offer's current terms before subscribing.";
  return answer.trim() ? `${answer}\n${caution}` : caution;
}
export async function searchActiveOffers(query = "") {
  const readLimit = query.trim() && !isGenericOfferQuery(query) ? 100 : MAX;
  const requestedSubtype = requestedOfferSubtype(query);
  const [rows, customPlans] = await Promise.all([
    db.offer.findMany({ where: activePublicOfferWhere(), orderBy: { expiresAt: "asc" }, take: readLimit, include: { membership: { select: { name: true, price: true, duration: true, sessionsCount: true, goals: { select: { goal: { select: { name: true } } } } } }, allowedClassTypes: { select: { classType: true } } } }),
    db.membership.findMany({ where: { ...visibleMembershipWhere(), kind: "custom" }, orderBy: [{ sortOrder: "asc" }, { price: "asc" }], take: readLimit }),
  ]);
  const standard = rows.filter((row) => requestedSubtype !== "customization" && matchesOfferSearch(`${row.title} ${row.titleEn ?? ""} ${row.description ?? ""}`, query)).map((row) => {
    const originalPrice = row.priceBefore ?? row.membership?.price ?? null;
    const finalPrice = row.specialPrice ?? row.membership?.price ?? null;
    return { id: row.id, title: row.title, titleEn: row.titleEn, offerType: "standard" as const, type: row.type, originalPrice, discount: row.discount, finalPrice, expiresAt: row.expiresAt, durationDays: row.durationDays ?? row.membership?.duration ?? null, sessionsCount: row.sessionsCount ?? row.membership?.sessionsCount ?? null, allowedClassTypes: row.allowedClassTypes.map((item) => item.classType), features: json<string[]>(row.features, []), goals: row.membership?.goals.map((g) => g.goal.name) ?? [] };
  });
  const custom = customPlans.filter((row) => requestedSubtype === "customization" || (requestedSubtype !== "standard" && (matchesOfferSearch(`${row.name} ${row.nameEn ?? ""} ${row.subtitle ?? ""} ${row.features}`, query) || isGenericOfferQuery(query)))).map((row) => ({ id: row.id, title: row.name, titleEn: row.nameEn, offerType: "customization" as const, type: "customization", originalPrice: row.priceBefore ?? row.price, discount: row.discountPct ?? 0, finalPrice: row.priceAfter ?? row.price, expiresAt: null, durationDays: row.duration, sessionsCount: row.sessionsCount, allowedClassTypes: [], features: json<string[]>(row.features, []), goals: [], minMonths: row.minMonths, maxMonths: row.maxMonths, ...customPlanPricingNote(row) }));
  return [...standard, ...custom];
}

/** Customer-visible, active products only; inventory is enforced when tracked. */
export async function searchAvailableProducts(query = "", filters?: { discountedOnly?: boolean; sort?: "price_asc" }) {
  const rows = await db.product.findMany({
    where: visibleProductWhere(),
    // Read the whole visible store, then filter: taking only the first 8 rows meant a product
    // outside the top 8 (a new one, for example) could never be found by name.
    orderBy: filters?.sort === "price_asc" ? [{ price: "asc" }] : [{ displayPriority: "desc" }, { isBestSeller: "desc" }, { createdAt: "desc" }], take: 1000,
    select: { id: true, name: true, nameEn: true, category: true, description: true, price: true, oldPrice: true, stock: true, trackInventory: true, images: true },
  });
  return rows.filter((row) => (!filters?.discountedOnly || (row.oldPrice ?? 0) > row.price) && looselyMatches(`${row.name} ${row.nameEn ?? ""} ${row.category} ${row.description ?? ""}`, query)).slice(0, query.trim() ? 50 : MAX).map((row) => ({ ...row, image: json<string[]>(row.images, [])[0] ?? null, discountPercent: row.oldPrice && row.oldPrice > row.price ? Math.round((1 - row.price / row.oldPrice) * 100) : null }));
}

/** Same visibility rule and ordering as GET /api/public trainers. */
export async function searchVisibleTrainers(query = "") {
  const filters = ["isActive"]; // Must stay in lockstep with GET /api/public.
  try {
    const rows = await db.trainer.findMany({
      where: visibleTrainerWhere(),
      include: { _count: { select: { classes: true } } },
      orderBy: [{ showOnHome: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    });
    const result = rows.filter((row) => looselyMatches(`${row.name} ${row.specialty ?? ""} ${row.bio ?? ""}`, query)).map((row) => ({
      id: row.id, name: row.name, specialty: row.specialty ?? "", bio: row.bio ?? "", rating: row.rating ?? 0, classesCount: row._count.classes,
    }));
    console.info("[AI_COACH_SEARCH_TRAINERS]", { tool: "searchTrainers", queryStatus: query.trim() ? "filtered" : "list", returnedCount: result.length, appliedFilters: filters });
    return result;
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code ?? "unknown") : "unknown";
    console.error("[AI_COACH_SEARCH_TRAINERS]", { tool: "searchTrainers", queryStatus: query.trim() ? "filtered" : "list", returnedCount: 0, appliedFilters: filters, errorCode: code });
    throw error;
  }
}

export async function searchVisiblePartners() {
  const rows = await db.partner.findMany({ where: { isActive: true, showOnPublicPage: true }, orderBy: { createdAt: "asc" } });
  // Use category value directly - no hardcoded labels. Admin can edit categories freely.
  // Format: convert snake_case to readable Arabic if needed, or use as-is
  const formatCategory = (cat: string) => {
    // Simple formatting: replace _ with space and capitalize
    return cat.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  };
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category ? formatCategory(row.category) : "خدمة",
    benefit: row.memberBenefitRate == null ? null : `${row.memberBenefitRate}%`,
    code: row.memberBenefitCode ?? null
  }));
}

export async function searchVisibleGoals(query = "") {
  const rows = await db.clubGoal.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  return rows.filter((row) => !query.trim() || looselyMatches(`${row.name} ${row.nameEn ?? ""} ${row.slug} ${row.description ?? ""}`, query)).map((row) => ({ id: row.id, name: row.name, description: row.description ?? null }));
}

export async function getVisibleNutritionist() {
  const row = await db.nutritionistProfile.findFirst({ where: { isActive: true, showOnHome: true }, orderBy: { createdAt: "asc" } });
  if (!row) return null;
  return { id: row.id, name: row.name, bio: row.bio ?? null, slots: json<Array<{ label: string; day?: string; time?: string }>>(row.slotsJson, []), consultationFee: row.consultationFee, followupFee: row.followupFee };
}

export async function getOfferDetails(idOrName: string) { return (await searchActiveOffers(idOrName)).find((row) => row.id === idOrName || norm(row.title) === norm(idOrName)) ?? null; }
export async function getMembershipDetails(idOrName: string) { return (await searchAvailableMemberships(idOrName)).find((row) => row.id === idOrName || norm(row.name) === norm(idOrName)) ?? null; }

export async function searchClassSchedule(query = "", filters?: ScheduleTemporalFilter) {
  const now = new Date();
  const dayWindow = scheduleTemporalDayWindow(now, filters);
  const base = visibleScheduleWhere(now);
  // Each class row has only a few schedules, so search the schedules themselves and group afterwards.
  // (Reading "the first 8 classes" first used to hide whole class types such as belly dance.)
  const rows = await db.schedule.findMany({
    where: { ...base, ...(dayWindow ? { date: { gte: dayWindow.from, lte: dayWindow.to } } : {}), class: { isActive: true } },
    include: { class: { include: { trainer: { select: { name: true } } } } },
    orderBy: [{ date: "asc" }, { time: "asc" }],
    take: 500,
  });
  const todayKey = cairoDateKey(now);
  const nowTime = cairoTimeKey(now);
  const groups = new Map<string, { name: string; type: string; category: string | null; trainer: string; schedules: Array<{ date: Date; time: string; availableSpots: number }> }>();
  for (const row of rows) {
    if (!looselyMatches(`${row.class.name} ${row.class.type} ${row.class.category ?? ""} ${row.class.subType ?? ""}`, query)) continue;
    // Today's classes that already started are not "upcoming".
    if (cairoDateKey(row.date) === todayKey && String(row.time ?? "") < nowTime) continue;
    const key = `${row.class.name}|${row.class.type}|${row.class.trainer.name}`;
    const group = groups.get(key) ?? { name: row.class.name, type: row.class.type, category: row.class.category, trainer: row.class.trainer.name, schedules: [] };
    if (dayWindow || group.schedules.length < 5) group.schedules.push({ date: row.date, time: row.time, availableSpots: row.availableSpots });
    groups.set(key, group);
  }
  return [...groups.values()].slice(0, dayWindow ? 40 : 12);
}

function cairoDateKey(value: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}
function cairoTimeKey(value: Date) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(value);
}

/** Read-only diagnostic used only to phrase an empty public schedule accurately. */
export async function getPublicScheduleReadState() {
  const now = new Date();
  const [classTotal, scheduleTotal, futureTotal, bookableTotal] = await Promise.all([
    db.class.count({ where: { isActive: true } }),
    db.schedule.count({ where: { class: { isActive: true } } }),
    db.schedule.count({ where: { isActive: true, date: { gte: now }, class: { isActive: true } } }),
    db.schedule.count({ where: { isActive: true, date: { gte: now }, availableSpots: { gt: 0 }, class: { isActive: true } } }),
  ]);
  return scheduleReadState(classTotal, scheduleTotal, futureTotal, bookableTotal);
}

export async function getAuthenticatedCustomerMembership(userId: string | null) {
  if (!userId) return null;
  const row = await db.userMembership.findFirst({ where: { userId, status: "active" }, orderBy: { startDate: "desc" }, include: { membership: { select: { name: true, features: true, classSessions: true } } } });
  if (!row) return null;
  const snapshot = json<Record<string, unknown> | null>(row.offerSnapshot, null);
  const allowed = json<string[] | null>(row.allowedClassTypesSnapshot, null);
  const entitlementBookings =
    await db.booking.findMany({
      where: {
        userMembershipId: row.id,
        status: {
          in: ["confirmed", "attended"],
        },
      },
      select: {
        status: true,
        entitlementUnits: true,
      },
    });

  const used =
    sumMembershipBookingUnits(
      entitlementBookings,
      ["confirmed", "attended"],
    );
  return { name: row.membership.name, status: row.status, startDate: row.startDate, endDate: row.endDate, remainingSessions: row.totalSessions == null ? null : Math.max(0, row.totalSessions - used), allowedClassTypes: allowed, offerTitle: row.offerTitle, paidPrice: row.snapshotFinalPrice ?? row.paymentAmount, features: (snapshot?.features as string[] | undefined) ?? json<string[]>(row.membership.features, []), snapshot };
}

export async function getCustomerBookingEligibility(userId: string | null, classType: string) {
  const membership = await getAuthenticatedCustomerMembership(userId);
  if (!membership) return { authenticated: Boolean(userId), eligible: false, reason: "no_active_membership" };
  return { authenticated: true, eligible: !membership.allowedClassTypes || membership.allowedClassTypes.length === 0 || membership.allowedClassTypes.map(norm).includes(norm(classType)), reason: "snapshot" };
}

export async function comparePlans(names: string[]) { return Promise.all(names.slice(0, 2).map(async (name) => (await getOfferDetails(name)) ?? (await getMembershipDetails(name)))); }

let vocabularyCache: { at: number; value: { classes: string[]; offers: string[]; memberships: string[]; packages: string[]; productCategories: string[]; goals: string[] } } | null = null;

/** Names of what the club actually has, so the AI reader can map "نحافة" to the real "التخسيس" class. Cached 5 minutes. */
export async function getCoachCatalogVocabulary() {
  if (vocabularyCache && Date.now() - vocabularyCache.at < 5 * 60_000) return vocabularyCache.value;
  const uniq = (values: Array<string | null | undefined>) => [...new Set(values.map((value) => (value ?? "").trim()).filter(Boolean))].slice(0, 40);
  const [classes, offers, memberships, categories, goals] = await Promise.all([
    db.class.findMany({ where: { isActive: true }, select: { name: true, type: true }, take: 300 }).catch(() => []),
    db.offer.findMany({ where: { isActive: true, expiresAt: { gt: new Date() } }, select: { title: true }, take: 40 }).catch(() => []),
    db.membership.findMany({ where: { isActive: true }, select: { name: true, kind: true }, take: 80 }).catch(() => []),
    db.productCategory.findMany({ where: { isActive: true }, select: { label: true }, take: 40 }).catch(() => []),
    db.clubGoal.findMany({ where: { isActive: true }, select: { name: true }, take: 40 }).catch(() => []),
  ]);
  const value = {
    classes: uniq(classes.flatMap((row) => [row.name, row.type])),
    offers: uniq(offers.map((row) => row.title)),
    memberships: uniq(memberships.filter((row) => row.kind !== "package").map((row) => row.name)),
    packages: uniq(memberships.filter((row) => row.kind === "package").map((row) => row.name)),
    productCategories: uniq(categories.map((row) => row.label)),
    goals: uniq(goals.map((row) => row.name)),
  };
  vocabularyCache = { at: Date.now(), value };
  return value;
}

// ── One search across everything the site sells ─────────────────────────────────────────
// Customers don't know whether a name is an offer, a membership, a package, a custom plan,
// a product or a class ("عرض اوبن تايم" can be a membership). When the asked section has no
// match, the coach looks for the name everywhere before saying it doesn't exist.

export type NamedCatalogItem = {
  kind: "offer" | "membership" | "package" | "custom_plan" | "product" | "class";
  id: string;
  name: string;
  matched: number;
  coverage: number;
  details: string;
  page: "offers" | "memberships" | "store" | "classes";
};

// Words that describe the type of thing, not its name.
const GENERIC_NAME_WORDS = new Set([
  "عرض", "العرض", "عروض", "اشتراك", "الاشتراك", "اشتراكات", "باقه", "الباقه", "باقات", "كلاس", "الكلاس", "حصه", "حصص", "الحصص",
  "منتج", "شهر", "الشهر", "شهور", "اشهر", "يوم", "ايام", "مع", "من", "في", "علي", "و", "او", "ال", "فقط", "بس", "جنيه", "ج",
  "fitzone", "فيت", "زون", "offer", "plan", "package", "membership", "class",
]);
const nameCore = (term: string) => term.replace(/^(?:وال|بال|لل|ال|و)(?=...)/, "");
function nameTokens(value: string) {
  return norm(value)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !GENERIC_NAME_WORDS.has(t) && !/^\d+$/.test(t));
}

export async function findNamedCatalogItems(message: string, lang: "ar" | "en" = "ar"): Promise<NamedCatalogItem[]> {
  const asked = new Set(nameTokens(message).flatMap((t) => [t, nameCore(t)]));
  if (!asked.size) return [];
  const [memberships, offers, products, classes] = await Promise.all([
    db.membership.findMany({ where: visibleMembershipWhere(), take: 300, select: { id: true, name: true, nameEn: true, kind: true, price: true, priceBefore: true, priceAfter: true, duration: true, sessionsCount: true, features: true, subtitle: true, minMonths: true, maxMonths: true } }).catch(() => []),
    db.offer.findMany({ where: activePublicOfferWhere(), take: 200, include: { membership: { select: { price: true, duration: true, sessionsCount: true } } } }).catch(() => []),
    db.product.findMany({ where: visibleProductWhere(), take: 1000, select: { id: true, name: true, nameEn: true, price: true, oldPrice: true, category: true } }).catch(() => []),
    db.class.findMany({ where: visibleClassScheduleWhere(), take: 200, select: { id: true, name: true } }).catch(() => []),
  ]);
  const score = (name: string) => {
    const tokens = Array.from(new Set(nameTokens(name)));
    if (!tokens.length) return { matched: 0, coverage: 0 };
    const matched = tokens.filter((t) => asked.has(t) || asked.has(nameCore(t))).length;
    return { matched, coverage: matched / tokens.length };
  };
  const money = (n: number) => (lang === "en" ? `${n} EGP` : `${n} جنيه`);
  const out: NamedCatalogItem[] = [];
  for (const m of memberships) {
    const s = score(`${m.name} ${m.nameEn ?? ""}`);
    if (!s.matched) continue;
    const kind = m.kind === "package" ? "package" : m.kind === "custom" ? "custom_plan" : "membership";
    const final = m.priceAfter ?? m.price;
    const before = m.priceBefore && m.priceBefore > final ? m.priceBefore : null;
    const features = json<string[]>(m.features, []).filter(Boolean).slice(0, 5);
    const kindLabel = lang === "en"
      ? kind === "package" ? "Package" : kind === "custom_plan" ? "Custom plan" : "Membership"
      : kind === "package" ? "باقة" : kind === "custom_plan" ? "عرض تخصيص" : "اشتراك";
    const parts = [
      `${kindLabel}: «${lang === "en" ? m.nameEn ?? m.name : m.name}»`,
      `${lang === "en" ? "Price" : "السعر"}: ${money(final)}${before ? (lang === "en" ? ` (instead of ${before})` : ` (بدل ${before})`) : ""}${kind === "custom_plan" ? (lang === "en" ? " per month" : " في الشهر") : ""}`,
      m.duration ? `${lang === "en" ? "Duration" : "المدة"}: ${m.duration} ${lang === "en" ? "days" : "يوم"}` : "",
      m.sessionsCount != null ? `${lang === "en" ? "Sessions" : "عدد الحصص"}: ${m.sessionsCount}` : "",
      kind === "custom_plan" && m.minMonths ? (lang === "en" ? `From ${m.minMonths} to ${m.maxMonths ?? m.minMonths} months` : `من ${m.minMonths} لـ ${m.maxMonths ?? m.minMonths} شهور`) : "",
    ].filter(Boolean);
    const sub = m.subtitle?.trim() ? `\n${m.subtitle.trim()}` : "";
    const feat = features.length ? `\n${features.map((f) => `• ${f}`).join("\n")}` : "";
    out.push({ kind, id: m.id, name: m.name, ...s, details: parts.join(" - ") + sub + feat, page: "memberships" });
  }
  for (const o of offers) {
    const s = score(`${o.title} ${o.titleEn ?? ""}`);
    if (!s.matched) continue;
    const details = formatCoachOfferDetails({ offerType: "standard", finalPrice: o.specialPrice ?? o.membership?.price ?? null, durationDays: o.durationDays ?? o.membership?.duration ?? null, sessionsCount: o.sessionsCount ?? o.membership?.sessionsCount ?? null, expiresAt: o.expiresAt }, lang);
    out.push({ kind: "offer", id: o.id, name: o.title, ...s, details: `${lang === "en" ? "Offer" : "عرض"}: «${lang === "en" ? o.titleEn ?? o.title : o.title}» - ${details}${o.description?.trim() ? `\n${o.description.trim().slice(0, 300)}` : ""}`, page: "offers" });
  }
  for (const p of products) {
    const s = score(`${p.name} ${p.nameEn ?? ""}`);
    if (!s.matched) continue;
    const was = p.oldPrice && p.oldPrice > p.price ? (lang === "en" ? ` (was ${p.oldPrice})` : ` (بدل ${p.oldPrice})`) : "";
    out.push({ kind: "product", id: p.id, name: p.name, ...s, details: `${lang === "en" ? "Product" : "منتج في المتجر"}: «${lang === "en" ? p.nameEn ?? p.name : p.name}» - ${money(p.price)}${was}`, page: "store" });
  }
  for (const c of classes) {
    const s = score(c.name);
    if (!s.matched) continue;
    out.push({ kind: "class", id: c.id, name: c.name, ...s, details: `${lang === "en" ? "Class" : "كلاس"}: «${c.name}»`, page: "classes" });
  }
  // A name counts when most of its own words were asked, or two or more of them.
  return out
    .filter((item) => item.coverage >= 0.5 || item.matched >= 2)
    .sort((a, b) => b.matched - a.matched || b.coverage - a.coverage)
    .slice(0, 3);
}

/** Birth-year priced custom plans have no fixed price: tell the coach the rule instead of a 0 price. */
function customPlanPricingNote(row: { priceMode: string; birthYearDivisor: number | null; customTiers: string | null }) {
  const tiers = parseCustomTiers(row.customTiers);
  const choices = tiers.length ? { monthChoices: tiers.map((t) => ({ months: t.months, sessionsPerMonth: t.sessionsPerMonth, totalSessions: t.months * t.sessionsPerMonth })) } : {};
  if (row.priceMode !== "birth_year") return choices;
  const d = row.birthYearDivisor ?? 12;
  return {
    ...choices,
    originalPrice: null,
    finalPrice: null,
    pricingRule: `سعر الشهر = سنة ميلاد العميلة ÷ ${d} (مقرّب لأقرب جنيه)، مضروب في عدد الشهور. مثال: مواليد 1990 → ${Math.round(1990 / d)} ج.م للشهر. السعر الفعلي بيظهر بعد كتابة الرقم القومي عند الاشتراك.`,
  };
}
