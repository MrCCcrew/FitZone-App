import { NextResponse } from "next/server";
import { getGameSettings } from "@/lib/store-free-gifts-game-settings";
import { getAppSession } from "@/lib/app-session";

export async function GET() {
  const settings = await getGameSettings();
  const session = await getAppSession().catch(() => null);
  return NextResponse.json({ enabled: settings.gameEnabled, loggedIn: Boolean(session) });
}
