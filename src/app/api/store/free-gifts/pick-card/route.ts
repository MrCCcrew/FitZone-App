import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { getGameSettings } from "@/lib/store-free-gifts-game-settings";
import { pickByWeight, playablePool, savePlay } from "@/lib/store-free-gifts-play";

const COOKIE = "fitzone-game-token";

/**
 * The cards game: three face-down cards, she turns one. That card is her prize;
 * the other two are shown afterwards. One play per session (the wheel is the other choice).
 */
export async function POST(req: Request) {
  const settings = await getGameSettings();
  if (!settings.gameEnabled) return NextResponse.json({ error: "game_disabled" }, { status: 403 });

  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE)?.value;
  if (!token) return NextResponse.json({ error: "no_session" }, { status: 400 });

  const body = (await req.json().catch(() => ({}))) as { index?: number; cardIndex?: number };
  const cardIndex = body.index ?? body.cardIndex;
  if (typeof cardIndex !== "number" || !Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex > 2) {
    return NextResponse.json({ error: "invalid_index" }, { status: 400 });
  }

  const dbx = db as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const session = await dbx.storeFreeGiftsSession.findUnique({ where: { token } }).catch(() => null);
  if (!session || session.status !== "active") return NextResponse.json({ error: "invalid_session" }, { status: 400 });
  if (session.spinsDone > 0 || session.cardsDone > 0) return NextResponse.json({ error: "already_played" }, { status: 409 });

  const pool = playablePool(settings);
  const cards = Array.from({ length: 3 }, () => {
    const { item } = pickByWeight(pool);
    return { type: item.type, icon: item.icon ?? "", value: item.value, labelAr: item.labelAr, labelEn: item.labelEn ?? "", revealed: true };
  });
  const picked = cards[cardIndex];
  const item = pool.find((r) => r.type === picked.type && r.labelAr === picked.labelAr) ?? pool[0];

  const saved = await savePlay(session.id, item, { cards }).catch((err) => {
    console.error("[PICK_CARD] save error:", err);
    return undefined;
  });
  if (saved === undefined) return NextResponse.json({ error: "db_error" }, { status: 500 });
  if (saved === null) return NextResponse.json({ error: "already_played" }, { status: 409 });

  return NextResponse.json({
    ok: true,
    card: { type: picked.type, icon: picked.icon, value: picked.value, labelAr: picked.labelAr, labelEn: picked.labelEn },
    allCards: cards.map((c, i) => ({ index: i, revealed: true, labelAr: c.labelAr, labelEn: c.labelEn, type: c.type, icon: c.icon })),
    giftSlotsCount: saved.giftSlotsCount,
  });
}
