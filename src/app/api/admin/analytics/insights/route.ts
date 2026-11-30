import { NextResponse } from "next/server";
import { withAnalyticsAccess } from "@/lib/analytics/admin-route";
import { getAnalyticsInsights, getAnalyticsLive } from "@/lib/analytics/admin-insights";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const access = await withAnalyticsAccess(request);
  if ("response" in access) return access.response;
  if (new URL(request.url).searchParams.get("live") === "1") return NextResponse.json(await getAnalyticsLive());
  let siteHost: string | null = null;
  try {
    siteHost = new URL(process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || request.url).hostname.replace(/^www\./, "");
  } catch {
    siteHost = null;
  }
  return NextResponse.json(await getAnalyticsInsights(access.filters, siteHost));
}
