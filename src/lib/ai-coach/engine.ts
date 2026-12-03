import { getCurrentAppUser } from "@/lib/app-session";
import {
  createDefaultContext,
  getNextStage,
  isNegativeReply,
  isPositiveReply,
  parseCoachContext,
  parseQuestionnaireAnswer,
  QUESTION_TEXT,
  serializeCoachContext,
  startQuestionnaire,
} from "@/lib/ai-coach/context";
import {
  buildCheckInReply,
  buildFoodCheckReply,
  buildIntentReply,
  buildMembershipAssessmentReply,
  buildOfferLookupReply,
  buildQuestionPrompt,
  buildWelcomeMessage,
  matchKnowledge,
  isStrongKnowledgeMatch,
} from "@/lib/ai-coach/fallback";
import { detectSafetyFlags } from "@/lib/ai-coach/guards";
import { detectCoachIntent } from "@/lib/ai-coach/intents";
import { phraseCoachReply } from "@/lib/ai-coach/llm";
import { formatTime12Hour } from "@/lib/time-format";
import {
  buildAdvancedNudge,
  createAdvancedCheckIn,
  logAdvancedCoachEvent,
  parseAdvancedCheckIn,
  persistQuestionnaireProfile,
} from "@/lib/ai-coach/advanced";
import { buildQuickActions } from "@/lib/ai-coach/quick-actions";
import { recommendClasses, recommendMembership } from "@/lib/ai-coach/recommender";
import { getCoachToolContext } from "@/lib/ai-coach/tool-registry";
import { appendCoachOfferEligibilityNote, asksOfferEndDate, formatCoachOfferEnd, getPublicScheduleReadState, searchActiveOffers, searchClassSchedule } from "@/lib/ai-coach/catalog-tools";
import { extractCatalogSearchQuery, normalizeCatalogText } from "@/lib/catalog-query";
import { shouldUseCoachOfferReply } from "@/lib/ai-coach/offer-intent";
import { isCoachSmartModeEnabled } from "@/lib/ai-coach/config";
import { isCoachDebugEnabled } from "@/lib/ai-coach/config";
import { createCoachDebugTrace } from "@/lib/ai-coach/debug";
import { understandCoachMessage, type CoachUnderstanding } from "@/lib/ai-coach/understanding";
import { COACH_PAGES, findCoachPage, pageAction } from "@/lib/ai-coach/page-registry";
import { siteTourCommand, siteTourPages, tourNarration } from "@/lib/ai-coach/site-tour";
import type {
  CoachConversationContext,
  CoachIntent,
  CoachLang,
  CoachPublicClass,
  CoachSiteSnapshot,
  CoachStructuredReply,
} from "@/lib/ai-coach/types";
import { db } from "@/lib/db";
import { ringSupportResponders } from "@/lib/support-call";
import { findConservativeSemanticStaticKnowledge, findExactApprovedStaticKnowledge } from "@/lib/ai-coach/shared-knowledge-cache";

type ChatSessionWithRelations = Awaited<ReturnType<typeof getSessionWithRelations>>;

// Flattens class schedules into one list sorted by date and time, e.g. "- الثلاثاء ١ ديسمبر · ٩:٠٠ ص · التخسيس مع كوتش سارة".
export function formatScheduleLines(classes: CoachPublicClass[], lang: CoachLang, limit: number) {
  const items = classes.flatMap((row) => (row.schedules ?? []).map((schedule) => ({ name: row.name, trainer: row.trainer, date: new Date(schedule.date), time: String(schedule.time ?? ""), spots: Number(schedule.availableSpots ?? 1) })));
  items.sort((a, b) => a.date.getTime() - b.date.getTime() || a.time.localeCompare(b.time));
  const dayFormat = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "ar-EG", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Cairo" });
  return items.slice(0, limit).map((item) => {
    const time = formatTime12Hour(item.time, { locale: lang === "en" ? "en-US" : "ar-EG" });
    const trainer = item.trainer ? (lang === "en" ? ` with ${item.trainer}` : ` مع ${item.trainer}`) : "";
    const full = item.spots <= 0 ? (lang === "en" ? " (full)" : " (مكتمل)") : "";
    return `- ${dayFormat.format(item.date)} · ${time} · ${item.name}${trainer}${full}`;
  }).join("\n");
}

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wantsLiveSupport(text: string) {
  const normalized = normalize(text);
  return /(موظف|خدمه عملاء|دعم|بشر|اكلم موظف|التحدث مع موظف|human|live support)/.test(normalized);
}

async function getSessionWithRelations(sessionId: string) {
  return db.chatSession.findUnique({
    where: { id: sessionId },
    include: {
      messages: { orderBy: { createdAt: "asc" } },
      recommendedMembership: true,
      assignedTo: { select: { id: true, name: true, email: true, role: true } },
    },
  });
}

async function createBotMessage(sessionId: string, content: string, metadata?: Record<string, unknown>) {
  await db.chatMessage.create({
    data: {
      sessionId,
      senderType: "bot",
      senderName: "AI Coach",
      content,
      metadata: metadata ? JSON.stringify({ ...metadata, quickActions: undefined }) : null,
    },
  });
}

export async function transferToLiveSupport(sessionId: string, lang: CoachLang) {
  const support = await db.user.findFirst({
    where: { role: { in: ["admin", "staff"] }, supportPresence: { isOnline: true } },
    include: { supportPresence: true },
    orderBy: { createdAt: "asc" },
  });

  await db.chatSession.update({
    where: { id: sessionId },
    data: { mode: "live", status: "live", assignedToId: support?.id ?? null, lastMessageAt: new Date() },
  });

  await db.chatMessage.create({
    data: {
      sessionId,
      senderType: "system",
      senderName: lang === "en" ? "System" : "النظام",
      // Marks the moment the customer asked for staff, so admin devices know which request is ringing.
      metadata: JSON.stringify({ kind: "support_call" }),
      content: support
        ? lang === "en"
          ? `Your conversation was transferred to ${support.name || support.email || "support"} and they will reply soon.`
          : `تم تحويل المحادثة إلى ${support.name || support.email || "موظفة الدعم"} وسيتم الرد عليكِ قريبًا.`
        : lang === "en"
          ? "Your request was registered. No support agent is online right now — you will be answered when available."
          : "تم تسجيل طلبك. لا توجد موظفة متاحة الآن وسيتم الرد عند التوفر.",
    },
  });

  // Ring staff phones / laptops like an incoming call. Never let a push failure break the chat.
  try {
    const ringed = await db.chatSession.findUnique({ where: { id: sessionId }, select: { visitorName: true } });
    void ringSupportResponders({ sessionId, customerName: ringed?.visitorName ?? null }).catch((error: unknown) => {
      console.warn("[SUPPORT_CALL_RING]", error instanceof Error ? error.message : "failed");
    });
  } catch {
    /* ringing is best-effort */
  }
}

async function closeConversation(sessionId: string, context: CoachConversationContext) {
  const nextContext = { ...context, questionnaire: { stage: "done" as const, answers: {}, awaitingContinuation: false } };
  await db.chatSession.update({
    where: { id: sessionId },
    data: { status: "resolved", mode: "bot", recommendedMembershipId: null, context: serializeCoachContext(nextContext), lastMessageAt: new Date() },
  });
  await createBotMessage(
    sessionId,
    context.lang === "en"
      ? "This conversation is closed. If you send a new message, I will start a fresh conversation with you."
      : "تم إنهاء المحادثة الحالية. إذا أرسلتِ رسالة جديدة سأبدأ معكِ محادثة جديدة.",
    { closeSession: true },
  );
}

async function phraseStructuredReply(args: {
  lang: CoachLang;
  intent: CoachIntent;
  userMessage: string;
  draft: string;
  facts: string[];
  knowledgeEntry?: import("@/lib/ai-coach/types").CoachKnowledgeEntry | null;
}): Promise<{ text: string; usedAI: boolean }> {
  if (args.knowledgeEntry?.isMandatory || args.knowledgeEntry?.allowParaphrasing === false) {
    return { text: args.knowledgeEntry.answer, usedAI: false };
  }
  if (!isCoachSmartModeEnabled()) return { text: args.draft, usedAI: false };
  const phrased = await phraseCoachReply({ ...args, knowledge: args.knowledgeEntry, allowGeneralFitness: args.intent === "unknown" || args.intent === "faq" || args.intent === "class_recommendation" });
  return { text: phrased ?? args.draft, usedAI: Boolean(phrased) };
}

// ─── Quick action helper ──────────────────────────────────────────────────────

function buildActions(
  snapshot: CoachSiteSnapshot,
  intent: CoachIntent | undefined,
  context: CoachConversationContext,
  liveMode = false,
) {
  const attendance = snapshot.account.attendanceStats;
  return buildQuickActions({
    lang: snapshot.account.authenticated ? context.lang : context.lang,
    authenticated: snapshot.account.authenticated,
    intent,
    supportOnline: snapshot.supportOnline,
    liveMode,
    profile: snapshot.coachProfile,
    hasMembership: Boolean(snapshot.account.membership),
    hasUpcomingBooking: Boolean(snapshot.account.upcomingBookingDate),
    checkInDue: isCheckInDue(snapshot),
    attendanceLow: isAttendanceLow(attendance),
  });
}

function isCheckInDue(snapshot: CoachSiteSnapshot): boolean {
  if (!snapshot.coachProfile) return false;
  if (snapshot.recentCheckIns.length === 0) return true;
  const days = Math.floor(
    (Date.now() - new Date(snapshot.recentCheckIns[0].createdAt).getTime()) / (1000 * 60 * 60 * 24),
  );
  return days >= 14;
}

function isAttendanceLow(stats: CoachSiteSnapshot["account"]["attendanceStats"] | undefined): boolean {
  if (!stats) return false;
  return stats.daysSinceLastAttended !== null && stats.daysSinceLastAttended > 10;
}

// ─── Questionnaire ────────────────────────────────────────────────────────────

