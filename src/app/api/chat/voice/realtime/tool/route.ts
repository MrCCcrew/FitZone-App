import { NextResponse } from "next/server";
import { isForbiddenRealtimeToolRequest, realtimeVoiceSummary } from "@/lib/ai-coach/voice/route-helpers";
import { z } from "zod";
import { db } from "@/lib/db";
import { ownsCoachSession } from "@/lib/ai-coach/session-guard";
import { handleCoachMessage } from "@/lib/ai-coach/engine";
import { understandCoachMessage } from "@/lib/ai-coach/understanding";
import { getNutritionDoctorInteractive, getSiteOverviewInteractive, searchGoalsInteractive, searchMembershipsInteractive, searchOffersInteractive, searchPackagesInteractive, searchSchedulesInteractive, searchTrainersInteractive, searchTrialClassesInteractive } from "@/lib/ai-coach/interactive-tools";
import { getCurrentAppUser } from "@/lib/app-session";
import { assertActiveVoiceToolSession, voiceQuotaEnabled, VoiceQuotaError } from "@/lib/ai-coach/voice/quota";

const names = ["searchMemberships", "searchPackages", "searchOffers", "searchProducts", "searchClassSchedule", "getAccountSummary", "getPageLink", "searchTrainers", "searchGoals", "searchTrialClasses", "getNutritionDoctor", "getSiteOverview"] as const;
const schema = z.object({ sessionId: z.string().min(8).max(128), voiceSessionId: z.string().length(64).optional(), name: z.enum(names), arguments: z.object({ query: z.string().trim().max(1800).optional(), pageId: z.string().trim().max(64).optional() }).strict(), lang: z.enum(["ar", "en"]).default("ar") });
const fallbackQuery: Partial<Record<(typeof names)[number], string>> = { searchMemberships: "الاشتراكات", searchPackages: "الباقات", searchOffers: "العروض", searchProducts: "منتجات المتجر", searchClassSchedule: "مواعيد الكلاسات", searchTrainers: "المدربات", searchGoals: "الأهداف", searchTrialClasses: "الكلاسات التجريبية" };
// The voice model gets a short, clean result: the exact names/prices/times to say and nothing else to guess from.
const VOICE_FIELDS = ["id", "name", "title", "price", "date", "time", "trainer", "specialty", "endAt", "duration", "sessionsCount", "consultationFee"] as const;
function forVoice(result: { status: string; resultCount: number; spokenSummary: string; data: unknown[]; cards?: unknown; navigationTarget?: unknown }) {
  const items = (Array.isArray(result.data) ? result.data : []).slice(0, 8).map((row) => {
    const source = (row ?? {}) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of VOICE_FIELDS) if (source[key] != null && source[key] !== "") out[key] = source[key];
    if (source.priceAfter != null) out.price = source.priceAfter;
    return out;
  });
  return {
    allowed: true,
    status: result.status,
    resultCount: result.resultCount,
    answer: result.spokenSummary,
    data: items,
    cards: result.cards,
    navigationTarget: result.navigationTarget,
    rule: "Say only names, prices, dates and times that appear in answer or data. Never say a number that is not here. If resultCount is 0, say it is not available now.",
  };
}

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Tool unavailable.", ...(process.env.AI_COACH_VOICE_DEBUG_ENABLED === "true" ? { errorCode: "INVALID_ARGUMENTS" } : {}) }, { status: 400 });
  if (!(await ownsCoachSession(parsed.data.sessionId))) return NextResponse.json({ error: "Tool unavailable." }, { status: 403 });
  if (voiceQuotaEnabled()) {
    const user = await getCurrentAppUser();
    if (!user || !parsed.data.voiceSessionId) return NextResponse.json({ errorCode: "VOICE_SESSION_REQUIRED" }, { status: 403 });
    try {
      await assertActiveVoiceToolSession({ voiceSessionId: parsed.data.voiceSessionId, userId: user.id, chatSessionId: parsed.data.sessionId });
    } catch (error) {
      const errorCode = error instanceof VoiceQuotaError ? error.code : "VOICE_SESSION_UNAVAILABLE";
      return NextResponse.json({ errorCode }, { status: 403 });
    }
  }
  const query = parsed.data.arguments.query || (parsed.data.name === "getPageLink" ? `افتح ${parsed.data.arguments.pageId ?? ""}` : fallbackQuery[parsed.data.name] ?? "");
  if (!query && !["getNutritionDoctor", "getSiteOverview"].includes(parsed.data.name)) return NextResponse.json({ error: "Tool arguments invalid." }, { status: 400 });
  if (isForbiddenRealtimeToolRequest(query)) return NextResponse.json({ result: { allowed: false, answer: "مش هقدر أنفذ تعديل أو عملية حساسة من المحادثة." } });
  if (query) {
    const safety = await understandCoachMessage(query, parsed.data.lang);
    if (safety.safetyFlags.length || safety.intent === "privacy_guard" || safety.intent === "forbidden_write_action") return NextResponse.json({ result: { allowed: false, answer: "مش هقدر أساعد في طلب فيه بيانات خاصة أو تعديل." } });
  }
  if (parsed.data.name === "searchOffers") return NextResponse.json({ result: forVoice(await searchOffersInteractive(query)) });
  if (parsed.data.name === "searchMemberships") return NextResponse.json({ result: forVoice(await searchMembershipsInteractive(query)) });
  if (parsed.data.name === "searchPackages") return NextResponse.json({ result: forVoice(await searchPackagesInteractive(query)) });
  if (parsed.data.name === "searchClassSchedule") return NextResponse.json({ result: forVoice(await searchSchedulesInteractive(query)) });
  if (parsed.data.name === "searchTrainers") return NextResponse.json({ result: forVoice(await searchTrainersInteractive(query)) });
  if (parsed.data.name === "searchGoals") return NextResponse.json({ result: forVoice(await searchGoalsInteractive(query)) });
  if (parsed.data.name === "searchTrialClasses") return NextResponse.json({ result: forVoice(await searchTrialClassesInteractive(query)) });
  if (parsed.data.name === "getNutritionDoctor") return NextResponse.json({ result: forVoice(await getNutritionDoctorInteractive()) });
  if (parsed.data.name === "getSiteOverview") return NextResponse.json({ result: forVoice(await getSiteOverviewInteractive()) });
  const understanding = await understandCoachMessage(query, parsed.data.lang);
  const expected: Record<(typeof names)[number], string[]> = { searchMemberships: ["memberships"], searchPackages: ["packages"], searchOffers: ["offers"], searchProducts: ["products"], searchClassSchedule: ["classes"], getAccountSummary: ["account"], getPageLink: ["site"], searchTrainers: [], searchGoals: [], searchTrialClasses: [], getNutritionDoctor: [], getSiteOverview: [] };
  if (!expected[parsed.data.name].includes(understanding.domain ?? "")) return NextResponse.json({ result: { allowed: false, answer: "استخدمي الأداة المناسبة للسؤال فقط." } });
  await handleCoachMessage(parsed.data.sessionId, query, parsed.data.lang);
  const message = await db.chatMessage.findFirst({ where: { sessionId: parsed.data.sessionId, senderType: "bot" }, orderBy: { createdAt: "desc" }, select: { content: true, metadata: true } });
  return NextResponse.json({ result: { allowed: true, answer: message ? realtimeVoiceSummary(message.content, message.metadata) : "معلش، مش متاح دلوقتي." } });
}
