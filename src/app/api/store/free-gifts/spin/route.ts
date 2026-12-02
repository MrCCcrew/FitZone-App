import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { getGameSettings } from "@/lib/store-free-gifts-game-settings";
import { pickByWeight, playablePool, savePlay } from "@/lib/store-free-gifts-play";

const COOKIE = "fitzone-game-token";

/** The wheel game: one spin per session (the cards game is the other choice). */
export async function POST() {
  const settings = await getGameSettings();
  if (!settings.gameEnabled) return NextResponse.json({ error: "game_disabled" }, { status: 403 });

  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE)?.value;
  if (!token) return NextResponse.json({ error: "no_session" }, { status: 400 });

  const dbx = db as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const session = await dbx.storeFreeGiftsSession.findUnique({ where: { token } }).catch(() => null);
  if (!session || session.status !== "active") return NextResponse.json({ error: "invalid_session" }, { status: 400 });
  if (session.spinsDone > 0 || session.cardsDone > 0) return NextResponse.json({ error: "already_played" }, { status: 409 });

  const pool = playablePool(settings);
  const { item, index } = pickByWeight(pool);
  const saved = await savePlay(session.id, item, { slotIndex: index }).catch((err) => {
    console.error("[SPIN] save error:", err);
    return undefined;
  });
  if (saved === undefined) return NextResponse.json({ error: "db_error" }, { status: 500 });
  if (saved === null) return NextResponse.json({ error: "already_played" }, { status: 409 });

  return NextResponse.json({
    ok: true,
    reward: { type: item.type, value: item.value, labelAr: item.labelAr, labelEn: item.labelEn },
    slotIndex: index,
    giftSlotsCount: saved.giftSlotsCount,
  });
}