async function handleQuestionnaireFlow(args: {
  sessionId: string;
  context: CoachConversationContext;
  userMessage: string;
  lang: CoachLang;
  userId: string | null;
}): Promise<CoachStructuredReply | null> {
  const { sessionId, context, userMessage, lang, userId } = args;
  const questionnaire = context.questionnaire;

  if (questionnaire.stage === "done" && questionnaire.awaitingContinuation) {
    if (isPositiveReply(userMessage)) {
      const nextContext: CoachConversationContext = { ...context, questionnaire: { ...questionnaire, awaitingContinuation: false } };
      await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), status: "open", lastMessageAt: new Date() } });
      return {
        intent: "membership_recommendation",
        text: lang === "en"
          ? "Sure. I am still with you. Ask me about classes, pricing, bookings, offers, or support."
          : "أكيد. أنا معكِ. تقدري تسألي عن الكلاسات أو الأسعار أو الحجز أو العروض أو الدعم.",
        facts: [],
        quickActions: [],
      };
    }
    if (isNegativeReply(userMessage)) {
      await closeConversation(sessionId, context);
      return { intent: "membership_recommendation", text: "", facts: [], quickActions: [], closeSession: true };
    }
    return {
      intent: "membership_recommendation",
      text: lang === "en"
        ? "If you want to continue, reply yes. If you want to end this conversation, reply no."
        : "إذا كنتِ تريدين الاستمرار اكتبي نعم، وإذا أردتِ إنهاء المحادثة اكتبي لا.",
      facts: [],
      quickActions: [],
    };
  }

  if (questionnaire.stage === "idle") {
    const nextContext = startQuestionnaire(context);
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() } });
    return { intent: "membership_recommendation", text: buildQuestionPrompt(lang, "goal"), facts: [], quickActions: [] };
  }

  if (questionnaire.stage === "done") return null;

  const parsedAnswer = parseQuestionnaireAnswer(questionnaire.stage, userMessage);
  if (typeof parsedAnswer === "undefined") return null;

  const nextAnswers = { ...questionnaire.answers, [questionnaire.stage]: parsedAnswer };
  const nextStage = getNextStage(questionnaire.stage);

  if (nextStage === "done") {
    const { snapshot } = await getCoachToolContext({ intent: "membership_recommendation", message: userMessage, lang, userId });
    const membership = recommendMembership(nextAnswers, snapshot.memberships, snapshot.coachProfile);
    const safetyFlags = detectSafetyFlags(userMessage);
    const draft = buildMembershipAssessmentReply({ lang, answers: nextAnswers, membership, safetyFlags, profile: snapshot.coachProfile });

    const nextContext: CoachConversationContext = {
      ...context,
      questionnaire: { stage: "done", answers: nextAnswers, awaitingContinuation: true },
      lastIntent: "membership_recommendation",
    };

    await db.chatSession.update({
      where: { id: sessionId },
      data: { context: serializeCoachContext(nextContext), recommendedMembershipId: membership?.id ?? null, status: "open", lastMessageAt: new Date() },
    });

    await persistQuestionnaireProfile(userId, sessionId, nextAnswers);

    const { text, usedAI } = await phraseStructuredReply({
      lang,
      intent: "membership_recommendation",
      userMessage,
      draft,
      facts: membership ? [`membership=${membership.name}`, `price=${membership.price}`] : [],
    });

    logAdvancedCoachEvent({ sessionId, intent: "membership_recommendation", usedAI, outcome: membership ? "membership_recommended" : "no_membership" });

    return {
      intent: "membership_recommendation",
      text,
      facts: membership ? [membership.name, String(membership.price)] : [],
      quickActions: [],
      recommendedMembershipId: membership?.id ?? null,
      usedAI,
    };
  }

  const nextContext: CoachConversationContext = {
    ...context,
    questionnaire: { stage: nextStage, answers: nextAnswers, awaitingContinuation: false },
    lastIntent: "membership_recommendation",
  };
  await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() } });
  return { intent: "membership_recommendation", text: QUESTION_TEXT[lang][nextStage], facts: [], quickActions: [] };
}

// ─── Main reply builder ───────────────────────────────────────────────────────

