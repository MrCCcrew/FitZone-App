import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { getCurrentAppUser } from "@/lib/app-session";
import { getGameSettings } from "@/lib/store-free-gifts-game-settings";
import { playablePool } from "@/lib/store-free-gifts-play";

const COOKIE = "fitzone-game-token";

async function getOrCreateSession(token: string | null, userId: string | null) {
  const dbx = db as any;
  if (token) {
    const s = await dbx.storeFreeGiftsSession.findUnique({ where: { token } }).catch(() => null);
    if (s && s.status === "active") {
      if (!s.userId && userId) await dbx.storeFreeGiftsSession.update({ where: { id: s.id }, data: { userId } }).catch(() => {});
      return s;
    }
  }
  // Create new session
  const settings = await getGameSettings();
  const expiresAt = settings.sessionDurationMinutes > 0
    ? new Date(Date.now() + settings.sessionDurationMinutes * 60_000) : null;
  const session = await dbx.storeFreeGiftsSession.create({
    data: {
      userId,
      giftSlotsCount: settings.freeGiftSlotsCount,
      expiresAt,
      cardsData: "[]",
      selectedProductIds: "[]",
    },
  });
  return session;
}

export async function GET(req: NextRequest) {
  try {
  const settings = await getGameSettings();
  if (!settings.gameEnabled) return NextResponse.json({ gameEnabled: false });

  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE)?.value ?? null;
  const user = await getCurrentAppUser();
  const userId = user?.id ?? null;

  if (!userId) return NextResponse.json({ requiresLogin: true });

  const dbx = db as any;

  // ── Cooldown check: admin override first, then natural 30-day window ────────
  const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
  const OVERRIDES_KEY = "gift_game_user_overrides";
  const now = new Date();

  // Check admin override table (takes priority over natural cooldown)
  const overrideRecord = await db.siteContent.findUnique({ where: { section: OVERRIDES_KEY } }).catch(() => null);
  let overrides: Record<string, string> = {};
  try { overrides = JSON.parse(overrideRecord?.content ?? "{}") as Record<string, string>; } catch { /* noop */ }
  const adminOverrideDate = userId && userId in overrides ? new Date(overrides[userId]) : undefined;

  if (adminOverrideDate !== undefined) {
    if (adminOverrideDate > now) {
      // Admin set a future restriction → block until that date
      return NextResponse.json({ gameEnabled: true, cooldown: true, cooldownUntil: adminOverrideDate.toISOString() });
    }
    // Admin override is in the past (or epoch = allow immediately) → skip natural cooldown below
  } else {
    // No admin override → check natural 30-day cooldown
    const cutoff = new Date(Date.now() - COOLDOWN_MS);
    const recentConfirmed = await dbx.storeFreeGiftsSession.findFirst({
      where: { userId, status: "confirmed", confirmedAt: { gte: cutoff } },
      orderBy: { confirmedAt: "desc" },
    }).catch(() => null);
    if (recentConfirmed?.confirmedAt) {
      const cooldownUntil = new Date(new Date(recentConfirmed.confirmedAt).getTime() + COOLDOWN_MS);
      return NextResponse.json({ gameEnabled: true, cooldown: true, cooldownUntil: cooldownUntil.toISOString() });
    }
  }

  let session: Awaited<ReturnType<typeof getOrCreateSession>>;
  try {
    session = await getOrCreateSession(token, userId);
  } catch (sessionErr) {
    console.error("[FREE_GIFTS_GAME] session error:", sessionErr);
    return NextResponse.json({ error: "session_error" }, { status: 500 });
  }

  // Eligible products — combine admin-selected IDs with any products marked as "gift only"
  let eligibleProducts: { id: string; name: string; images: string | null; price: number; category: string }[] = [];
  try {
    // Load gift-only product IDs from siteContent
    let giftOnlyIds: string[] = [];
    const giftOnlyRecord = await db.siteContent.findUnique({ where: { section: "gift_only_products" } });
    if (giftOnlyRecord) {
      try {
        const parsed = JSON.parse(giftOnlyRecord.content) as { ids?: unknown };
        giftOnlyIds = Array.isArray(parsed.ids) ? (parsed.ids as string[]).filter((x) => typeof x === "string") : [];
      } catch { giftOnlyIds = []; }
    }

    const allEligibleIds = [...new Set([...settings.eligibleGiftProductIds, ...giftOnlyIds])];

    if (allEligibleIds.length > 0) {
      eligibleProducts = await db.product.findMany({
        where: { id: { in: allEligibleIds }, isActive: true, deletedAt: null },
        select: { id: true, name: true, images: true, price: true, category: true },
      });
    }
  } catch { eligibleProducts = []; }

  // Sessions from the old 3-step game (spun, card not picked yet) go straight to picking gifts.
  if ((session.spinsDone > 0 || session.cardsDone > 0) && session.step < 3) {
    await dbx.storeFreeGiftsSession.update({ where: { id: session.id }, data: { step: 3 } }).catch(() => {});
    session.step = 3;
  }

  // Referral progress for invite panel
  let referralProgress = 0;
  let referralCode: string | null = null;
  if (userId) {
    const referral = await db.referral.findUnique({ where: { userId }, select: { code: true, usages: { select: { referredUserId: true } } } }).catch(() => null);
    if (referral) {
      referralCode = referral.code;
      referralProgress = referral.usages.length;
    }
  }

  // Parse stored cards (don't reveal unrevealed contents to client)
  let cardsForClient: { index: number; revealed: boolean; labelAr?: string; labelEn?: string; type?: string; icon?: string }[] = [];
  try {
    const cardsData = JSON.parse(session.cardsData) as { type: string; icon?: string; value: number; labelAr: string; labelEn?: string; revealed: boolean }[];
    cardsForClient = cardsData.map((c, i) => {
      const poolItem = settings.rewardsPool.find(r => r.type === c.type && r.labelAr === c.labelAr);
      return {
        index: i,
        revealed: c.revealed,
        ...(c.revealed ? { labelAr: c.labelAr, labelEn: c.labelEn ?? poolItem?.labelEn ?? c.labelAr, type: c.type, icon: c.icon ?? poolItem?.icon ?? "" } : {}),
      };
    });
  } catch { cardsForClient = []; }

  const selectedProductIds: string[] = (() => { try { return JSON.parse(session.selectedProductIds); } catch { return []; } })();

  const wheelSegments = playablePool(settings).map(r => ({
    id: r.id, labelAr: r.labelAr, labelEn: r.labelEn ?? "", type: r.type, icon: r.icon ?? "",
  }));

  const baseUrl = (process.env.NEXTAUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "https://fitzoneland.com").replace(/\/$/, "");
  const referralLink = referralCode
    ? `${baseUrl}/r/${referralCode}`
    : null;

  const res = NextResponse.json({
    gameEnabled: true,
    token: session.token,
    step: session.step,
    spinDone: session.spinsDone > 0 || session.cardsDone > 0,
    playedWith: session.cardsDone > 0 ? "cards" : session.spinsDone > 0 ? "wheel" : null,
    spinResult: session.spinsDone > 0 || session.cardsDone > 0 ? (() => {
      const poolItem = settings.rewardsPool.find(r => r.type === session.spinRewardType && r.labelAr === session.spinLabelAr);
      return { labelAr: session.spinLabelAr, labelEn: poolItem?.labelEn ?? session.spinLabelAr ?? "", type: session.spinRewardType, value: session.spinRewardValue ?? 0 };
    })() : null,
    cardsDone: session.cardsDone,
    maxCardPicks: settings.maxCardPicksPerUser,
    cards: cardsForClient,
    selectedProductIds,
    giftSlotsCount: session.giftSlotsCount,
    expiresAt: session.expiresAt?.toISOString() ?? null,
    eligibleProducts,
    wheelSegments,
    referralProgress,
    referralGoal: settings.requiredInvites,
    referralLink,
  });
  res.cookies.set(COOKIE, session.token, { httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24, path: "/" });
  res.headers.set("Cache-Control", "no-store");
  return res;
  } catch (err) {
    console.error("[FREE_GIFTS_GAME]", err);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
