import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { AI_PROVIDER_PREVIEW_COOKIE, anthropicConfigured, currentTextProvider, previewCookieValue } from "@/lib/ai-coach/text-provider";

export const dynamic = "force-dynamic";

/**
 * Admin only: /api/admin/ai-coach/text-preview?use=claude  -> YOUR chats with the coach use Claude (customers unchanged)
 *             ?use=openai -> your chats use OpenAI        ?use=off -> back to the server setting
 * Without ?use it just reports the state. Opens the home page with the coach afterwards.
 */
export async function GET(req: Request) {
  const guard = await requireAdminFeature("knowledge");
  if ("error" in guard) return guard.error;
  const use = new URL(req.url).searchParams.get("use");
  if (!use) {
    return NextResponse.json({ serverProvider: currentTextProvider(), claudeKeySaved: anthropicConfigured() });
  }
  const res = new NextResponse(null, { status: 307, headers: { Location: "/", "Cache-Control": "no-store" } });
  if (use === "off") {
    res.cookies.set(AI_PROVIDER_PREVIEW_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  }
  const provider = use === "claude" || use === "anthropic" ? "anthropic" : use === "openai" ? "openai" : null;
  if (!provider) return NextResponse.json({ error: "use=claude | openai | off" }, { status: 400 });
  if (provider === "anthropic" && !anthropicConfigured()) return NextResponse.json({ error: "Claude key is not saved on the server yet" }, { status: 409 });
  res.cookies.set(AI_PROVIDER_PREVIEW_COOKIE, `${provider}.${previewCookieValue(guard.session.user.id)}`, {
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