async function buildDeterministicReply(args: {
  sessionId: string;
  userMessage: string;
  intent: CoachIntent;
  lang: CoachLang;
  context: CoachConversationContext;
  messageCount: number;
  understanding?: CoachUnderstanding;
}): Promise<CoachStructuredReply> {
  const { sessionId, userMessage, intent, lang, context, messageCount, understanding } = args;
  const user = await getCurrentAppUser().catch(() => null);
  const tourPages = siteTourPages(Boolean(user?.id));
  const tourCommand = siteTourCommand(userMessage);
  if (understanding?.intent === "site_tour" || (context.tour?.active && (tourCommand || understanding?.intent === "site_navigation"))) {
    const current = context.tour?.currentStep ?? 0;
    const requestedPage = typeof understanding?.extractedEntities.pageId === "string" ? understanding.extractedEntities.pageId : null;
    const directIndex = requestedPage ? tourPages.findIndex((page) => page.id === requestedPage) : -1;
    const next = directIndex >= 0 ? directIndex : tourCommand === "next" ? current + 1 : tourCommand === "previous" ? Math.max(0, current - 1) : current;
    if (tourCommand === "stop") {
      const nextContext = { ...context, tour: { currentStep: current, totalSteps: tourPages.length, active: false } };
      await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() } });
      return { intent: "faq", text: lang === "ar" ? "تمام، وقفت الجولة. قوليلي تحبي تفتحي أي قسم؟" : "Okay, I stopped the tour. Which section would you like to open?", facts: [], quickActions: [], sourceType: "live_site_data", confidence: 1, metadata: { tour: nextContext.tour } };
    }
    if (!tourPages.length || next >= tourPages.length) {
      const nextContext = { ...context, tour: { currentStep: tourPages.length, totalSteps: tourPages.length, active: false } };
      await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() } });
      return { intent: "faq", text: lang === "ar" ? "كده خلصنا الجولة. تحبي أفتح لك أي قسم؟" : "That completes the tour. Which section would you like to open?", facts: [], quickActions: [], sourceType: "live_site_data", confidence: 1, metadata: { tour: nextContext.tour } };
    }
    const page = tourPages[next];
    const nextContext = { ...context, tour: { currentStep: next, totalSteps: tourPages.length, active: true } };
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() } });
    return { intent: "faq", text: tourNarration(page, lang, understanding?.intent === "site_tour"), facts: [], quickActions: [{ id: "tour-next", label: lang === "ar" ? "التالي" : "Next", prompt: lang === "ar" ? "التالي" : "next" }, { id: "tour-prev", label: lang === "ar" ? "السابق" : "Previous", prompt: lang === "ar" ? "السابق" : "previous" }, { id: "tour-stop", label: lang === "ar" ? "وقفي الجولة" : "Stop tour", prompt: lang === "ar" ? "وقفي الجولة" : "stop tour" }], sourceType: "live_site_data", confidence: 1, actions: [pageAction(page, lang)], metadata: { tour: nextContext.tour } };
  }
  if (understanding?.intent === "forbidden_write_action") {
    return { intent: "privacy_guard", text: lang === "en" ? "I can’t make changes to balances, memberships, prices, schedules, or permissions. I can help you find the right page or contact support." : "مقدرش أعدّل رصيد أو نقاط أو اشتراك أو سعر أو جدول أو صلاحيات. أقدر أساعدك توصلي للصفحة المناسبة أو الدعم.", facts: [], quickActions: [], sourceType: "policy_guard", confidence: 1, metadata: { fallbackUsed: false, understanding } };
  }
  // Greetings and "where are you / your number / your hours" get a real answer instead of "do you mean...?".
  const plainQuestion = normalizeCatalogText(userMessage);
  const aiReading = understanding?.extractedEntities.aiReading === true;
  const isGreeting = understanding?.extractedEntities.greeting === true || /^(?:اهلا|اهلين|السلام|سلام|مرحبا|هاي|هالو|ازيك|ازيكم|صباح|مساء|hi|hello|hey)\b/.test(plainQuestion) && plainQuestion.split(" ").length <= 5;
  const asksContact = understanding?.extractedEntities.contact === true || !aiReading && /(?:عنوان|مكانكم|مكانه|فين النادي|فين الجيم|انتو فين|انتم فين|لوكيشن|location|address|الخريطه|ازاي اوصل|بتفتحوا|بتقفلوا|مواعيد العمل|ساعات العمل|رقمكم|رقم التليفون|تليفون|واتساب|واتس|اتصل|phone|hours)/.test(plainQuestion) && !/(?:كلاس|حصص|الجدول)/.test(plainQuestion);
  if (asksContact) {
    const contactRow = await db.siteContent.findFirst({ where: { section: "contact" }, select: { content: true } }).catch(() => null);
    let contact: Record<string, unknown> = {};
    try { contact = contactRow?.content ? JSON.parse(contactRow.content) as Record<string, unknown> : {}; } catch { contact = {}; }
    const pick = (...keys: string[]) => { for (const key of keys) { const value = contact[key]; if (typeof value === "string" && value.trim()) return value.trim(); } return ""; };
    const address = lang === "en" ? pick("addressEn", "address") : pick("address");
    const hours = lang === "en" ? pick("hoursEn", "hours") : pick("hours");
    const phone = pick("phone", "whatsapp", "mobile");
    const lines = [
      address && (lang === "en" ? `Address: ${address}` : `العنوان: ${address}`),
      hours && (lang === "en" ? `Opening hours: ${hours}` : `مواعيد العمل: ${hours}`),
      phone && (lang === "en" ? `Phone / WhatsApp: ${phone}` : `التليفون / واتساب: ${phone}`),
    ].filter(Boolean);
    const text = lines.length
      ? (lang === "en" ? "Here are our details:\n" : "دي بياناتنا:\n") + lines.join("\n")
      : (lang === "en" ? "Our contact details are on the contact section of the site, or I can connect you to the team." : "بيانات التواصل موجودة في قسم تواصل معانا في الموقع، ولو تحبي أوصلك بفريق الدعم.");
    return { intent: "faq", text, facts: [], quickActions: [], sourceType: "live_site_data", confidence: lines.length ? 0.95 : 0.6 };
  }
  if (isGreeting && (understanding?.extractedEntities.greeting === true || understanding?.intent === "clarification_required" || understanding?.intent === "general_fitness" || understanding?.intent === "out_of_scope")) {
    return { intent: "greeting", text: lang === "en" ? "Hi! How can I help you today? I can show you offers, memberships, today's classes, or help you pick what suits your goal." : "أهلًا بيكي! أقدر أساعدك إزاي النهارده؟ أوريكي العروض، أو الاشتراكات، أو مواعيد الكلاسات النهارده، أو أساعدك تختاري الأنسب لهدفك.", facts: [], quickActions: [], sourceType: "safe_fallback", confidence: 0.9 };
  }
  if (understanding?.intent === "clarification_required") {
    return { intent: "unknown", text: lang === "en" ? "Do you mean memberships, products, classes, or offers?" : "تقصدِي الاشتراكات، المنتجات، الكلاسات، ولا العروض؟", facts: [], quickActions: [], sourceType: "safe_fallback", confidence: understanding.confidence, metadata: { fallbackUsed: false, clarificationQuestion: true, understanding } };
  }
  if (understanding?.intent === "site_navigation") {
    const requestedPageId = typeof understanding.extractedEntities.pageId === "string" ? understanding.extractedEntities.pageId : null;
    const page = (requestedPageId ? COACH_PAGES.find((item) => item.id === requestedPageId) : null) ?? findCoachPage(userMessage) ?? (understanding.contextReference ? COACH_PAGES.find((item) => item.id === context.lastActionTarget || item.id === context.lastDomain) ?? null : null);
    if (page && (!page.requiredAuth || user?.id)) return { intent: "faq", text: lang === "en" ? `Sure — I can take you to ${page.description}.` : `طبعًا، هفتح لك ${page.description}.`, facts: [], quickActions: [], sourceType: "live_site_data", confidence: understanding.confidence, actions: [pageAction(page, lang)], metadata: { fallbackUsed: false, understanding } };
    if (page?.requiredAuth) return { intent: "account_summary", text: lang === "en" ? "Please sign in first to open your account." : "سجّلي دخولك الأول علشان أفتح لك حسابك.", facts: [], quickActions: [], sourceType: "policy_guard", confidence: 1, actions: [{ type: "open_page", label: lang === "en" ? "Sign in" : "تسجيل الدخول", url: "/login" }] };
  }
  if (intent === "privacy_guard") {
    return { intent, text: lang === "en" ? "I can’t show another user’s data. I can help with your own account after you sign in." : "مقدرش أعرض بيانات أي مستخدم تاني حفاظًا على الخصوصية، لكن أقدر أساعدك في بيانات حسابك إنتِ بعد تسجيل الدخول.", facts: [], quickActions: [], sourceType: "policy_guard", confidence: 1, requiresEscalation: false, metadata: { usedTools: [], fallbackUsed: false, fallbackReason: "privacy_guard" } };
  }
  const safetyFlags = detectSafetyFlags(userMessage);
  if (safetyFlags.hasUrgentSymptom) {
    return { intent: "faq", text: lang === "en" ? "Please stop exercising for now and seek urgent medical assessment, especially for chest pain, fainting, severe pain, or trouble breathing. I can’t assess emergencies in chat." : "وقفي التمرين دلوقتي واطلبي تقييم طبي عاجل، خصوصًا مع ألم صدر أو إغماء أو ألم شديد أو صعوبة في التنفس. ماينفعش أقيّم الحالات الطارئة من الشات.", facts: [], quickActions: [], sourceType: "safe_fallback", confidence: 0.95, requiresEscalation: true };
  }
  if ((understanding?.intent === "general_fitness" && intent !== "weight_context") || understanding?.intent === "nutrition_general" || understanding?.intent === "workout_recommendation") {
    const q = userMessage.toLowerCase();
    const text = /قيمي اكلي|قيمى اكلي|evaluate my food/.test(q)
      ? (lang === "ar" ? "أكيد. اكتبي أكلتِ إيه اليوم والكميات التقريبية وطريقة التحضير، وأنا أقيّمه بشكل عام." : "Sure. Tell me what you ate, approximate portions, and how it was prepared.")
      : /فراخ|دجاج|رز|سلط/.test(q)
        ? (lang === "ar" ? "وجبة كويسة عمومًا: الفراخ مصدر بروتين، والرز طاقة، والسلطة تضيف أليافًا. حسّنيها بضبط كمية الرز حسب هدفك وإضافة خضار أكثر، ومن غير كميات ما ينفعش أحسب سعرات بدقة." : "This is generally a balanced meal: protein, carbs, and vegetables. Portion the rice for your goal; I cannot calculate calories accurately without quantities.")
        : /اخس|خساره الوزن|خسارة الوزن|weight loss/.test(q)
          ? (lang === "ar" ? "ابدئي بخطوات ثابتة: وجبات فيها بروتين وخضار، قللي المشروبات السكرية والوجبات شديدة المعالجة، امشي أو اتمرني بانتظام، ونامي كويس. لو عايزة خطة مخصصة ابعتي الطول والوزن والعمر والنشاط والهدف." : "Start with protein and vegetables at meals, fewer sugary drinks and ultra-processed foods, regular activity, and good sleep. Share height, weight, age, activity, and goal for personalization.")
          : /مبتدئ|مبتدئة|اتمرن ازاي|تمرن ازاي|workout/.test(q)
            ? (lang === "ar" ? "لو مبتدئة، ابدئي 3 أيام أسبوعيًا: 5–10 دقائق إحماء، تمارين جسم كامل بسيطة، ثم مشي خفيف. زوّدي الحمل تدريجيًا ووقفي عند ألم حاد. أقدر كمان أرشح لك الكلاسات المناسبة." : "As a beginner, start three days weekly with a warm-up, simple full-body work, and light walking. Increase gradually and stop for sharp pain.")
            : (lang === "ar" ? "أقدر أساعدك بإرشاد رياضي وغذائي عام وآمن. قوليلي هدفك ومستواك وأي ظروف صحية مهمة لو تحبي نصيحة أدق." : "I can help with safe general fitness and nutrition guidance. Tell me your goal, level, and any important health considerations for more tailored advice.");
    const phrased = understanding?.requiresModel ? await phraseStructuredReply({ lang, intent, userMessage, draft: text, facts: [] }) : { text, usedAI: false };
    return { intent: "faq", text: phrased.text || text, usedAI: phrased.usedAI, facts: [], quickActions: [], sourceType: "general_fitness", confidence: .9, actions: safetyFlags.hasRisk ? [pageAction(COACH_PAGES.find((page) => page.id === "nutritionist")!, lang)] : [], requiresEscalation: safetyFlags.hasRisk };
  }
  // R19 D138 authenticated memory recall.
  // Never reuse another customer's session, raw chat text,
  // expired offers, historical prices, or unverified eligibility.
  const asksRememberedInterests =
    /(?:فاكر|فاكره|فاكرة|فاكراني|افتكر|تفتكر|متذكر|remember).*(?:اهتمام|مهتم|سالت|سألت|عرض|عروض|interested|offer|interest)/i.test(userMessage);

  if (asksRememberedInterests) {
    const memoryAction: { type: "open_page"; label: string; url: "/coach-memory" }[] = [{
      type: "open_page" as const,
      label: lang === "en" ? "Memory settings" : "إعدادات الذاكرة",
      url: "/coach-memory",
    }];

    if (!user?.id) {
      return {
        intent: "faq",
        text: lang === "en"
          ? "Please sign in to access your saved interests."
          : "سجّلي الدخول الأول علشان أقدر أراجع اهتماماتك المحفوظة.",
        facts: [],
        quickActions: [],
        actions: [{
          type: "open_page" as const,
          label: lang === "en" ? "Sign in" : "تسجيل الدخول",
          url: "/login",
        }],
      };
    }

    try {
      const { readMyCoachMemory } = await import(
        "@/lib/ai-coach/customer-memory-store"
      );

      const interests = await readMyCoachMemory();
      const offerIds = [...new Set(
        interests
          .filter((item) => item.domain === "offers")
          .map((item) => item.entityId)
      )];

      if (offerIds.length === 0) {
        return {
          intent: "faq",
          text: lang === "en"
            ? "I don't have any saved offer interests for your account yet. You can manage memory in settings."
            : "مش عندي اهتمامات محفوظة بعروض لحسابك حاليًا. تقدري تتحكمي في الذاكرة من الإعدادات.",
          facts: [],
          quickActions: [],
          actions: memoryAction,
        };
      }

      const { activePublicOfferWhere } = await import("@/lib/offers");

      const visibleOffers = await db.offer.findMany({
        where: {
          ...activePublicOfferWhere(),
          id: { in: offerIds },
        },
        select: { id: true, title: true, titleEn: true },
      });

      const byId = new Map(visibleOffers.map((offer) => [offer.id, offer]));

      const names = offerIds.flatMap((id) => {
        const offer = byId.get(id);
        if (!offer) return [];
        return [
          lang === "en"
            ? (offer.titleEn || offer.title)
            : offer.title,
        ];
      });

      const text = names.length
        ? (
          lang === "en"
            ? `You previously showed interest in these offers, which are still visible: ${names.join(", ")}. I can check their current details if you'd like.`
            : `أنتِ كنتِ مهتمة بالعروض دي، ولسه ظاهرة حاليًا: ${names.join("، ")}. لو تحبي أراجع تفاصيلها وأسعارها الحالية أقدر أساعدك.`
        )
        : (
          lang === "en"
            ? "Your previously saved offers are no longer visible as active offers. I can show you current alternatives."
            : "العروض اللي كانت محفوظة في اهتماماتك مش ظاهرة كعروض نشطة حاليًا. أقدر أعرّفك بالعروض المتاحة دلوقتي."
        );

      return {
        intent: "faq",
        text,
        facts: [],
        quickActions: [],
        actions: memoryAction,
      };
    } catch {
      return {
        intent: "faq",
        text: lang === "en"
          ? "I can't access your saved interests right now. Please try again later."
          : "مش قادر أوصل لاهتماماتك المحفوظة حاليًا. جرّبي مرة تانية بعد شوية.",
        facts: [],
        quickActions: [],
        actions: memoryAction,
      };
    }
  }
  const isPersonalQuestion = intent === "account_summary" || /رقم.*(تليفون|هاتف)|دفع|حجز|اشتراكي|عضويتي|رصيدي|نقاطي|my (membership|account|booking|payment|phone)/i.test(userMessage);
  if (!isPersonalQuestion) {
    const exactSharedKnowledge = await findExactApprovedStaticKnowledge(userMessage, lang);
    if (exactSharedKnowledge) return { intent: "faq", text: exactSharedKnowledge.answer, facts: [], quickActions: [], sourceType: "knowledge_base", confidence: exactSharedKnowledge.confidence ?? 1, metadata: { usedTools: [], fallbackUsed: false, sharedKnowledge: "exact" } };
  }
  const resolvedToolMessage = typeof understanding?.extractedEntities.searchTerm === "string" ? understanding.extractedEntities.searchTerm : typeof understanding?.extractedEntities.className === "string" ? understanding.extractedEntities.className : understanding?.listAll ? "" : userMessage;
  const scheduleTemporalFilter = understanding?.temporalFilter;
  const toolContext = await getCoachToolContext({ intent, message: resolvedToolMessage, lang, userId: user?.id ?? null, sort: understanding?.sort, temporalFilter: scheduleTemporalFilter && Object.keys(scheduleTemporalFilter).length ? scheduleTemporalFilter : undefined, catalogType: understanding?.extractedEntities.catalogType === "package" ? "package" : "membership" });
  const snapshot = toolContext.snapshot;
  const profile = snapshot.coachProfile;
  const attendance = snapshot.account.attendanceStats;
  if (!isPersonalQuestion) {
    const semanticSharedKnowledge = await findConservativeSemanticStaticKnowledge(userMessage, lang);
    if (semanticSharedKnowledge) return { intent: "faq", text: semanticSharedKnowledge.answer, facts: [], quickActions: [], sourceType: "knowledge_base", confidence: semanticSharedKnowledge.confidence ?? 0.88, metadata: { usedTools: toolContext.usedTools, fallbackUsed: false, sharedKnowledge: "semantic" } };
  }
  const knowledgeEntry = matchKnowledge(userMessage, snapshot.knowledge);
  if (intent === "account_summary" && !user?.id) {
    return { intent, text: lang === "en" ? "Please sign in first, then I can show your balance and reward points." : "سجّلي دخولك الأول، وبعدها أقدر أقولك رصيدك ونقاطك.", facts: [], quickActions: [], sourceType: "policy_guard", confidence: 1, actions: [{ type: "open_page", label: lang === "en" ? "Sign in" : "تسجيل الدخول", url: "/login" }], requiresEscalation: false, metadata: { usedTools: toolContext.usedTools, fallbackUsed: false, fallbackReason: "unauthenticated" } };
  }
  const hasLiveKnowledgeConflict = Boolean(knowledgeEntry && toolContext.usedTools.some((tool) => tool !== "getKnowledge") && /[0-9٠-٩]/.test(knowledgeEntry.answer));
  const baseContext = { ...context, nudgeShownCount: context.nudgeShownCount ?? 0 };

  // Catalog answers always come from bounded, read-only tools at request time.
  // Do this before any optional LLM phrasing so stale prompt data cannot win.
  const normalizedQuestion = userMessage.toLowerCase();
  const asksOwnMembership = /اشتراكي|باقي لي|ينتهي امتي|عضويتي|my membership|remaining sessions/i.test(normalizedQuestion);
  // When the AI reader understood the message, its reading decides the topic; keyword guesses are only the fallback.
  const aiRead = understanding?.extractedEntities.aiReading === true;
  const asksOffer = aiRead ? intent === "offer_lookup" : shouldUseCoachOfferReply(intent, normalizedQuestion);
  // Arabic-normalized copy (ة→ه, أ→ا, ى→ي) so "باقة" and "باقه" match the same way.
  const arabicQuestion = normalizeCatalogText(userMessage);
  const asksSchedule = aiRead ? intent === "schedule_lookup" : /مواعيد|ميعاد|بعد الساعه|schedule|today/i.test(normalizedQuestion) || intent === "schedule_lookup";
  // "العروض المميزة" asks for the featured offers, not for a recommendation interview.
  const asksFeaturedOffers = /مميز|featured/i.test(arabicQuestion) && /عرض|عروض|offer/i.test(arabicQuestion);
  const asksRecommendation = aiRead ? understanding?.extractedEntities.recommend === true : !asksFeaturedOffers && /رشح|ترشيح|انسب|مناسب|مميز|اعرض.*(?:اشتراك|باقه)|(?:اشتراك|باقه).*هدف|recommend|best|suitable/i.test(arabicQuestion);
  const statedGoal = typeof understanding?.extractedEntities.goal === "string" ? understanding.extractedEntities.goal : "";
  const wantsWeightLoss = /تخسيس|اخس|خساره الوزن|حرق دهون|weight loss/i.test(normalizedQuestion) || /خس|نحاف|تنحيف|رشاق|weight loss/i.test(statedGoal) || baseContext.lastTopic === "weight_loss";
  if (!toolContext.toolsEnabled && (intent === "product_recommendation" || intent === "product_discount" || asksOwnMembership || asksRecommendation || asksOffer || asksSchedule || intent === "pricing")) {
    return { intent, text: lang === "en" ? "Live FitZone data is unavailable right now, but I can still help with general fitness guidance or a published policy." : "بيانات FitZone المباشرة مش متاحة دلوقتي، لكن أقدر أساعدك بنصيحة رياضية عامة أو بمعلومة منشورة.", facts: [], quickActions: buildActions(snapshot, intent, baseContext), sourceType: "safe_fallback", confidence: 0.6, metadata: { usedTools: toolContext.usedTools, fallbackUsed: true } };
  }
  if (knowledgeEntry && !isPersonalQuestion && isStrongKnowledgeMatch(userMessage, knowledgeEntry)) {
    await updateContext(sessionId, baseContext, "faq");
    return { intent: "faq", text: knowledgeEntry.answer, facts: [], quickActions: [], sourceType: knowledgeEntry.isMandatory ? "mandatory_knowledge" : "knowledge_base", confidence: 0.95, metadata: { usedTools: toolContext.usedTools, fallbackUsed: false, knowledgeEntryId: knowledgeEntry.id } };
  }
  if (asksFeaturedOffers && toolContext.toolsEnabled) {
    const { activePublicOfferWhere } = await import("@/lib/offers");
    const { formatCoachOfferDetails: fmtOffer } = await import("@/lib/ai-coach/catalog-tools");
    const featured = await db.offer.findMany({ where: { ...activePublicOfferWhere(), showOnHome: true }, orderBy: { expiresAt: "asc" }, take: 10, include: { membership: { select: { price: true, duration: true, sessionsCount: true } } } }).catch(() => []);
    const list = featured.length ? featured : await db.offer.findMany({ where: activePublicOfferWhere(), orderBy: { expiresAt: "asc" }, take: 10, include: { membership: { select: { price: true, duration: true, sessionsCount: true } } } }).catch(() => []);
    if (list.length) {
      const lines = list.map((o) => `- ${lang === "en" ? o.titleEn ?? o.title : o.title}: ${fmtOffer({ offerType: "standard", finalPrice: o.specialPrice ?? o.membership?.price ?? null, durationDays: o.durationDays ?? o.membership?.duration ?? null, sessionsCount: o.sessionsCount ?? o.membership?.sessionsCount ?? null, expiresAt: o.expiresAt }, lang)}`);
      const head = featured.length
        ? (lang === "en" ? "Our featured offers right now:" : "العروض المميزة دلوقتي:")
        : (lang === "en" ? "These are the current offers:" : "دي العروض الشغالة دلوقتي:");
      await updateContext(sessionId, baseContext, "offer_lookup");
      return { intent: "offer_lookup", text: `${head}\n${lines.join("\n")}`, facts: [], quickActions: buildActions(snapshot, "offer_lookup", baseContext), actions: buildSafeActions("offer_lookup", Boolean(user?.id)), sourceType: "live_site_data", confidence: 0.93, metadata: { usedTools: toolContext.usedTools, featuredOffers: featured.length } };
    }
  }

  // The customer names a thing without knowing whether it is an offer, a membership, a package,
  // a custom plan, a product or a class. If the section she asked about has no such name,
  // look for it across the whole site and answer about what was found.
  const catalogQuestion = asksOffer || asksSchedule || intent === "pricing" || intent === "membership_recommendation" || intent === "product_help" || intent === "product_recommendation" || intent === "unknown" || intent === "faq";
  if (catalogQuestion && !isPersonalQuestion && !asksOwnMembership && toolContext.toolsEnabled && understanding?.listAll !== true) {
    const { findNamedCatalogItems } = await import("@/lib/ai-coach/catalog-tools");
    const named = await findNamedCatalogItems(userMessage, lang).catch(() => []);
    const shownNames = new Set(
      (asksSchedule ? snapshot.classes.map((r) => r.name) : asksOffer ? snapshot.offers.map((r) => r.title) : intent === "product_help" || intent === "product_recommendation" ? snapshot.products.map((r) => r.name) : snapshot.memberships.map((r) => r.name))
        .map((n) => normalizeCatalogText(n)),
    );
    const top = named[0];
    const domainEmpty = shownNames.size === 0;
    // Take over only when the normal answer found nothing, or the customer typed a full multi-word
    // name of something else ("مواعيد التخسيس" keeps its schedule answer).
    const strong = top
      && !shownNames.has(normalizeCatalogText(top.name))
      && (domainEmpty ? top.coverage === 1 || top.matched >= 2 : top.coverage === 1 && top.matched >= 2);
    if (strong) {
      const sameStrength = named.filter((item) => item.matched === top.matched && item.coverage === top.coverage);
      const items = sameStrength.length > 1 ? sameStrength : [top];
      const text = items.length === 1
        ? `${top.details}${top.kind === "class" ? "" : lang === "en" ? "\nWant me to open its page?" : "\nتحبي أفتحلك صفحته؟"}`
        : `${lang === "en" ? "I found more than one with that name:" : "لقيت أكتر من حاجة بالاسم ده:"}\n${items.map((item) => item.details.split("\n")[0]).join("\n")}`;
      const page = COACH_PAGES.find((p) => p.id === top.page);
      await updateContext(sessionId, { ...baseContext, lastDomain: top.page === "store" ? "products" : top.page === "classes" ? "classes" : top.page }, top.kind === "offer" ? "offer_lookup" : top.kind === "product" ? "product_help" : top.kind === "class" ? "schedule_lookup" : "pricing");
      return { intent: top.kind === "offer" ? "offer_lookup" : top.kind === "product" ? "product_help" : top.kind === "class" ? "schedule_lookup" : "pricing", text, facts: [], quickActions: buildActions(snapshot, intent, baseContext), actions: page ? [pageAction(page, lang)] : [], sourceType: "live_site_data", confidence: 0.9, metadata: { usedTools: toolContext.usedTools, namedCatalogMatch: { kind: top.kind, matched: top.matched, coverage: top.coverage } } };
    }
  }
  if (intent === "partner_info") {
    const text = snapshot.partners.length
      ? `تقدري تستفيدي من عروض أو خصومات الشركاء المسجلين عندنا:\n${snapshot.partners.slice(0, 5).map((partner) => `- ${partner.name}${partner.category ? ` (${partner.category})` : ""}${partner.benefit ? `: خصم ${partner.benefit}` : ""}${partner.code ? `، الكود: ${partner.code}` : ""}`).join("\n")}\nقوليلي نوع الخدمة اللي بتدوري عليها أو أعرّفك بالشركاء المتاحين.`
      : "لا توجد بيانات شركاء منشورة حاليًا.";
    const next = { ...baseContext, currentEntity: "partners" as const, lastResolvedIntent: intent, lastIntent: intent };
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(next), lastMessageAt: new Date() } });
    return { intent, text, facts: [], quickActions: buildActions(snapshot, intent, next), actions: [pageAction(COACH_PAGES.find((page) => page.id === "partners")!, lang)], sourceType: "live_site_data", metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts, toolFailed: toolContext.toolFailed } };
  }
  if (intent === "nutritionist_service") {
    const service = snapshot.nutritionist;
    const asksAvailability = /(?:مواعيد|ميعاد|متاح)/i.test(userMessage);
    const text = !service ? "خدمة أخصائية التغذية غير ظاهرة كمتاحة حاليًا."
      : asksAvailability ? (service.slots.length ? `مواعيد أخصائية التغذية المتاحة:\n${service.slots.map((slot) => `- ${slot.label}`).join("\n")}` : "الخدمة متاحة، لكن لا توجد مواعيد منشورة حاليًا. تقدري تفتحي صفحة التغذية للحجز.")
      : `أيوه، خدمة أخصائية التغذية متاحة مع ${service.name}${service.bio ? ` — ${service.bio}` : ""}. تقدري تحجزي كشف أو متابعة من صفحة التغذية.${service.consultationFee ? ` سعر الكشف ${service.consultationFee} جنيه.` : ""}`;
    const next = { ...baseContext, currentEntity: "nutritionist" as const, lastResolvedIntent: intent, lastIntent: intent };
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(next), lastMessageAt: new Date() } });
    return { intent, text, facts: [], quickActions: buildActions(snapshot, intent, next), actions: [pageAction(COACH_PAGES.find((page) => page.id === "nutritionist")!, lang)], sourceType: "live_site_data", metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts } };
  }
  if (intent === "goals_list") {
    const hint = typeof understanding?.extractedEntities.goalHint === "string" ? understanding.extractedEntities.goalHint : "";
    const selected = hint ? snapshot.goals.find((goal) => new RegExp("خس|وزن", "i").test(hint) ? /خس|وزن/i.test(goal.name) : /لياق|شد/i.test(goal.name)) : null;
    const memberships = selected ? await (await import("@/lib/ai-coach/catalog-tools")).searchMemberships("", { goalId: selected.id }) : [];
    // CRITICAL: "في أهداف سنوية؟" should clarify that goals are fitness purposes, not membership durations
    const asksAnnualGoals = /(?:في|هل|يوجد)\s+(?:اهداف|أهداف)\s+(?:سنوي[ةه]|شهري[ةه])/i.test(userMessage);
    if (asksAnnualGoals && context.currentEntity === "goals") {
      const text = lang === "ar"
        ? "الأهداف هي الغرض من التمرين زي التخسيس أو شد الجسم. أما السنوي أو الشهري فده مدة الاشتراك. تقصدِي اشتراك سنوي مرتبط بهدف معين؟"
        : "Goals are fitness purposes like weight loss or toning. Annual or monthly refers to membership duration. Do you mean an annual membership for a specific goal?";
      const next = { ...baseContext, currentEntity: "goals" as const, lastResolvedIntent: intent, lastIntent: intent };
      await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(next), lastMessageAt: new Date() } });
      return { intent, text, facts: [], quickActions: buildActions(snapshot, intent, next), sourceType: "live_site_data", metadata: { usedTools: toolContext.usedTools, clarificationQuestion: true } };
    }
    const text = selected
      ? (memberships.length ? `الهدف الأقرب هو ${selected.name}. الاشتراكات المرتبطة به:\n${memberships.slice(0, 4).map((membership) => `- ${membership.name}: ${membership.priceAfter ?? membership.price} جنيه`).join("\n")}` : `الهدف ${selected.name} موجود، لكن مش ظاهر اشتراك مرتبط به حاليًا.`)
      : (snapshot.goals.length ? `الأهداف المتاحة:\n${snapshot.goals.map((goal) => `- ${goal.name}${goal.description ? `: ${goal.description}` : ""}`).join("\n")}\nأنهي هدف أقرب ليكي علشان أرشحلك الاشتراك المناسب؟` : "لا توجد أهداف منشورة حاليًا.");
    const next = { ...baseContext, currentEntity: "goals" as const, selectedGoal: selected?.id ?? baseContext.selectedGoal ?? null, lastResolvedIntent: intent, lastIntent: intent };
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(next), lastMessageAt: new Date() } });
    return { intent, text, facts: [], quickActions: buildActions(snapshot, intent, next), actions: [pageAction(COACH_PAGES.find((page) => page.id === "goals")!, lang)], sourceType: "live_site_data", metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts } };
  }
  if (intent === "trainer_recommendation") {
    const query = userMessage.toLowerCase();
    const target = /(?:تخس|وزن)/i.test(query) ? "التخسيس" : /(?:أطفال|اطفال)/i.test(query) ? "الأطفال" : /كاراتيه/i.test(query) ? "الكاراتيه" : /لياقة/i.test(query) ? "اللياقة" : null;
    if (!target) return { intent, text: "أقدر أرشحلك الأنسب، هدفك تخسيس، لياقة، أطفال، كاراتيه ولا حاجة تانية؟", facts: [], quickActions: buildActions(snapshot, intent, baseContext), sourceType: "live_site_data" };
    const trainer = snapshot.trainers.find((row) => `${row.specialty} ${row.bio}`.toLowerCase().includes(target.toLowerCase())) ?? snapshot.trainers[0];
    const text = trainer ? `الأنسب لهدف ${target} من المدربات المنشورات عندنا هي ${trainer.name}${trainer.specialty ? ` لأنها متخصصة في ${trainer.specialty}` : ""}.` : "لا توجد مدربات منشورات مطابقات لهذا الهدف حاليًا.";
    return { intent, text, facts: [], quickActions: buildActions(snapshot, intent, baseContext), actions: trainer ? [pageAction(COACH_PAGES.find((page) => page.id === "trainers")!, lang)] : [], sourceType: "live_site_data", metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts } };
  }
  if (intent === "trainer_info") {
    const trainerStatus = toolContext.toolStatuses.searchTrainers;
    const text = trainerStatus === "tool_error"
      ? (lang === "en" ? "There was a problem loading the trainers' data. Please try again." : "حصلت مشكلة وأنا بحمّل بيانات المدربات، جربي مرة ثانية.")
      : snapshot.trainers.length
        ? snapshot.trainers.slice(0, 5).map((trainer) => `${trainer.name}${trainer.specialty ? ` — ${trainer.specialty}` : ""}`).join("\n")
        : (lang === "en" ? "There are no published trainers visible right now." : "مش ظاهر عندي مدربات منشورات حاليًا.");
    const next = { ...baseContext, currentEntity: "trainers" as const, lastResolvedIntent: intent, lastIntent: intent };
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(next), lastMessageAt: new Date() } });
    return {
      intent,
      text,
      facts: [],
      quickActions: buildActions(snapshot, intent, next),
      actions: trainerStatus === "success_with_results" ? [pageAction(COACH_PAGES.find((page) => page.id === "trainers")!, lang)] : [],
      sourceType: "live_site_data",
      confidence: trainerStatus === "success_with_results" ? 0.92 : trainerStatus === "success_empty" ? 0.7 : 0.35,
      metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts, authenticated: Boolean(user?.id), toolFailed: trainerStatus === "tool_error", fallbackUsed: trainerStatus !== "success_with_results", fallbackReason: trainerStatus === "success_empty" ? "success_empty" : trainerStatus === "tool_error" ? "tool_error" : undefined },
    };
  }
  if (intent === "shop_browse") {
    await updateContext(sessionId, baseContext, intent);
    return {
      intent,
      text: lang === "en" ? "Sure, I’ll open the shop products now." : "تمام، هفتح لك منتجات المتجر دلوقتي.",
      facts: [],
      quickActions: buildActions(snapshot, intent, baseContext),
      action: { type: "navigate", pageId: "store" },
    };
  }
  if (intent === "weight_context") {
    const statedWeight = Number(userMessage.match(/\d+(?:\.\d+)?/)?.[0]);
    const nextContext = { ...baseContext, statedWeight: Number.isFinite(statedWeight) ? statedWeight : undefined, lastTopic: "weight_loss" as const, lastIntent: intent };
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() } });
    return { intent, text: "تمام، هدفك تخسيس ولا تحسين لياقة؟ وطولك كام؟", facts: [], quickActions: buildActions(snapshot, intent, nextContext) };
  }
  if (intent === "nutrition_guidance") {
    return { intent, text: "أقدر أساعدك بإطار غذائي عام وآمن: ركزي على البروتين والخضار والمياه وتنظيم الوجبات. هدفك إيه، وعمرك وطولك ووزنك تقريبًا كام؟ وهل عندك مرض مزمن أو حساسية أو حمل؟", facts: [], quickActions: buildActions(snapshot, intent, baseContext) };
  }
  if (intent === "product_recommendation") {
    const apparel = /لبس|ملابس/i.test(normalizedQuestion);
    if (!apparel) return { intent, text: "بتدوري على ملابس تمرين، إكسسوارات، ولا منتجات للأطفال؟", facts: [], quickActions: buildActions(snapshot, intent, baseContext) };
    const names = snapshot.products.slice(0, 2).map((p) => `${p.name} — ${p.price} جنيه`).join("\n"); return { intent, text: names || "لم أجد ملابس تمرين متاحة حاليًا.", facts: [], quickActions: buildActions(snapshot, intent, baseContext), sourceType: "live_site_data", metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts, authenticated: Boolean(user?.id), fallbackUsed: !names, fallbackReason: !names ? "success_empty" : undefined } };
  }
  if (intent === "product_discount") {
    const text = snapshot.products.length ? snapshot.products.slice(0, 5).map((p) => `${p.name}: ${p.price} جنيه`).join("\n") : "لا توجد خصومات نشطة على منتجات المتجر حاليًا."; return { intent, text, facts: [], quickActions: buildActions(snapshot, intent, baseContext), sourceType: "live_site_data", metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts, authenticated: Boolean(user?.id), fallbackUsed: snapshot.products.length === 0, fallbackReason: snapshot.products.length === 0 ? "success_empty" : undefined } };
  }
  if (intent === "weight_advice" || (baseContext.lastTopic === "weight_loss" && /(?:اعمل ايه|ابدأ ازاي|انصحني)/i.test(normalizedQuestion))) {
    const statedWeight = Number(userMessage.match(/\d+(?:\.\d+)?/)?.[0]) || baseContext.statedWeight;
    const nextContext = { ...baseContext, lastTopic: "weight_loss" as const, statedWeight, lastIntent: "weight_advice" as const };
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() } });
    return { intent: "weight_advice", text: lang === "en" ? "Start gradually with low-impact activity, progressive resistance training, balanced meals with protein, vegetables and water, and avoid harsh diets. If you have chronic conditions, severe pain, or shortness of breath, consult a qualified clinician first. What is your height, and do you have any health condition or injury that affects exercise?" : "ابدأ تدريجيًا بنشاط منخفض التأثير وتمارين مقاومة بسيطة، وركز على عجز سعرات معتدل وبروتين وخضار ومياه، وتجنب الأنظمة القاسية. لو عندك مرض مزمن أو ألم شديد أو ضيق تنفس، راجع مختصًا مؤهلًا أولًا. طولك كام، وهل عندك أي مشكلة صحية أو إصابة تمنع التمرين؟", facts: [], quickActions: buildActions(snapshot, intent, nextContext) };
  }
  if (intent === "nutrition_review") {
    await updateContext(sessionId, { ...baseContext, lastTopic: "nutrition" }, intent);
    return { intent, text: lang === "en" ? "Tell me roughly what you ate in a full day: breakfast, lunch, dinner, snacks, drinks, approximate portions, and whether your goal is weight loss, maintenance, or gain." : "اكتب لي أكل يوم كامل تقريبًا: الفطار والغدا والعشا والسناكس والمشروبات والكميات التقريبية، وقولي هدفك تخسيس ولا تثبيت ولا زيادة وزن.", facts: [], quickActions: buildActions(snapshot, intent, baseContext) };
  }
  if (asksOwnMembership) {
    const membership = snapshot.account.membership;
    const text = !user?.id
      ? (lang === "en" ? "Please sign in first so I can safely check only your membership." : "سجّلي الدخول أولًا علشان أقدر أراجع عضويتك بأمان.")
      : !membership
        ? (lang === "en" ? "I couldn't find an active membership on your account." : "ما لقيتش عضوية نشطة على حسابك حاليًا.")
        : (lang === "en" ? `Your current membership is ${membership.name}. It ends on ${new Date(membership.endDate).toLocaleDateString("en-GB")}.` : `اشتراكك الحالي ${membership.name} وينتهي ${new Date(membership.endDate).toLocaleDateString("ar-EG")}.`);
    await updateContext(sessionId, baseContext, "account_summary");
    return { intent: "account_summary", text, facts: [], quickActions: buildActions(snapshot, "account_summary", baseContext) };
  }
  if (asksRecommendation && (intent === "membership_recommendation" || understanding?.extractedEntities.recommend === true || asksOffer || /اشتراك|باقه|باقات|عضويه|membership|package/i.test(arabicQuestion))) {
    // Goal from earlier in the chat, or the goal she just said if it matches one of the club's goals.
    let selectedGoalId = baseContext.selectedGoal ?? null;
    if (!selectedGoalId && statedGoal) {
      const goals = await db.clubGoal.findMany({ where: { isActive: true }, select: { id: true, name: true } }).catch(() => []);
      const wanted = normalizeCatalogText(statedGoal);
      selectedGoalId = goals.find((goal) => { const name = normalizeCatalogText(goal.name); return name.includes(wanted) || wanted.split(" ").some((word) => word.length > 2 && name.includes(word)); })?.id ?? null;
    }
    const budgetMax = typeof understanding?.extractedEntities.budgetMax === "number" ? understanding.extractedEntities.budgetMax : baseContext.questionnaire.answers.budget;

    // If we have a selected goal, filter memberships by MembershipGoal relation
    if (selectedGoalId) {
      const goalFilteredMemberships = await (await import("@/lib/ai-coach/catalog-tools")).searchMemberships("", {
        goalId: selectedGoalId,
        priceMax: budgetMax
      });

      if (goalFilteredMemberships.length === 0) {
        const goalRow = await db.clubGoal.findUnique({ where: { id: selectedGoalId }, select: { name: true } });
        const text = goalRow
          ? (lang === "en" ? `The goal exists, but there are no memberships linked to "${goalRow.name}" right now.` : `الهدف موجود، لكن مش ظاهر اشتراك مرتبط بـ"${goalRow.name}" حاليًا.`)
          : (lang === "en" ? "The selected goal could not be found." : "الهدف المختار مش موجود.");
        return { intent: "membership_recommendation", text, facts: [], quickActions: buildActions(snapshot, "membership_recommendation", baseContext) };
      }

      const text = lang === "en"
        ? `Based on your selected goal${budgetMax ? ` and budget up to ${budgetMax} EGP` : ""}, here are the matching memberships:\n${goalFilteredMemberships.slice(0, 4).map((m) => `- ${m.name}: ${m.priceAfter ?? m.price} EGP`).join("\n")}`
        : `بناءً على هدفك${budgetMax ? ` وميزانية ${budgetMax} جنيه` : ""}، دي الاشتراكات المناسبة:\n${goalFilteredMemberships.slice(0, 4).map((m) => `- ${m.name}: ${m.priceAfter ?? m.price} جنيه`).join("\n")}`;

      await updateContext(sessionId, baseContext, "membership_recommendation");
      return { intent: "membership_recommendation", text, facts: [], quickActions: buildActions(snapshot, "membership_recommendation", baseContext), actions: [pageAction(COACH_PAGES.find((page) => page.id === "memberships")!, lang)] };
    }

    if (!wantsWeightLoss) {
      await updateContext(sessionId, baseContext, "membership_recommendation");
      const goalNames = snapshot.goals.slice(0, 6).map((goal) => goal.name).filter(Boolean);
      const askText = lang === "en"
        ? `Happy to help you pick. What is your main goal${goalNames.length ? ` (${goalNames.join(", ")})` : ""}, and roughly what monthly budget do you have in mind?`
        : `تمام، هساعدك تختاري الأنسب. هدفك الأساسي إيه${goalNames.length ? ` (${goalNames.join("، ")})` : ""}؟ وميزانيتك تقريبًا كام في الشهر؟`;
      return { intent: "membership_recommendation", text: askText, facts: [], quickActions: buildActions(snapshot, "membership_recommendation", baseContext) };
    }
    try {
      const offers: Array<{ title: string; finalPrice?: number }> = [];
      const memberships = snapshot.memberships;
      const score = (row: { goals?: string[]; allowedClassTypes?: string[]; allowedClasses?: Array<{ classType?: string }>; title?: string; name?: string; features?: string[] }) => {
        const text = `${row.title ?? row.name ?? ""} ${(row.goals ?? []).join(" ")} ${(row.features ?? []).join(" ")} ${(row.allowedClassTypes ?? row.allowedClasses?.map((item) => item.classType).filter(Boolean) ?? []).join(" ")}`.toLowerCase();
        return /تخسيس|رشاقه|fitness|zumba|cardio|strength|yoga|pilates/.test(text) ? 2 : 0;
      };
      const choices = [
        ...offers.map((row) => ({ kind: "offer" as const, row, score: score(row), price: row.finalPrice ?? Number.POSITIVE_INFINITY })),
        ...memberships.map((row) => ({ kind: "membership" as const, row, score: score(row), price: row.price })),
      ].sort((a, b) => b.score - a.score || a.price - b.price);
      const [best, alternative] = choices;
      if (!best) {
        return { intent: "membership_recommendation", text: lang === "en" ? "There are no active offers right now, but I can show you the available memberships." : "لا توجد عروض نشطة حاليًا، لكن دي الاشتراكات المتاحة.", facts: [], quickActions: buildActions(snapshot, "membership_recommendation", baseContext) };
      }
      const label = best.kind === "offer" ? best.row.title : best.row.name;
      const price = best.kind === "offer" ? best.row.finalPrice : best.row.price;
      const altLabel = alternative ? (alternative.kind === "offer" ? alternative.row.title : alternative.row.name) : null;
      const text = lang === "en" ? `The closest available option for your weight-loss goal is ${label} (${price ?? "price unavailable"} EGP).${altLabel ? ` An alternative is ${altLabel}.` : ""}` : `الأنسب من الخيارات المتاحة لهدف التخسيس هو ${label} بسعر ${price ?? "غير متاح"} جنيه.${altLabel ? ` والبديل: ${altLabel}.` : ""}`;
      await updateContext(sessionId, { ...baseContext, lastTopic: "weight_loss" }, "membership_recommendation");
      return { intent: "membership_recommendation", text, facts: [], quickActions: buildActions(snapshot, "membership_recommendation", baseContext), actions: [pageAction(COACH_PAGES.find((page) => page.id === "memberships")!, lang)] };
    } catch {
      return { intent: "membership_recommendation", text: lang === "en" ? "Unable to load matching memberships right now. Please try again shortly." : "حصلت مشكلة وأنا بدور على الاشتراكات المناسبة. جربي تاني بعد لحظة.", facts: [], quickActions: buildActions(snapshot, "membership_recommendation", baseContext) };
    }
  }
  if (asksOffer || asksSchedule || intent === "pricing") {
    // R19 D137 consented offer memory wiring.
    // Only one positively matched public offer may be remembered.
    // The writer verifies current offer visibility and account consent.
    // Saving a catalog reference never establishes offer eligibility.
    if (
      intent === "offer_lookup" &&
      user?.id &&
      understanding?.listAll !== true &&
      typeof understanding?.extractedEntities.searchTerm === "string" &&
      understanding.extractedEntities.searchTerm.trim().length > 0 &&
      toolContext.toolStatuses.searchOffers === "success_with_results" &&
      snapshot.offers.length === 1
    ) {
      const verifiedOfferId = snapshot.offers[0]?.id;
      if (verifiedOfferId) {
        try {
          const { rememberMyVerifiedOfferInterest } = await import(
            "@/lib/ai-coach/customer-memory-interest-store"
          );
          await rememberMyVerifiedOfferInterest(verifiedOfferId);
        } catch {
          // Memory must never prevent a normal catalog answer.
        }
      }
    }
    const rows = asksSchedule ? snapshot.classes : asksOffer ? snapshot.offers : snapshot.memberships;
    const isPackageQuery = understanding?.domain === "packages";
    const toolName = asksSchedule ? "searchClassSchedule" : asksOffer ? "searchOffers" : isPackageQuery ? "searchPackages" : "searchMemberships";
    const catalogToolFailed = toolContext.toolStatuses[toolName] === "tool_error";
    const extractedClassName = typeof understanding?.extractedEntities.className === "string" ? understanding.extractedEntities.className : "";
    const classSearch = extractedClassName ? { searchTerm: extractedClassName, isListAll: false } : extractCatalogSearchQuery("class", userMessage);
    const emptyScheduleState = !catalogToolFailed && asksSchedule && rows.length === 0 ? await getPublicScheduleReadState().catch(() => null) : null;
    if (asksSchedule && !catalogToolFailed) {
      const temporal = understanding?.temporalFilter ?? {};
      const dayLabel = temporal.date === "today" ? (lang === "en" ? "today" : "النهارده") : temporal.date === "tomorrow" ? (lang === "en" ? "tomorrow" : "بكرة") : temporal.weekday ? (lang === "en" ? "on that day" : "في اليوم ده") : "";
      const askedClass = classSearch.isListAll ? "" : classSearch.searchTerm;
      let scheduleText: string | null = null;
      if (rows.length > 0) {
        const list = formatScheduleLines(rows as CoachPublicClass[], lang, 8);
        if (list) scheduleText = (lang === "en" ? `Upcoming classes${dayLabel ? ` ${dayLabel}` : ""}:\n` : `مواعيد الكلاسات${dayLabel ? ` ${dayLabel}` : " القريبة"}:\n`) + list;
      } else if (emptyScheduleState !== "no_schedules" && emptyScheduleState !== "no_future_schedules") {
        const upcoming = await searchClassSchedule("").catch(() => []);
        const list = formatScheduleLines(upcoming as unknown as CoachPublicClass[], lang, 8);
        const why = askedClass
          ? (lang === "en" ? `I couldn't find a "${askedClass}" class${dayLabel ? ` ${dayLabel}` : ""} in the current schedule.` : `مش لاقية كلاس "${askedClass}"${dayLabel ? ` ${dayLabel}` : ""} في الجدول الحالي.`)
          : dayLabel
            ? (lang === "en" ? `There are no classes ${dayLabel}.` : `مفيش كلاسات ${dayLabel}.`)
            : "";
        if (list) scheduleText = `${why ? `${why} ` : ""}${lang === "en" ? "Here are the nearest classes:" : "دي أقرب المواعيد المتاحة:"}\n${list}`;
      }
      if (scheduleText) {
        await updateContext(sessionId, baseContext, "schedule_lookup");
        return { intent: "schedule_lookup", text: scheduleText, facts: [], quickActions: buildActions(snapshot, intent, baseContext), actions: buildSafeActions("schedule_lookup", Boolean(user?.id)), sourceType: "live_site_data", confidence: 0.92, metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts, authenticated: Boolean(user?.id), toolFailed: false, fallbackUsed: rows.length === 0, fallbackReason: rows.length === 0 ? "nearest_schedule" : undefined } };
      }
    }
    // A named offer that is not on the site: say so plainly and name what is available,
    // instead of "no offers" (wrong) or dumping every offer as if it were the answer.
    const askedOfferName = asksOffer && typeof understanding?.extractedEntities.searchTerm === "string" ? understanding.extractedEntities.searchTerm.trim() : "";
    const offerNotFoundText = asksOffer && !catalogToolFailed && rows.length === 0 && askedOfferName
      ? await (async () => {
          const available = await searchActiveOffers("").catch(() => []);
          const names = available.map((row) => (lang === "en" ? row.titleEn ?? row.title : row.title)).slice(0, 10);
          if (!names.length) return lang === "en" ? `There is no offer called "${askedOfferName}", and no offers are active right now.` : `مفيش عرض اسمه «${askedOfferName}»، ومفيش عروض شغالة دلوقتي.`;
          return lang === "en"
            ? `I couldn't find an offer called "${askedOfferName}" among the current offers. The offers available now are:\n${names.map((n) => `- ${n}`).join("\n")}\nTell me which one and I'll give you its details.`
            : `مش لاقية عرض اسمه «${askedOfferName}» في العروض الحالية. العروض المتاحة دلوقتي:\n${names.map((n) => `- ${n}`).join("\n")}\nقوليلي أنهي واحد وأقولك تفاصيله.`;
        })()
      : null;
    const text = offerNotFoundText ?? (catalogToolFailed
      ? (asksOffer ? buildOfferLookupReply(lang, [], true) : lang === "en" ? "Unable to load current live results right now. Please try again shortly." : "تعذر تحميل النتائج المباشرة الآن. جرّبي مرة أخرى بعد قليل.")
      : rows.length === 0
      ? asksOffer
        ? buildOfferLookupReply(lang, [])
        : asksSchedule
          ? (emptyScheduleState === "no_schedules" ? (lang === "en" ? "Classes exist, but this environment has no schedules yet." : "الكلاسات موجودة، لكن مفيش مواعيد مضافة في النسخة الحالية.") : emptyScheduleState === "no_future_schedules" ? (lang === "en" ? "There are past schedules, but no upcoming schedules are currently visible." : "فيه مواعيد قديمة، لكن مفيش مواعيد قادمة ظاهرة حاليًا.") : emptyScheduleState === "no_bookable_schedules" ? (lang === "en" ? "There are upcoming schedules, but none are bookable right now." : "فيه مواعيد قادمة، لكنها غير متاحة للحجز حاليًا.") : classSearch.isListAll ? (lang === "en" ? "There are no classes available in the current schedule." : "مفيش كلاسات متاحة في الجدول الحالي.") : (lang === "en" ? `No ${classSearch.searchTerm} class is available ${understanding?.temporalFilter.date === "tomorrow" ? "tomorrow" : "in the current schedule"}.` : `مش ظاهر كلاس ${classSearch.searchTerm} متاح ${understanding?.temporalFilter.date === "tomorrow" ? "بكرة" : "في الجدول الحالي"}.`))
          : (lang === "en" ? (isPackageQuery ? "There are no matching packages." : "There are no matching memberships.") : (isPackageQuery ? "لا توجد باقات مطابقة." : "لا توجد اشتراكات مطابقة."))
      : asksSchedule
        ? snapshot.classes.map((row) => `${row.name}: ${row.schedules.map((schedule) => `${new Date(schedule.date).toLocaleDateString(lang === "en" ? "en-GB" : "ar-EG")} ${formatTime12Hour(schedule.time, { locale: lang === "en" ? "en-US" : "ar-EG" })}`).join("؛ ")}`).join("\n")
        : asksOffer
          ? asksOfferEndDate(userMessage)
            ? [
                ...snapshot.offers.map((row) =>
                  row.expiresAt
                    ? lang === "en"
                      ? `The last chance to subscribe to "${row.title}" is ${formatCoachOfferEnd(row.expiresAt, lang)}.`
                      : `آخر ميعاد للاشتراك في «${row.title}»: ${formatCoachOfferEnd(row.expiresAt, lang)}.`
                    : lang === "en"
                      ? `"${row.title}" has no end date set — it stays available while it is on the site.`
                      : `«${row.title}» مالوش تاريخ انتهاء محدد — متاح طول ما هو ظاهر في الموقع.`,
                ),
                lang === "en"
                  ? "If you mean when your own subscription ends, you'll find it in your account under My membership."
                  : "ولو تقصدي اشتراكك انتي هيخلص امتى، هتلاقي تاريخ انتهائه في حسابك ← اشتراكي.",
              ].join("\n")
            : snapshot.offers.map((row) => `${row.title}: ${row.description || (lang === "en" ? "active offer" : "عرض نشط")}`).join("\n")
          : snapshot.memberships.map((row) => `${row.name}: ${row.price} ${lang === "en" ? "EGP" : "جنيه"}`).join("\n"));
    const finalText = asksOffer
      ? appendCoachOfferEligibilityNote(text, understanding?.extractedEntities.eligibilityNote, lang)
      : text;
    await updateContext(sessionId, baseContext, asksSchedule ? "schedule_lookup" : asksOffer ? "offer_lookup" : "pricing");
    return { intent: asksSchedule ? "schedule_lookup" : asksOffer ? "offer_lookup" : "pricing", text: finalText, facts: [], quickActions: buildActions(snapshot, intent, baseContext), actions: rows.length ? buildSafeActions(asksSchedule ? "schedule_lookup" : asksOffer ? "offer_lookup" : "pricing", Boolean(user?.id)) : [], sourceType: "live_site_data", confidence: rows.length ? 0.92 : 0.55, metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts, authenticated: Boolean(user?.id), toolFailed: toolContext.toolFailed, fallbackUsed: rows.length === 0, fallbackReason: rows.length === 0 ? "success_empty" : undefined } };
  }

  const mentionsWeightLoss = /تخسيس|اخس|خساره الوزن|حرق دهون|weight loss/i.test(userMessage);
  const asksAdvice = /نصايح|نصيحه|معلومه|ابدأ تمرين|ازيد لياقتي|اتمرن كام|tips|advice/i.test(userMessage);
  if (intent === "product_help") {
    if (toolContext.toolStatuses.searchProducts === "tool_error") {
      return { intent, text: lang === "en" ? "Unable to load current live results right now. Please try again shortly." : "تعذر تحميل النتائج المباشرة الآن. جرّبي مرة أخرى بعد قليل.", facts: [], quickActions: buildActions(snapshot, intent, baseContext), sourceType: "live_site_data", metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts, authenticated: Boolean(user?.id), toolFailed: true, fallbackUsed: false } };
    }
    const askedProduct = typeof understanding?.extractedEntities.searchTerm === "string" ? understanding.extractedEntities.searchTerm.trim() : "";
    const productLine = (product: (typeof snapshot.products)[number]) =>
      lang === "en" ? `${product.name}: ${product.price} EGP` : `${product.name}: ${product.price} جنيه`;
    const text = snapshot.products.length
      ? snapshot.products.slice(0, 8).map(productLine).join("\n") + (snapshot.products.length > 8 ? (lang === "en" ? `\n…and ${snapshot.products.length - 8} more in the store.` : `\n…وفيه ${snapshot.products.length - 8} منتج تاني في المتجر.`) : "")
      : askedProduct
        ? await (async () => {
            const { searchAvailableProducts } = await import("@/lib/ai-coach/catalog-tools");
            const some = await searchAvailableProducts("").catch(() => []);
            const head = lang === "en" ? `I couldn't find "${askedProduct}" in the store right now.` : `مش لاقية «${askedProduct}» في المتجر دلوقتي.`;
            if (!some.length) return head;
            return `${head}\n${lang === "en" ? "Some of what is available:" : "من المنتجات المتاحة:"}\n${some.slice(0, 5).map((p) => `- ${lang === "en" ? p.nameEn ?? p.name : p.name}: ${p.price} ${lang === "en" ? "EGP" : "جنيه"}`).join("\n")}`;
          })()
        : lang === "en" ? "There are no products visible in the store right now." : "مفيش منتجات ظاهرة في المتجر دلوقتي.";
    return { intent, text, facts: [], quickActions: buildActions(snapshot, intent, baseContext), actions: snapshot.products.length ? buildSafeActions(intent, Boolean(user?.id)) : [], sourceType: "live_site_data", confidence: snapshot.products.length ? 0.9 : 0.55, metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts, authenticated: Boolean(user?.id), fallbackUsed: snapshot.products.length === 0, fallbackReason: snapshot.products.length === 0 ? "success_empty" : undefined } };
  }
  const topic = mentionsWeightLoss ? "weight_loss" : baseContext.lastTopic;
  if (mentionsWeightLoss || (asksAdvice && topic === "weight_loss")) {
    const safety = detectSafetyFlags(userMessage);
    const text = lang === "en"
      ? "For safe weight loss: keep a moderate calorie deficit without starving yourself, prioritize protein and vegetables, train resistance 2–3 times weekly, add suitable cardio, sleep well, and track weight or measurements weekly. If you have pain, an injury, or a health condition, consult a qualified professional before changing training."
      : "للتخسيس بشكل آمن: اعملي عجز سعرات معتدل من غير تجويع، وركزي على البروتين والخضار والمياه، وتمارين مقاومة 2–3 مرات أسبوعيًا مع كارديو مناسب، ونوم كويس، وتابعي الوزن أو المقاسات أسبوعيًا." + (safety.hasRisk ? " وبما إنك ذكرتي ألم أو إصابة/حالة صحية، راجعي مختص قبل تغيير التمرين." : "");
    const nextContext = { ...baseContext, lastTopic: "weight_loss" as const, lastIntent: "faq" as const };
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() } });
    return { intent: "faq", text, facts: [], quickActions: buildActions(snapshot, "faq", nextContext) };
  }

  // ── Live support ───────────────────────────────────────────────────────────
  if (intent === "human_handoff" || wantsLiveSupport(userMessage)) {
    await transferToLiveSupport(sessionId, lang);
    logAdvancedCoachEvent({ sessionId, intent: "human_handoff", usedAI: false, handoff: true, outcome: "handoff" });
    return {
      intent: "human_handoff",
      text: "",
      facts: [],
      quickActions: buildActions(snapshot, "human_handoff", baseContext, true),
      switchToLive: true,
    };
  }

  // ── Questionnaire ──────────────────────────────────────────────────────────
  // If user explicitly requests membership recommendation but questionnaire is already done, restart it
  const effectiveContext =
    intent === "membership_recommendation" &&
    context.questionnaire.stage === "done" &&
    !context.questionnaire.awaitingContinuation
      ? { ...baseContext, questionnaire: { stage: "idle" as const, answers: {}, awaitingContinuation: false } }
      : baseContext;

  if (intent === "membership_recommendation" || (effectiveContext.questionnaire.stage !== "idle" && effectiveContext.questionnaire.stage !== "done")) {
    const questionnaireReply = await handleQuestionnaireFlow({ sessionId, context: effectiveContext, userMessage, lang, userId: user?.id ?? null });
    if (questionnaireReply) return questionnaireReply;
  }

  // ── Check-in ───────────────────────────────────────────────────────────────
  if (intent === "check_in") {
    const parsed = parseAdvancedCheckIn(userMessage);

    if (!parsed) {
      const text = lang === "ar"
        ? "لم أتمكن من قراءة وزنك. اكتبي مثلاً: **وزني اليوم ٧٠ كيلو** وسأسجله لكِ."
        : "I couldn't read your weight. Try something like: **my weight today is 70 kg**.";
      await updateContext(sessionId, baseContext, intent);
      logAdvancedCoachEvent({ sessionId, intent: "check_in", usedAI: false, outcome: "parse_failed" });
      return { intent, text, facts: [], quickActions: buildActions(snapshot, intent, baseContext) };
    }

    const savedCheckIn = await createAdvancedCheckIn(user?.id ?? null, sessionId, parsed);
    if (!savedCheckIn) {
      await updateContext(sessionId, baseContext, intent);
      return {
        intent,
        text:
          lang === "en"
            ? "I can help you log your weight, but this feature is currently unavailable."
            : "أقدر أساعدك في تسجيل وزنك، لكن هذه الخاصية غير متاحة حاليًا.",
        facts: [],
        quickActions: buildActions(snapshot, intent, baseContext),
      };
    }

    const { checkIn, previous } = savedCheckIn;
    const draft = buildCheckInReply(lang, checkIn, previous, profile);
    const { text, usedAI } = await phraseStructuredReply({ lang, intent, userMessage, draft, facts: [] });

    await updateContext(sessionId, baseContext, intent);
    logAdvancedCoachEvent({ sessionId, intent: "check_in", usedAI, outcome: "check_in" });

    return {
      intent,
      text,
      facts: [],
      quickActions: buildActions(snapshot, intent, baseContext),
      usedAI,
    };
  }

  // ── Food check ─────────────────────────────────────────────────────────────
  if (intent === "food_check") {
    const draft = buildFoodCheckReply(lang, userMessage, profile);
    const { text, usedAI } = await phraseStructuredReply({ lang, intent, userMessage, draft, facts: [] });
    await updateContext(sessionId, baseContext, intent);
    logAdvancedCoachEvent({ sessionId, intent: "food_check", usedAI, outcome: "food_check" });
    return { intent, text, facts: [], quickActions: buildActions(snapshot, intent, baseContext), usedAI };
  }

  // ── Class recommendation ───────────────────────────────────────────────────
  const classRecommendations =
    intent === "class_recommendation"
      ? recommendClasses(userMessage, snapshot.classes, lang, profile, attendance)
      : [];

  const draft =
    intent === "class_recommendation" && classRecommendations.length > 0
      ? lang === "en"
        ? `Based on your request${profile?.primaryGoal ? ` and your ${profile.primaryGoal} goal` : ""}${isAttendanceLow(attendance) ? " (easing back in after a gap)" : ""}, these classes look closest:\n${classRecommendations.map((c) => `- ${c.name} with ${c.trainer}`).join("\n")}`
        : `بناءً على طلبك${profile?.primaryGoal ? ` وهدفك في ${profile.primaryGoal}` : ""}${isAttendanceLow(attendance) ? " (مع مراعاة العودة التدريجية)" : ""}، هذه أقرب كلاسات لك:\n${classRecommendations.map((c) => `- ${c.name} مع ${c.trainer}`).join("\n")}`
      : buildIntentReply({
          lang,
          intent,
          knowledgeEntry,
          memberships: snapshot.memberships,
          offers: snapshot.offers,
          classes: snapshot.classes,
          trainers: snapshot.trainers,
          products: snapshot.products,
          account: snapshot.account,
          supportOnline: snapshot.supportOnline,
          profile,
          userMessage,
        });

  const facts = [
    ...snapshot.memberships.slice(0, 4).map((m) => `${m.name}:${m.price}`),
    ...snapshot.offers.slice(0, 3).map((o) => o.title),
    ...classRecommendations.slice(0, 3).map((c) => c.name),
  ].slice(0, 8);

  const { text: mainText, usedAI } = await phraseStructuredReply({ lang, intent, userMessage, draft, facts, knowledgeEntry });

  // ── Nudge ──────────────────────────────────────────────────────────────────
  const nudgeShownCount = baseContext.nudgeShownCount ?? 0;
  const nudge = buildAdvancedNudge({
    lang,
    profile,
    snapshot,
    lastIntent: intent,
    nudgeShownCount,
    messageCount,
  });

  const finalText = nudge ? `${mainText}${nudge.message}` : mainText;

  // Update context (bump nudgeShownCount if nudge was shown)
  const nextContext: CoachConversationContext = {
    ...baseContext,
    lang,
    lastIntent: intent,
    nudgeShownCount: nudge ? nudgeShownCount + 1 : nudgeShownCount,
  };
  await db.chatSession.update({
    where: { id: sessionId },
    data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() },
  });

  const outcome = intent === "class_recommendation" ? "class_suggested"
    : intent === "membership_recommendation" ? "membership_recommended"
    : intent;

  logAdvancedCoachEvent({ sessionId, intent, usedAI, outcome, sourceType: hasLiveKnowledgeConflict ? "mixed" : knowledgeEntry?.isMandatory ? "mandatory_knowledge" : knowledgeEntry ? "knowledge_base" : usedAI ? "general_fitness" : "safe_fallback", toolNames: toolContext.usedTools, fallbackUsed: !usedAI, errorCode: hasLiveKnowledgeConflict ? "knowledge_live_conflict" : toolContext.toolFailed ? "tool_failed" : undefined });

  return {
    intent,
    text: finalText,
    facts,
    quickActions: buildActions(snapshot, intent, nextContext),
    usedAI,
    sourceType: hasLiveKnowledgeConflict ? "mixed" : knowledgeEntry?.isMandatory ? "mandatory_knowledge" : knowledgeEntry ? "knowledge_base" : usedAI ? "general_fitness" : "safe_fallback",
    confidence: knowledgeEntry ? 0.82 : usedAI ? 0.72 : 0.45,
    actions: buildSafeActions(intent, snapshot.account.authenticated),
    requiresEscalation: detectSafetyFlags(userMessage).hasRisk,
    metadata: { usedTools: toolContext.usedTools, toolStatuses: toolContext.toolStatuses, resultCounts: toolContext.resultCounts, authenticated: Boolean(user?.id), toolFailed: toolContext.toolFailed, fallbackUsed: !usedAI, conflictDetected: hasLiveKnowledgeConflict },
  };
}

