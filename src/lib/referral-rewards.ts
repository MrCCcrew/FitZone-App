import { db } from "@/lib/db";
import { getRewardSettings } from "@/lib/reward-settings";
import { sendOnePush } from "@/lib/push";
import { postPromotionalWalletCreditJournal } from "@/lib/accounting-service";

/** Registrations through her link (not blocked as the same device) that earn her the one-time sign-up bonus. */
export const REFERRAL_SIGNUP_MILESTONE = 3;
export const REFERRAL_SIGNUP_BONUS_SOURCE = "referral_signup_bonus";

/** True when an account was already created from this phone / computer. */
export async function deviceAlreadyRegistered(deviceHash: string | null | undefined): Promise<boolean> {
  if (!deviceHash) return false;
  const hit = await db.user.findFirst({ where: { referralDeviceHash: deviceHash }, select: { id: true } });
  return Boolean(hit);
}

/** Notification in her account + a push to her devices (best effort). */
export async function notifyReferralReward(userId: string, title: string, body: string) {
  await db.notification.create({ data: { userId, title, body, type: "success", url: "/account?tab=wallet" } }).catch(() => null);
  const subs = await db.pushSubscription.findMany({ where: { userId }, select: { id: true, endpoint: true, p256dh: true, auth: true } }).catch(() => []);
  for (const s of subs) {
    const r = await sendOnePush({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, { title, body, url: "/account?tab=wallet" }).catch(() => null);
    if (r?.expired) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => null);
  }
}

/**
 * Once 3 customers have registered through her referral link she gets the referral reward (e.g. 50 EGP)
 * ONE time only — more registrations add nothing. Each referred customer who then subscribes earns her the
 * reward again (payments/service.ts). Idempotent: safe to call after every referral sign-up.
 */
export async function grantReferralSignupMilestone(referralId: string): Promise<boolean> {
  const cfg = await getRewardSettings();
  const value = Number(cfg.referralRewardValue ?? 0);
  if (!(value > 0)) return false;

  const granted = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM Referral WHERE id = ${referralId} FOR UPDATE`;
    const referral = await tx.referral.findUnique({ where: { id: referralId }, select: { id: true, userId: true } });
    if (!referral) return null;
    const count = await tx.referralUsage.count({
      where: { referralId, OR: [{ antiAbuseRewardEligible: null }, { antiAbuseRewardEligible: true }] },
    });
    // One sign-up bonus per referrer, ever.
    const due = count >= REFERRAL_SIGNUP_MILESTONE ? 1 : 0;
    if (due < 1) return null;

    const wallet = await tx.wallet.upsert({
      where: { userId: referral.userId },
      update: {},
      create: { userId: referral.userId, balance: 0, referralBalance: 0 },
    });
    const paid = await tx.walletTransaction.count({ where: { walletId: wallet.id, source: REFERRAL_SIGNUP_BONUS_SOURCE } });
    const toGive = due - paid;
    if (toGive < 1) return null;

    for (let i = 0; i < toGive; i += 1) {
      const walletTransaction = await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          amount: value,
          type: "credit",
          source: REFERRAL_SIGNUP_BONUS_SOURCE,
          description: `مكافأة إحالة — ${REFERRAL_SIGNUP_MILESTONE} عميلات سجلوا من لينكك`,
        },
      });
      await postPromotionalWalletCreditJournal(tx, walletTransaction.id, value);
    }
    const total = value * toGive;
    await tx.wallet.update({ where: { id: wallet.id }, data: { balance: { increment: total }, referralBalance: { increment: total } } });
    await tx.referral.update({ where: { id: referralId }, data: { totalEarned: { increment: total } } });
    return { userId: referral.userId, total, count };
  });

  if (!granted) return false;
  await notifyReferralReward(
    granted.userId,
    `🎉 كسبتي ${granted.total} جنيه مكافأة إحالة`,
    `${granted.count} عميلات سجلوا من لينك الإحالة بتاعك. الرصيد في محفظتك، وبيتستخدم في تجديد اشتراكك (مش أول اشتراك، ومش في المتجر). وكل واحدة من اللي سجلوا تشترك هتكسبي عليها ${value} جنيه كمان.`,
  );
  return true;
}
