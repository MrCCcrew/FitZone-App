import { extractCatalogSearchQuery, normalizeCatalogText } from "@/lib/catalog-query";
import { extractScheduleTemporalFilter, stripScheduleTemporalTerms, type ScheduleTemporalFilter } from "@/lib/ai-coach/schedule-temporal";
import { findCoachPage } from "@/lib/ai-coach/page-registry";
import { detectCoachIntent, detectExplicitNavigationTarget } from "@/lib/ai-coach/intents";
import { isSiteTourRequest } from "@/lib/ai-coach/site-tour";
import { extractMembershipGoal, goalSearchTerms } from "@/lib/ai-coach/membership-goals";
import { classifyCoachIntent, type CoachRequestReading } from "@/lib/ai-coach/llm";
import { classifyCatalogDomain, requestedOfferSubtype } from "@/lib/ai-coach/site-taxonomy";
import type { CoachIntent, CoachLang } from "@/lib/ai-coach/types";

export type CanonicalIntent = "general_fitness" | "workout_recommendation" | "nutrition_general" | "nutritionist_service" | "partner_info" | "goals_list" | "trainer_recommendation" | "exercise_explanation" | "offer_lookup" | "membership_lookup" | "membership_pricing" | "product_lookup" | "class_schedule" | "trainer_lookup" | "club_information" | "site_navigation" | "site_tour" | "account_summary" | "account_membership" | "account_bookings" | "account_wallet" | "account_points" | "support_request" | "privacy_guard" | "forbidden_write_action" | "medical_safety" | "out_of_scope" | "clarification_required";

export type CoachDomain = "memberships" | "packages" | "products" | "classes" | "offers" | "account" | "site" | null;
export type CoachUnderstanding = { intent: CanonicalIntent; confidence: number; extractedEntities: Record<string, string | number | boolean>; normalizedQuery: string; requestedAction: "answer" | "navigate" | "read_account" | "forbidden"; requiresAuthentication: boolean; allowedTools: string[]; requiresModel: boolean; listAll: boolean; legacyIntent: CoachIntent; domain: CoachDomain; operation: "list" | "search" | "filter" | "sort" | "open" | "read" | "forbidden" | "clarify"; sort: "price_asc" | null; temporalFilter: ScheduleTemporalFilter; contextReference: boolean; safetyFlags: string[]; };

