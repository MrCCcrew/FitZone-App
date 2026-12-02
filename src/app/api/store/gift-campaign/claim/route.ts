import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import { db } from "@/lib/db";
import { getStoreCampaignSettings } from "@/lib/store-gift-campaign-settings";
import { storeGiftOrderOutcome } from "@/lib/store-gift-claim-settlement";
import {
  grantStoreGiftClaimAtomic,
  type StoreGiftRewardType,
} from "@/lib/store-gift-reward-service";

export async function POST(req: Request) {
  const currentUser =
    await getCurrentAppUser();

  if (!currentUser?.id) {
    return NextResponse.json(
      {
        error: "يجب تسجيل الدخول.",
      },
      {
        status: 401,
      },
    );
  }

  const userId = currentUser.id;

  const body =
    (await req.json()) as {
      orderId?: string;
    };

  const settings =
    await getStoreCampaignSettings();

  if (!settings.isActive) {
    return NextResponse.json(
      {
        error:
          "الحملة غير مفعلة حالياً.",
      },
      {
        status: 400,
      },
    );
  }

  const now = new Date();

  if (
    settings.startsAt &&
    new Date(settings.startsAt) > now
  ) {
    return NextResponse.json(
      {
        error: "الحملة لم تبدأ بعد.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    settings.endsAt &&
    new Date(settings.endsAt) < now
  ) {
    return NextResponse.json(
      {
        error: "انتهت مدة الحملة.",
      },
      {
        status: 400,
      },
    );
  }

  let conditionMet = false;
  let source =
    "store_cart_threshold";

  let storeOrderId:
    | string
    | null = null;

  // ── Store order condition ──────────────────────────
  if (body.orderId) {
    const order =
      await db.order.findFirst({
        where: {
          id: body.orderId,
          userId,
        },
        select: {
          id: true,
          businessUnit: true,
          subtotal: true,
          status: true,
          confirmedAt: true,
        },
      });

    if (
      !order ||
      order.businessUnit !== "store"
    ) {
      return NextResponse.json(
        {
          error:
            "الطلب غير مؤهل للحملة.",
        },
        {
          status: 400,
        },
      );
    }

    if (storeGiftOrderOutcome(order, settings.requireCompletedStoreOrder) === "cancel") {
      return NextResponse.json(
        { error: "الطلب ده اتلغى، فمش مؤهل للهدية." },
        { status: 400 },
      );
    }

    if (
      order.subtotal >=
      settings.minStoreCartSubtotal
    ) {
      conditionMet = true;
      source =
        "store_cart_threshold";
      storeOrderId = order.id;
    }
  }

  // ── Referral condition ─────────────────────────────
  if (
    !conditionMet &&
    settings.requireSuccessfulReferralSignup
  ) {
    const referral =
      await db.referral.findUnique({
        where: {
          userId,
        },
        select: {
          usages: {
            select: {
              referredUserId: true,
            },
          },
        },
      });

    let referralCount = referral?.usages.length ?? 0;
    // "Friend must place her first store order": count only friends with a store sale.
    if (referral && settings.requireReferralFirstStoreOrder) {
      const ids = referral.usages.map((u) => u.referredUserId);
      const buyers = ids.length
        ? await db.order.groupBy({
            by: ["userId"],
            where: {
              userId: { in: ids },
              businessUnit: "store",
              OR: [{ confirmedAt: { not: null } }, { status: "delivered" }],
            },
          })
        : [];
      referralCount = buyers.length;
    }

    if (
      referral &&
      settings.requiredStoreReferralCount > 0 &&
      referralCount >=
        settings.requiredStoreReferralCount
    ) {
      conditionMet = true;
      source = "store_referral";
    }
  }

  if (!conditionMet) {
    return NextResponse.json(
      {
        error:
          "لم تستوفِ شروط الحملة بعد.",
      },
      {
        status: 400,
      },
    );
  }

  // An order that is not done yet: the gift waits for it (nothing given now).
  let deferUntilOrderDone = false;
  if (storeOrderId) {
    const o = await db.order.findUnique({ where: { id: storeOrderId }, select: { status: true, confirmedAt: true } });
    deferUntilOrderDone = storeGiftOrderOutcome(o, settings.requireCompletedStoreOrder) !== "pay";
  }

  const result =
    await grantStoreGiftClaimAtomic({
      deferUntilOrderDone,
      userId,
      storeOrderId,
      source,

      maxClaimsPerUser:
        settings.maxClaimsPerUser,

      rewardType:
        settings.rewardType as StoreGiftRewardType,

      rewardWalletAmount:
        settings.rewardWalletAmount,

      rewardPoints:
        settings.rewardPoints,

      discountAmount:
        settings.discountAmount,

      rewardProductId:
        settings.rewardProductId ?? null,
    });

  if (
    result.status === "duplicate"
  ) {
    return NextResponse.json(
      {
        error:
          "تم تطبيق الهدية على هذا الطلب مسبقاً.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    result.status ===
    "limit_reached"
  ) {
    return NextResponse.json(
      {
        error:
          "لقد استفدتِ من الهدية بالفعل.",
      },
      {
        status: 400,
      },
    );
  }

  return NextResponse.json({
    success: true,
    waitingForOrder: result.status === "pending",
    rewardType: result.rewardType,
    rewardValue: result.rewardValue,
  });
}
