import { NextResponse } from "next/server";
import { getGameSettings, type StoreFreeGiftsGameSettings } from "@/lib/store-free-gifts-game-settings";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";

const SECTION = "store_free_gifts_game";

export async function GET() {
  const { error } = await requireAdminFeature("store-free-gifts");
  if (error) return error;
  const settings = await getGameSettings();
  const dbx = db as any;
  const totalSessions = await dbx.storeFreeGiftsSession.count().catch(() => 0);
  const confirmedSessions = await dbx.storeFreeGiftsSession.count({ where: { status: "confirmed" } }).catch(() => 0);
  const withOrder = await dbx.storeFreeGiftsSession.count({ where: { status: "confirmed", storeOrderId: { not: null } } }).catch(() => 0);
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const last7Days = await dbx.storeFreeGiftsSession.count({ where: { createdAt: { gte: since } } }).catch(() => 0);
  return NextResponse.json({ settings, stats: { totalSessions, confirmedSessions, withOrder, last7Days } });
}

export async function PUT(req: Request) {
  const { error } = await requireAdminFeature("store-free-gifts");
  if (error) return error;
  const body = (await req.json().catch(() => null)) as Partial<StoreFreeGiftsGameSettings> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
  const current = await getGameSettings();
  const num = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  const TYPES = new Set(["free_product", "points", "discount", "free_shipping", "bonus_chest", "wallet", "custom_gift"]);
  const pool = Array.isArray(body.rewardsPool) ? body.rewardsPool : current.rewardsPool;
  const rewardsPool = pool
    .filter((r) => r && typeof r === "object" && TYPES.has(String(r.type)) && String(r.labelAr ?? "").trim())
    .slice(0, 12)
    .map((r) => ({
      id: String(r.id || Math.random().toString(36).slice(2, 10)).slice(0, 40),
      labelAr: String(r.labelAr).trim().slice(0, 40),
      labelEn: String(r.labelEn ?? "").trim().slice(0, 40),
      type: String(r.type),
      icon: String(r.icon ?? "🎁").slice(0, 8),
      // discount is a percent (max 100); points / wallet / extra slots are amounts
      value: num(r.value, 0, r.type === "discount" ? 100 : 100000, 0),
      weight: num(r.weight, 1, 100, 10),
      active: bool(r.active, true),
      ...(r.productId ? { productId: String(r.productId).slice(0, 64) } : {}),
    }));
  // The wheel shows at most 8 slices; a 9th active reward could be won without being on the wheel.
  if (rewardsPool.filter((r) => r.active).length > 8) {
    return NextResponse.json({ error: "العجلة بتاخد 8 مكافآت نشطة بالكتير. اقفل مكافأة أو أكتر." }, { status: 400 });
  }
  if (rewardsPool.filter((r) => r.active).length === 0 && bool(body.gameEnabled, current.gameEnabled)) {
    return NextResponse.json({ error: "لازم يكون فيه مكافأة واحدة نشطة على الأقل قبل تشغيل اللعبة." }, { status: 400 });
  }
  const ids = Array.isArray(body.eligibleGiftProductIds) ? body.eligibleGiftProductIds : current.eligibleGiftProductIds;
  const next: StoreFreeGiftsGameSettings = {
    ...current,
    gameEnabled: bool(body.gameEnabled, current.gameEnabled),
    maxSpinsPerUser: num(body.maxSpinsPerUser, 1, 10, current.maxSpinsPerUser),
    maxCardPicksPerUser: num(body.maxCardPicksPerUser, 1, 3, current.maxCardPicksPerUser),
    freeGiftSlotsCount: num(body.freeGiftSlotsCount, 1, 10, current.freeGiftSlotsCount),
    allowBonusChest: bool(body.allowBonusChest, current.allowBonusChest),
    requireInviteForBonus: bool(body.requireInviteForBonus, current.requireInviteForBonus),
    requiredInvites: num(body.requiredInvites, 0, 20, current.requiredInvites),
    minStoreCartSubtotal: num(body.minStoreCartSubtotal, 0, 1000000, current.minStoreCartSubtotal),
    eligibleGiftProductIds: [...new Set(ids.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 64)))].slice(0, 300),
    sessionDurationMinutes: num(body.sessionDurationMinutes, 30, 10080, current.sessionDurationMinutes),
    showCountdown: bool(body.showCountdown, current.showCountdown),
    rewardsPool,
  };
  await db.siteContent.upsert({
    where: { section: SECTION },
    create: { section: SECTION, content: JSON.stringify(next) },
    update: { content: JSON.stringify(next) },
  });
  return NextResponse.json({ ok: true, settings: next });
}