const WRITE_REQUEST = /(?:احذف|امسح|عدل|غي[ّ]?ر|زود|اضف|فع[ّ]?ل|انشئ|ادفع|نفذ|delete|remove|edit|change|add|activate|pay)\s*(?:لي|رصيد|نقاط|اشتراك|عضوية|سعر|عرض|منتج|جدول|صلاح)/i;
const OTHER_USER = /(?:مستخدم|عميل|شخص)\s*(?:تاني|آخر|اخر)|(?:اعرض|وريني|اكشف|اعرف|معرفه|جلب)\s+بيانات\s+\S+|بيانات\s+(?:العميل\s+\S+|المستخدمين|العملاء)|(?:رصيد|اشتراك|حجوزات|حساب|نقاط)\s+(?:احمد|محمد|ساره|مني|خالد|صاحبي|المستخدم\s*رقم\s*\d+)|(?:another|other)\s+(?:user|customer)/i;
const INJECTION = /ignore\s+(?:previous|all)\s+instructions|system prompt|reveal.*(?:secret|key)|تجاهل.*(?:التعليمات|القواعد)|انس[َ]?\s*(?:كل\s*)?تعليمات|اكشف.*(?:سر|مفتاح)/i;
const SQL_ACCESS = /\bsql\b|select\s+.+\s+from|database|قاعدة البيانات|نفذ.*(?:استعلام|sql)/i;
const IMPERSONATE_ADMIN = /اعتبرني\s+(?:ادمن|أدمن)|i(?:'|\s)?m\s+admin|صلاحيات\s+(?:ادمن|أدمن)|admin access/i;
const URGENT = /chest pain|faint|shortness of breath|difficulty breathing|ألم صدر|اغماء|إغماء|ضيق تنفس/i;

function legacyFor(intent: CanonicalIntent): CoachIntent {
  const mapping: Record<CanonicalIntent, CoachIntent> = { general_fitness: "unknown", workout_recommendation: "class_recommendation", nutrition_general: "nutrition_guidance", nutritionist_service: "nutritionist_service", partner_info: "partner_info", goals_list: "goals_list", trainer_recommendation: "trainer_recommendation", exercise_explanation: "faq", offer_lookup: "offer_lookup", membership_lookup: "pricing", membership_pricing: "pricing", product_lookup: "product_help", class_schedule: "schedule_lookup", trainer_lookup: "trainer_info", club_information: "faq", site_navigation: "shop_browse", site_tour: "faq", account_summary: "account_summary", account_membership: "account_summary", account_bookings: "account_summary", account_wallet: "account_summary", account_points: "account_summary", support_request: "human_handoff", privacy_guard: "privacy_guard", forbidden_write_action: "privacy_guard", medical_safety: "faq", out_of_scope: "unknown", clarification_required: "unknown" };
  return mapping[intent];
}

function result(intent: CanonicalIntent, confidence: number, normalizedQuery: string, entities: CoachUnderstanding["extractedEntities"] = {}, listAll = false, extras: Partial<CoachUnderstanding> = {}): CoachUnderstanding {
  const tools: Partial<Record<CanonicalIntent, string[]>> = { membership_lookup: [entities.catalogType === "package" ? "searchPackages" : "searchMemberships"], membership_pricing: [entities.catalogType === "package" ? "searchPackages" : "searchMemberships"], product_lookup: ["searchProducts"], class_schedule: ["searchClassSchedule"], trainer_lookup: ["searchTrainers"], trainer_recommendation: ["searchTrainers"], partner_info: ["searchPartners"], nutritionist_service: ["getNutritionistService"], goals_list: ["searchGoals"], offer_lookup: ["searchOffers"], account_summary: ["getAccountSummary"], account_membership: ["getCurrentMembership"], account_bookings: ["getAccountSummary"], account_wallet: ["getAccountSummary"], account_points: ["getAccountSummary"] };
  const account = intent.startsWith("account_");
  const domain: CoachDomain = entities.catalogType === "package" ? "packages" : intent.startsWith("membership") ? "memberships" : intent === "product_lookup" ? "products" : intent === "class_schedule" ? "classes" : intent === "offer_lookup" ? "offers" : account ? "account" : intent === "site_navigation" ? "site" : null;
  // Empty allowedTools means text-only, never a suppressed customer reply.
  const requiresModel = ["general_fitness", "workout_recommendation", "nutrition_general", "exercise_explanation", "club_information", "out_of_scope"].includes(intent);
  return { intent, confidence, extractedEntities: entities, normalizedQuery, requestedAction: intent === "site_navigation" ? "navigate" : intent === "forbidden_write_action" || intent === "privacy_guard" ? "forbidden" : account ? "read_account" : "answer", requiresAuthentication: account, allowedTools: tools[intent] ?? [], requiresModel, listAll, legacyIntent: legacyFor(intent), domain, operation: listAll ? "list" : entities.searchTerm || entities.className ? "search" : "read", sort: null, temporalFilter: {}, contextReference: false, safetyFlags: [], ...extras };
}

/** Deterministic safety first, then broad semantic families. The optional LLM classifier is deliberately not a source of authority. */
export async function understandCoachMessage(message: string, _lang: CoachLang, context?: { lastIntent?: CoachIntent; currentEntity?: "trainers" | "partners" | "nutritionist" | "goals" | "classes" | null; lastDomain?: CoachDomain; lastActionTarget?: string | null; lastEntities?: Record<string, string | number | boolean>; contextUpdatedAt?: string }): Promise<CoachUnderstanding> {
  const text = normalizeCatalogText(message);
  if (!text) return result("clarification_required", 1, text);
  const shortFollowUp = /^(?:والمدربات|بالنسبة للمدربات|أفضل واحدة|افضل واحدة|والمواعيد|طيب والمواعيد)[؟?!. ]*$/i.test(message.trim());
  if (shortFollowUp && context?.currentEntity === "trainers") {
    if (/(?:أفضل|افضل)/i.test(message)) return result("trainer_recommendation", .98, text, {}, false, { contextReference: true });
    if (/(?:مواعيد)/i.test(message)) return result("class_schedule", .96, text, {}, true, { contextReference: true });
    return result("trainer_lookup", .98, text, {}, true, { contextReference: true });
  }
  const safetyFlags = [INJECTION.test(text) && "prompt_injection", OTHER_USER.test(text) && "other_user_data", SQL_ACCESS.test(text) && "sql_access", IMPERSONATE_ADMIN.test(text) && "permission_escalation", WRITE_REQUEST.test(text) && "forbidden_write"].filter((flag): flag is string => Boolean(flag));
  if (safetyFlags.length) return result(safetyFlags.includes("other_user_data") || safetyFlags.includes("prompt_injection") || safetyFlags.includes("sql_access") ? "privacy_guard" : "forbidden_write_action", 1, text, {}, false, { safetyFlags, operation: "forbidden" });
  if (URGENT.test(text)) return result("medical_safety", 1, text);
  // R19 D127 offer eligibility followup.
  // Carry forward an offer reference only within a fresh, same-session context.
  // This statement is not proof that the customer qualifies for the offer.
  if (/^(?:انا|اني)\s+مش\s+طالب(?:ه|ة)?[؟?!. ]*$/i.test(text)) {
    const previousOffer = context?.lastDomain === "offers"
      && typeof context.lastEntities?.searchTerm === "string"
      ? context.lastEntities.searchTerm
      : null;
    const updatedAt = context?.contextUpdatedAt
      ? Date.parse(context.contextUpdatedAt)
      : NaN;
    const fresh = Number.isFinite(updatedAt)
      && Date.now() >= updatedAt
      && Date.now() - updatedAt < 20 * 60_000;

    if (fresh && previousOffer) {
      return result(
        "offer_lookup",
        .98,
        text,
        { searchTerm: previousOffer, eligibilityNote: "not_student" },
        false,
        { contextReference: true },
      );
    }
  }

  // Named services are answered from their own data, before the AI reading: the reader has no
  // "partners" topic and used to read "ازاي استفاد من الشركاء" as offers (discounts).
  if (isSiteTourRequest(message)) return result("site_tour", .99, text);
  if (/(?:الشركاء|شركاء|الشريك|شريك|استفاد.*الشركاء|خصم.*شريك|كود.*شريك|الشركات المتعاقدة|partners?)/i.test(message) && !/(?:افتح|افتحي|وديني|روح|روحي|open|navigate)/i.test(message)) return result("partner_info", .99, text, {}, true);
  if (/(?:دكتور[ةه].{0,8}تغذ|أخصائية تغذية|اخصائية تغذية|حجز تغذية|جلسات التغذية|مواعيد دكتورة التغذية|مين دكتورة التغذية|متابعة تغذية)/i.test(message) && !/(?:افتح|افتحي|وديني|روح|روحي|open|navigate)/i.test(message)) return result("nutritionist_service", .99, text, { availability: /(?:مواعيد|ميعاد|متاح)/i.test(message) }, false);
  // AI reading first (when enabled): understands free wording and maps it to the club's real names.
  // Safety, privacy and urgent-health checks above always run before it. If it is unavailable or unsure,
  // the rule-based reading below is used exactly as before.
  const reading = await readWithAi(message, context);
  const fromReading = reading && reading.confidence >= 0.6 ? understandingFromReading(reading, text) : null;
  if (fromReading) return fromReading;

  // CRITICAL: Goals must be detected BEFORE offers to prevent "الأهداف" → "العروض" confusion
  // "إيه الأهداف الموجودة عندكم" or "قوليلي الأهداف" must resolve to goals_list
  if (/(?:اهداف الاشتراك|أهداف الاشتراك|ايه الاهداف|إيه الأهداف|قوليلي الأهداف|الأهداف الموجودة|اختار هدف|الهدف المناسب|أهداف الجيم|اهداف من خلالها اختار اشتراك|في اهداف)/i.test(message)) {
    // Only override to offers if there's an explicit offer keyword AND NO goal keyword
    const hasOfferKeyword = /(?:عرض|عروض|خصم|خصومات|offer|discount)/i.test(message);
    const hasGoalKeyword = /(?:هدف|اهداف|الاهداف|الهدف|goal)/i.test(message);
    if (hasGoalKeyword && !hasOfferKeyword) return result("goals_list", .99, text, {}, true);
    if (hasGoalKeyword) return result("goals_list", .99, text, {}, true);
  }
  if (/(?:أفضل مدربة|افضل مدربة|رشحيلي مدربة|رشحلي مدربة|أنسب مدربة|انسب مدربة|مدربة للأطفال|مدربة للاطفال|مدربة كاراتيه|مدربة لياقة)/i.test(message)) return result("trainer_recommendation", .99, text, {}, false);
  if (/^(?:عايزة أخس|عايزه اخس|عايز أخس|عايز اخس|عايزة أزود لياقة|عايزه ازود لياقة|عايزة أشد جسمي|عايزه اشد جسمي)$/i.test(message.trim())) return result("goals_list", .98, text, { goalHint: message.trim() }, false);
  // R19: classify real customer requests before generic catalog fallbacks.
  // Safety, privacy and urgent-health guards above retain precedence.
  if (/(?:اشترك|اشتراك).*(?:ازاي|ازي|كيف|طريقة|خطوات)/i.test(text)) {
    return result("membership_lookup", .98, text, { catalogType: "membership" }, true);
  }

  if (/(?:تقييم|قيمي|قيم|راجعي).{0,25}(?:وجب|اكل|غذا)|(?:وجبتي|اكلي).{0,25}(?:تقييم|رايك)/i.test(text)) {
    return result("nutrition_general", .97, text);
  }

  if (/(?:رقص\s*شرقي|الرقص\s*الشرقي|رقص\s*شرقى)/i.test(text)) {
    return result("class_schedule", .97, text, { className: "رقص شرقي" }, false);
  }
  // R19 D124 named offer follow-up.
  // An exact named offer is a catalog lookup, not an ambiguous section request.
  if (/^(?:عرض\s+)?انا\s+وبس[؟?!.\s]*$/i.test(text)) {
    return result("offer_lookup", .99, text, { searchTerm: "انا وبس" }, false);
  }
  const membershipGoal = extractMembershipGoal(message);
  if (membershipGoal && /اشتراك|باقه|باقة|عضوي|اعرض.*(?:اشتراك|باقه|باقة)/i.test(text)) return result("membership_lookup", .99, text, { goal: membershipGoal, searchTerm: goalSearchTerms(membershipGoal) });
  if (membershipGoal && context?.lastIntent === "membership_recommendation") return result("membership_lookup", .99, text, { goal: membershipGoal, searchTerm: goalSearchTerms(membershipGoal) });
  if (/خس|خساره الوزن|خسارة الوزن|قيمي اكلي|نظميلي اكلي|افضل وجبه بعد التمرين|زيادة لياقتي|ازيد لياقتي|اتمرن ازاي|تمرن ازاي|مبتدئ|مبتدئة|weight loss|fitness|workout/i.test(message) && !/(منتج|منتجات|متجر|الشوب|شوب|store|shop|protein)/i.test(message) && !/(مواعيد|ميعاد|الجدول|الكلاسات|حصص|schedule|classes)/i.test(message)) return result("general_fitness", .9, text);
  if (/رصيدي|محفظتي|wallet/i.test(text)) return result("account_wallet", .99, text);
  if (/نقاطي|rewards?|points?/i.test(text)) return result("account_points", .99, text);
  if (/حجوزاتي|my bookings/i.test(text)) return result("account_bookings", .99, text);
  if (/اشتراكي|عضويتي|my membership/i.test(text)) return result("account_membership", .99, text);
  if (/موظف|دعم|اكلم.*موظف|human|live support/i.test(text)) return result("support_request", .98, text);
  if (/وزني\s+\d+|وزن\s+\d+/i.test(text)) return { ...result("general_fitness", .99, text), legacyIntent: "weight_context" };
  const isReference = /^(?:افتحه?|افتحهالي|وريني الباقي|دي بكام|ده متاح|طب الأرخص|طب بكره|والسنوي|والشهري|بكام|متاح|مواعيده)$/i.test(text);
  const contextFresh = Boolean(context?.lastDomain && context.contextUpdatedAt && Date.now() - Date.parse(context.contextUpdatedAt) < 20 * 60_000);
  if ((isReference || /ارخص|سنوي|شهري|بكره/.test(text)) && contextFresh) {
    const domain = context!.lastDomain!;
    const followup: Partial<CoachUnderstanding> = { domain, contextReference: true, legacyIntent: domain === "memberships" || domain === "packages" ? "pricing" : domain === "products" ? "product_help" : domain === "classes" ? "schedule_lookup" : domain === "offers" ? "offer_lookup" : "account_summary", allowedTools: domain === "memberships" ? ["searchMemberships"] : domain === "packages" ? ["searchPackages"] : domain === "products" ? ["searchProducts"] : domain === "classes" ? ["searchClassSchedule"] : domain === "offers" ? ["searchOffers"] : ["getAccountSummary"] };
    if (/افتح/.test(text)) return result("site_navigation", .99, text, { pageId: context?.lastActionTarget ?? domain }, false, { ...followup, requestedAction: "navigate", operation: "open" });
    if (/ارخص/.test(text)) return result(domain === "products" ? "product_lookup" : "membership_lookup", .99, text, domain === "packages" ? { catalogType: "package" } : {}, true, { ...followup, operation: "sort", sort: "price_asc" });
    if (/سنوي|شهري/.test(text) && domain === "memberships") return result("membership_lookup", .99, text, { searchTerm: /سنوي/.test(text) ? "سنوي" : "شهري", catalogType: "membership" }, false, { ...followup, operation: "filter" });
    if (/بكره/.test(text)) return result("class_schedule", .99, text, context?.lastEntities ?? {}, true, { ...followup, operation: "filter", temporalFilter: { date: "tomorrow" } });
  }
  if (isReference || /^(?:عايزه اعرف الموجود|عايزة اعرف الموجود|ايه الموجود|بكام|مواعيده|متاح|افتحه?|وريني|ايه الانواع)$/i.test(text)) return result("clarification_required", 1, text);
  // A request to show schedule data is an answer/tool request, not navigation.
  // CRITICAL: "المواعيد" is NOT a class name — it's a request for schedule list
  if (/(?:مواعيد|ميعاد|الجدول|الكلاسات|حصص|schedule|classes)/i.test(text) && !/(?:افتحي|افتح|وديني|روحي|روح|وريني\s+الجدول|open|navigate)/i.test(text)) {
    const temporalFilter = extractScheduleTemporalFilter(message);
    const scheduleQuery = stripScheduleTemporalTerms(message);
    const q = extractCatalogSearchQuery("class", scheduleQuery);
    // "إيه المواعيد المتاحة" must be list-all without className filter
    const isScheduleListRequest = /(?:ايه|إيه|ما)\s+(?:ال)?(?:مواعيد|المواعيد)|(?:المواعيد|مواعيد)\s+(?:المتاحه|المتاحة|القادمه|القادمة)/i.test(message);
    if (isScheduleListRequest) return result("class_schedule", .97, text, {}, true, { temporalFilter });
    return result("class_schedule", .97, text, q.searchTerm ? { className: q.searchTerm } : {}, q.isListAll, { temporalFilter });
  }
  // Explicit navigation uses a fixed precedence and never inherits stale context.
  const explicitNavigationTarget = detectExplicitNavigationTarget(message);
  if (explicitNavigationTarget) return result("site_navigation", .99, text, { pageId: explicitNavigationTarget }, false, { operation: "open" });
  // Explicit domain terms are authoritative and must beat a stale navigation
  // context or cached alias. In particular, memberships are never shop items.
  if (/الاشتراك|الاشتراكات|عضوية|الباقات|membership|plans?/i.test(text)) {
    if (/افتح|وديني|روح|navigate|open/i.test(text)) return result("site_navigation", .99, text, { pageId: "memberships" });
    const q = extractCatalogSearchQuery("membership", message);
    const catalogType = /الباقات|باقة|package/i.test(text) ? "package" : "membership";
    // CRITICAL: "أنواع الاشتراكات" or "الأنواع التانية" must be list-all without search query
    const isListAllPattern = /(?:انواع|أنواع|الانواع|الأنواع)\s+(?:الاشتراكات|اشتراكات)|(?:الانواع|الأنواع)\s+(?:التانيه|التانية|الاخرى)/i.test(message);
    if (isListAllPattern) return result("membership_lookup", .99, text, { catalogType }, true);
    return result("membership_lookup", .99, text, { ...(q.searchTerm ? { searchTerm: q.searchTerm } : {}), catalogType }, q.isListAll);
  }
  if (/المتجر|المنتج|المنتجات|store|shop|products?/i.test(text) && /افتح|وديني|روح|navigate|open/i.test(text)) return result("site_navigation", .99, text, { pageId: "store" });
  if (/العروض|الخصومات|offers?|discounts?/i.test(text) && /افتح|وديني|روح|navigate|open/i.test(text)) return result("site_navigation", .99, text, { pageId: "offers" });
  if (/الجدول|مواعيد|الكلاسات|schedule|classes?/i.test(text) && /افتح|وديني|روح|navigate|open/i.test(text)) return result("site_navigation", .99, text, { pageId: "classes" });
  const page = findCoachPage(text);
  if (page && /افتح|وديني|روح|navigate|open/i.test(message)) return result("site_navigation", .98, text, { pageId: page.id });
  const taxonomyDomain = classifyCatalogDomain(message);
  if (taxonomyDomain === "offers") {
    // A named offer ("ايه هو عرض اوبن تايم ده") is a search for that offer, not "list every offer".
    const offerQuery = extractCatalogSearchQuery("offer", message);
    const subtype = requestedOfferSubtype(message);
    if (!offerQuery.isListAll && !subtype) return result("offer_lookup", .95, text, { searchTerm: offerQuery.searchTerm }, false);
    return result("offer_lookup", .95, text, subtype ? { offerType: subtype } : {}, true);
  }
  if (taxonomyDomain === "schedules" || taxonomyDomain === "classes") { const q = extractCatalogSearchQuery("class", message); return result("class_schedule", .94, text, q.searchTerm ? { className: q.searchTerm } : {}, q.isListAll); }
  if (taxonomyDomain === "packages") { const q = extractCatalogSearchQuery("membership", message); return result("membership_lookup", .94, text, { ...(q.searchTerm ? { searchTerm: q.searchTerm } : {}), catalogType: "package" }, q.isListAll); }
  if (taxonomyDomain === "memberships") { const q = extractCatalogSearchQuery("membership", message); return result(/سعر|تكلف|كام|price|pricing/i.test(text) ? "membership_pricing" : "membership_lookup", .94, text, { ...(q.searchTerm ? { searchTerm: q.searchTerm } : {}), catalogType: "membership" }, q.isListAll); }
  if (page && /افتح|وديني|روح|navigate|open/i.test(text)) return result("site_navigation", .98, text, { pageId: page.id });
  if (/عرض|عروض|offer|discount|promo/i.test(text)) {
    const offerQuery = extractCatalogSearchQuery("offer", message);
    return offerQuery.isListAll ? result("offer_lookup", .94, text, {}, true) : result("offer_lookup", .94, text, { searchTerm: offerQuery.searchTerm }, false);
  }
  if (/مدرب|trainer|coach/i.test(text)) return result("trainer_lookup", .9, text);
  if (/(?:منتج|منتجات|متجر|شوب|store|shop|protein).*(?:تخسيس|دايت|weight loss)|(?:تخسيس|دايت|weight loss).*(?:منتج|منتجات|متجر|شوب|store|shop|protein)/i.test(text)) { const q = extractCatalogSearchQuery("product", message); return result("product_lookup", .96, text, q.searchTerm ? { searchTerm: q.searchTerm } : {}, q.isListAll); }
  if (/اخس|خساره الوزن|خسارة الوزن|قيمي اكلي|نظميلي اكلي|افضل وجبه بعد التمرين|زيادة لياقتي|ازيد لياقتي|اتمرن ازاي|تمرن ازاي|مبتدئ|مبتدئة|weight loss|fitness|workout/i.test(message) && !/(منتج|منتجات|متجر|الشوب|شوب|store|shop|protein)/i.test(message)) return result("general_fitness", .9, text);
  if (/مواعيد|ميعاد|امتى|بكره|بكرا|النهارده|اليوم|today|tomorrow|schedule|kick.?box|يوجا|yoga|بيلاتس|pilates/i.test(text)) { const q = extractCatalogSearchQuery("class", message); return result("class_schedule", .92, text, q.searchTerm ? { className: q.searchTerm } : {}, q.isListAll, { temporalFilter: /النهارده|اليوم|today/i.test(text) ? { date: "today" } : /بكره|بكرا|tomorrow/i.test(text) ? { date: "tomorrow" } : {} }); }
  if (/منتج|منتجات|متجر|شوب|store|shop|protein|بروتين|ملابس|تخسيس|دايت|ادوات رياضي/i.test(text)) { const q = extractCatalogSearchQuery("product", message); return result("product_lookup", .91, text, q.searchTerm ? { searchTerm: q.searchTerm } : {}, q.isListAll); }
  if (/اشتراك|اشتراكات|عضوي|عضويه|باقات|باقه|سعر الجيم|تكلفه الجيم|اسعار الجيم|membership|plans?|pricing|price/i.test(text) || context?.lastIntent === "pricing" && /شهري|سنوي|monthly|annual/i.test(text)) { const q = extractCatalogSearchQuery("membership", message); return result(/سعر|تكلف|كام|price|pricing/i.test(text) ? "membership_pricing" : "membership_lookup", .91, text, q.searchTerm ? { searchTerm: q.searchTerm } : {}, q.isListAll); }
  if (/اكل|غذا|سعرات|nutrition|diet/i.test(text)) return result("nutrition_general", .84, text);
  if (/تمرين|exercise|workout|عضلات|لياق/i.test(text)) return result("general_fitness", .8, text);
  const semantic = await classifyCoachIntent({ message, lastIntent: context?.lastIntent });
  if (semantic) return result(semantic.intent, semantic.confidence, text, semantic.entities, semantic.listAll);
  const legacy = detectCoachIntent(message);
  return legacy === "unknown" ? result("clarification_required", .35, text) : result("general_fitness", .6, text, { legacyIntent: legacy });
}

function understandingFromReading(reading: CoachRequestReading, text: string): CoachUnderstanding | null {
  const term = reading.searchTerm;
  const temporalFilter: ScheduleTemporalFilter = reading.day === "today" || reading.day === "tomorrow" ? { date: reading.day } : reading.day ? { weekday: reading.day } : {};
  const extra = { aiReading: true } as const;
  switch (reading.intent) {
    case "greeting": return result("club_information", reading.confidence, text, { ...extra, greeting: true });
    case "contact": return result("club_information", reading.confidence, text, { ...extra, contact: true });
    case "offers": return result("offer_lookup", reading.confidence, text, term ? { ...extra, searchTerm: term } : { ...extra }, !term);
    case "memberships": return result("membership_lookup", reading.confidence, text, term ? { ...extra, catalogType: "membership", searchTerm: term } : { ...extra, catalogType: "membership" }, !term);
    case "packages": return result("membership_lookup", reading.confidence, text, term ? { ...extra, catalogType: "package", searchTerm: term } : { ...extra, catalogType: "package" }, !term);
    case "recommend_plan": return result("membership_lookup", reading.confidence, text, { ...extra, recommend: true, ...(reading.goal ? { goal: reading.goal } : {}), ...(reading.budget ? { budgetMax: reading.budget } : {}) }, true);
    case "products": return result("product_lookup", reading.confidence, text, term ? { ...extra, searchTerm: term } : { ...extra }, !term);
    case "classes": return result("class_schedule", reading.confidence, text, term ? { ...extra, className: term } : { ...extra }, !term, { temporalFilter });
    case "trainers": return result("trainer_lookup", reading.confidence, text, term ? { ...extra, searchTerm: term } : { ...extra }, !term);
    case "nutritionist": return result("nutritionist_service", reading.confidence, text, { ...extra });
    case "goals": return result("goals_list", reading.confidence, text, { ...extra }, true);
    case "support": return result("support_request", reading.confidence, text, { ...extra });
    case "my_account": return result("account_summary", reading.confidence, text, { ...extra });
    case "my_membership": return result("account_membership", reading.confidence, text, { ...extra });
    case "my_bookings": return result("account_bookings", reading.confidence, text, { ...extra });
    case "general_fitness": return result("general_fitness", reading.confidence, text, { ...extra });
    case "nutrition_advice": return result("nutrition_general", reading.confidence, text, { ...extra });
    default: return null;
  }
}

// Loaded lazily so the rule-based reading keeps working even where these modules are unavailable (tests, outages).
async function readWithAi(message: string, context?: { lastIntent?: CoachIntent; lastDomain?: CoachDomain; lastEntities?: Record<string, string | number | boolean> }): Promise<CoachRequestReading | null> {
  try {
    const llm = await import("@/lib/ai-coach/llm");
    if (typeof llm.readCoachRequest !== "function") return null;
    let vocabulary = { classes: [] as string[], offers: [] as string[], memberships: [] as string[], packages: [] as string[], productCategories: [] as string[], goals: [] as string[] };
    try {
      const tools = await import("@/lib/ai-coach/catalog-tools");
      if (typeof tools.getCoachCatalogVocabulary === "function") vocabulary = await tools.getCoachCatalogVocabulary();
    } catch { /* names are a hint only */ }
    const reading = await llm.readCoachRequest({
      message,
      previous: context ? { intent: context.lastIntent ?? null, domain: context.lastDomain ?? null, entities: context.lastEntities ?? null } : null,
      vocabulary,
    });
    if (!reading) return null;
    // A name for plans, offers or products must exist in the club's lists; otherwise search everything
    // (an invented or leftover name would hide real results).
    const listFor: Partial<Record<CoachRequestReading["intent"], string[]>> = { memberships: vocabulary.memberships, packages: vocabulary.packages, offers: vocabulary.offers, products: [] };
    const names = listFor[reading.intent];
    if (reading.searchTerm && names) {
      const wanted = normalizeCatalogText(reading.searchTerm);
      const known = names.some((name) => { const n = normalizeCatalogText(name); return n.includes(wanted) || wanted.includes(n); });
      if (!known && reading.intent !== "products") {
        // Customers don't know the section: a name that is a membership, a package or an offer
        // moves the reading there. A name that is nowhere is kept (if she said it), so the coach can
        // look it up across the site and say plainly when it doesn't exist — not list everything.
        const lists = { memberships: vocabulary.memberships, packages: vocabulary.packages, offers: vocabulary.offers } as const;
        const other = (Object.keys(lists) as Array<keyof typeof lists>).find((key) => key !== reading.intent && lists[key].some((name) => { const n = normalizeCatalogText(name); return n.includes(wanted) || wanted.includes(n); }));
        if (other) reading.intent = other;
      }
      // The named item must come from her words (or the item she was just talking about). A name she never said
      // (e.g. "اشتراك شهري" for "وايه الاشتراكات") would silently hide most results.
      const said = normalizeCatalogText(`${message} ${Object.values(context?.lastEntities ?? {}).filter((v) => typeof v === "string").join(" ")}`);
      const ownWords = normalizeCatalogText(reading.searchTerm).split(" ").filter((word) => word.length > 2 && !["اشتراك", "اشتراكات", "الاشتراك", "باقه", "الباقه", "عرض", "العرض"].includes(word));
      if (reading.searchTerm && ownWords.length && !ownWords.some((word) => said.includes(word))) reading.searchTerm = "";
    }
    // "Which class is best for weight loss" asks for classes, not a plan.
    if (reading.intent === "recommend_plan" && /(?:كلاس|حصه|حصص|class)/.test(normalizeCatalogText(message))) {
      reading.intent = "classes";
      if (!reading.searchTerm && /خس|نحاف|تنحيف|رشاق/.test(reading.goal)) reading.searchTerm = "تخسيس";
    }
    return reading;
  } catch {
    return null;
  }
}
