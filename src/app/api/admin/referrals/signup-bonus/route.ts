import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { db } from "@/lib/db";
import { getRewardSettings } from "@/lib/reward-settings";
import { REFERRAL_SIGNUP_BONUS_SOURCE, REFERRAL_SIGNUP_MILESTONE, grantReferralSignupMilestone } from "@/lib/referral-rewards";

export const dynamic = "force-dynamic";

/**
 * Catch-up for the one-time sign-up referral reward (new rule): customers whose referral link already brought
 * a registration before the rule existed.
 * GET  → who would get it (nothing is paid) · POST {confirm:true} → pay them (each once, idempotent).
 */
async function owed() {
  const referrals = await db.referral.findMany({
    where: { usages: { some: { OR: [{ antiAbuseRewardEligible: null }, { antiAbuseRewardEligible: true }] } } },
    select: {
      id: true,
      user: { select: { name: true, phone: true, wallet: { select: { id: true } } } },
      _count: { select: { usages: { where: { OR: [{ antiAbuseRewardEligible: null }, { antiAbuseRewardEligible: true }] } } } },
    },
  });
  const walletIds = referrals.map((r) => r.user.wallet?.id).filter((v): v is string => Boolean(v));
  const paid = new Set(
    (
      await db.walletTransaction.findMany({
        where: { walletId: { in: walletIds }, source: REFERRAL_SIGNUP_BONUS_SOURCE },
        select: { walletId: true },
      })
    ).map((t) => t.walletId),
  );
  return referrals
    .filter((r) => r._count.usages >= REFERRAL_SIGNUP_MILESTONE && !(r.user.wallet && paid.has(r.user.wallet.id)))
    .map((r) => ({ referralId: r.id, name: r.user.name, phone: r.user.phone, registrations: r._count.usages }));
}

export async function GET() {
  const guard = await requireAdminFeature("rewards");
  if ("error" in guard) return guard.error;
  const cfg = await getRewardSettings();
  const list = await owed();
  return NextResponse.json({ amount: Number(cfg.referralRewardValue ?? 0), count: list.length, customers: list }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const guard = await requireAdminFeature("rewards");
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { confirm?: unknown } | null;
  if (body?.confirm !== true) return NextResponse.json({ error: "confirm required" }, { status: 400 });
  const list = await owed();
  let paidCount = 0;
  for (const r of list) {
    if (await grantReferralSignupMilestone(r.referralId).catch(() => false)) paidCount += 1;
  }
  return NextResponse.json({ paid: paidCount, of: list.length }, { headers: { "Cache-Control": "no-store" } });
}
