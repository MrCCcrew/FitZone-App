import { NextResponse } from "next/server";
import { publicLaunchBanner } from "@/lib/launch-banner";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  try {
    const banner = await publicLaunchBanner();
    return NextResponse.json(
      { enabled: Boolean(banner), banner, serverNow: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ enabled: false, banner: null }, { headers: { "Cache-Control": "no-store" } });
  }
}