function buildSafeActions(intent: CoachIntent, authenticated: boolean) {
  const actions: NonNullable<CoachStructuredReply["actions"]> = [];
  const add = (id: "memberships" | "offers" | "classes" | "store" | "account") => {
    const page = COACH_PAGES.find((item) => item.id === id);
    if (page) actions.push(pageAction(page, "ar"));
  };
  if (intent === "pricing" || intent === "membership_recommendation") add("memberships");
  if (intent === "offer_lookup") add("offers");
  if (intent === "schedule_lookup" || intent === "class_recommendation") add("classes");
  if (intent === "product_help" || intent === "product_recommendation") add("store");
  if (intent === "account_summary" && authenticated) add("account");
  return actions;
}

async function updateContext(sessionId: string, context: CoachConversationContext, intent: CoachIntent) {
  const next: CoachConversationContext = { ...context, lastIntent: intent };
  await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(next), lastMessageAt: new Date() } });
}

export function extractConversationFacts(message: string, context: CoachConversationContext) {
  const numberAfter = (pattern: RegExp, min: number, max: number) => {
    const value = Number(message.match(pattern)?.[1]);
    return Number.isFinite(value) && value >= min && value <= max ? value : undefined;
  };
  const weight = numberAfter(/(?:وزني|وزن)\s*(\d+(?:\.\d+)?)/i, 30, 250);
  const height = numberAfter(/(?:طولي|طول)\s*(\d+)/i, 120, 230);
  const age = numberAfter(/(?:عمري|عمر)\s*(\d+)/i, 12, 80);
  const activity = /نشاطي\s*(?:قليل|خفيف)|\b(?:low)\s+activity\b/i.test(message) ? "low" as const : /نشاطي\s*(?:متوسط)|\b(?:medium)\s+activity\b/i.test(message) ? "medium" as const : /نشاطي\s*(?:عالي)|\b(?:high)\s+activity\b/i.test(message) ? "high" as const : undefined;
  const answers = { ...context.questionnaire.answers, ...(weight ? { weight } : {}), ...(height ? { height } : {}), ...(age ? { age } : {}), ...(activity ? { activity } : {}) };
  const changed = weight !== undefined || height !== undefined || age !== undefined || activity !== undefined;
  return changed ? { ...context, ...(weight ? { statedWeight: weight } : {}), questionnaire: { ...context.questionnaire, answers }, lastTopic: /(?:عايزة|عايز).*اخس|خسارة الوزن|weight loss/i.test(message) ? "weight_loss" as const : context.lastTopic } : null;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export async function initializeCoachSession(sessionId: string, lang: CoachLang = "ar") {
  const session = await getSessionWithRelations(sessionId);
  if (!session) return null;
  if (session.messages.length > 0) return session;

  const context = createDefaultContext(lang);
  await createBotMessage(sessionId, buildWelcomeMessage(lang), { intent: "greeting" });
  await db.chatSession.update({
    where: { id: sessionId },
    data: { context: serializeCoachContext(context), status: "open", mode: "bot", lastMessageAt: new Date() },
  });

  return getSessionWithRelations(sessionId);
}

export async function handleCoachMessage(sessionId: string, userMessage: string, lang: CoachLang = "ar") {
  const session = await db.chatSession.findUnique({
    where: { id: sessionId },
    include: { messages: { select: { id: true } } },
  });
  if (!session) return null;
  if (session.mode === "live") return getSessionWithRelations(sessionId);

  let context = parseCoachContext(session.context, lang);
  const factsContext = extractConversationFacts(userMessage, context);
  if (factsContext) {
    context = factsContext;
    // Context persistence is independent from tools/model phrasing; a failed write never suppresses the reply.
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(context), lastMessageAt: new Date() } }).catch(() => {});
  }
  const understanding = await understandCoachMessage(userMessage, lang, { lastIntent: context.lastIntent, currentEntity: context.currentEntity, lastDomain: context.lastDomain, lastActionTarget: context.lastActionTarget, lastEntities: context.lastEntities, contextUpdatedAt: context.contextUpdatedAt });
  const intent = understanding.legacyIntent;
  const messageCount = (session as { messages: { id: string }[] }).messages.length;

  let reply = await buildDeterministicReply({ sessionId, userMessage, intent, lang, context, messageCount, understanding });
  // Never leave a customer turn without a visible assistant outcome.
  if (!reply.text?.trim()) reply = { ...reply, text: lang === "ar" ? "معلش، حصلت مشكلة وأنا بجهز الرد. جربي تاني بعد لحظة." : "Sorry, there was a problem preparing the reply. Please try again in a moment.", sourceType: "safe_fallback", metadata: { ...(reply.metadata ?? {}), fallbackUsed: true, fallbackReason: "empty_reply_guard" } };

  const resultCounts = reply.metadata?.resultCounts as Record<string, number> | undefined;
  const successfulCatalogTurn = !understanding.safetyFlags.length && understanding.intent !== "clarification_required" && !reply.metadata?.toolFailed && (understanding.domain !== null || understanding.intent === "site_navigation");
  if (successfulCatalogTurn) {
    const total = Number(resultCounts?.searchPackages ?? resultCounts?.searchMemberships ?? resultCounts?.searchProducts ?? resultCounts?.searchClassSchedule ?? resultCounts?.searchOffers ?? 0);
    const nextContext: CoachConversationContext = { ...context, lastIntent: intent, lastDomain: understanding.domain, lastEntities: understanding.extractedEntities, lastListMode: understanding.listAll, lastSort: understanding.sort, lastTemporalFilter: understanding.temporalFilter, lastActionTarget: understanding.intent === "site_navigation" ? String(understanding.extractedEntities.pageId ?? context.lastActionTarget ?? "") : understanding.domain, lastResultCount: total, lastResultIds: [], contextUpdatedAt: new Date().toISOString() };
    await db.chatSession.update({ where: { id: sessionId }, data: { context: serializeCoachContext(nextContext), lastMessageAt: new Date() } });
  }

  if (isCoachDebugEnabled()) {
    const metadata = reply.metadata ?? {};
    const trace = createCoachDebugTrace({ detectedIntent: intent, transcriptReceived: true, requiresModel: understanding.requiresModel, allowedTools: understanding.allowedTools, finalTextGenerated: Boolean(reply.text?.trim()), actionsGenerated: Boolean(reply.actions?.length || reply.action), rawStageMatched: understanding.safetyFlags.length ? "safety" : understanding.contextReference ? "context" : "semantic", safetyFlags: understanding.safetyFlags, semanticIntent: understanding.intent, finalIntent: reply.intent, extractedEntities: understanding.extractedEntities, listAll: understanding.listAll, sort: understanding.sort, temporalFilter: understanding.temporalFilter, contextDomainBefore: context.lastDomain, contextDomainAfter: successfulCatalogTurn ? understanding.domain : context.lastDomain, referencedPreviousTurn: understanding.contextReference, clarificationUsed: understanding.intent === "clarification_required", legacyFallbackUsed: understanding.intent === "general_fitness" && intent === "unknown", selectedTools: metadata.usedTools, toolStatuses: metadata.toolStatuses, resultCounts: metadata.resultCounts, authenticated: Boolean((metadata.authenticated as boolean | undefined)), sourceType: reply.sourceType ?? "safe_fallback", fallbackUsed: Boolean(metadata.fallbackUsed ?? !reply.usedAI), fallbackReason: metadata.fallbackReason, llmUsed: Boolean(reply.usedAI) });
    if (trace) console.info(trace);
  }

  if (!reply.switchToLive && !reply.closeSession && reply.text) {
    await createBotMessage(sessionId, reply.text, {
      intent: reply.intent,
      recommendedMembershipId: reply.recommendedMembershipId ?? null,
      quickActions: reply.quickActions,
      usedAI: reply.usedAI ?? false,
      action: reply.action,
      structured: { answer: reply.text, intent: understanding.intent, language: lang === "ar" ? "ar-EG" : "en", voiceStyle: lang === "ar" ? "friendly_egyptian" : "friendly", sourceType: reply.sourceType ?? "safe_fallback", confidenceInternal: reply.confidence ?? understanding.confidence, actions: reply.actions ?? [], cards: [], totalResults: Number((reply.metadata?.resultCounts as Record<string, number> | undefined)?.searchPackages ?? (reply.metadata?.resultCounts as Record<string, number> | undefined)?.searchMemberships ?? (reply.metadata?.resultCounts as Record<string, number> | undefined)?.searchProducts ?? (reply.metadata?.resultCounts as Record<string, number> | undefined)?.searchClassSchedule ?? 0), shownResults: 0, hasMore: false, listMode: understanding.listAll, voiceSummary: null, clarificationQuestion: understanding.intent === "clarification_required" ? reply.text : null, usedTools: (reply.metadata?.usedTools as string[] | undefined) ?? [], toolStatuses: (reply.metadata?.toolStatuses as Record<string, string> | undefined) ?? {}, fallbackUsed: (reply.metadata?.fallbackUsed as boolean | undefined) ?? !reply.usedAI, requiresAuthentication: understanding.requiresAuthentication, requiresEscalation: reply.requiresEscalation ?? false },
    });
  }

  return getSessionWithRelations(sessionId);
}

export async function buildCoachPayload(
  session: ChatSessionWithRelations | null,
  lang: CoachLang = "ar",
) {
  if (!session) return null;

  const context = parseCoachContext(session.context, lang);
  const user = await getCurrentAppUser().catch(() => null);
  const { snapshot } = await getCoachToolContext({ intent: context.lastIntent ?? "unknown", message: "", lang, userId: user?.id ?? null });

  return {
    ...session,
    quickActions: buildActions(snapshot, context.lastIntent, context, session.mode === "live"),
  };
}
