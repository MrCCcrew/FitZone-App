import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

const COOKIE = "fitzone-game-token";

/**
 * Kept for old pages only. The extra gifts of a bonus chest are now added once, when the
 * game is played (see store-free-gifts-play). This route changes nothing: before, every call
 * added more free gifts.
 */
export async function POST() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE)?.value;
  if (!token) return NextResponse.json({ error: "no_session" }, { status: 400 });
  const dbx = db as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const session = await dbx.storeFreeGiftsSession.findUnique({ where: { token }, select: { giftSlotsCount: true } }).catch(() => null);
  if (!session) return NextResponse.json({ error: "invalid_session" }, { status: 400 });
  return NextResponse.json({ ok: true, giftSlotsCount: session.giftSlotsCount });
}
