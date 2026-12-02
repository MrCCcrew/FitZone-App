import { db } from "@/lib/db";
import { getRewardSettings } from "@/lib/reward-settings";
import {
  postPromotionalPointsGrantJournal,
  postPromotionalWalletCreditJournal,
} from "@/lib/accounting-service";

type TransactionClient =
  Parameters<Parameters<typeof db.$transaction>[0]>[0];

export type StoreGiftRewardType =
  | "wallet"
  | "points"
  | "discount"
  | "free_product"
  | "free_shipping";

export type GrantStoreGiftInput = {
  userId: string;
  storeOrderId?: string | null;
  source: string;

  maxClaimsPerUser: number;

  rewardType: StoreGiftRewardType;
  rewardWalletAmount?: number;
  rewardPoints?: number;
  discountAmount?: number;
  rewardProductId?: string | null;

  /**
   * Order-based claims wait for the order. The claim is saved as "pending"
   * and paid by settleStoreGiftClaimAtomic once the order is done
   * (or cancelled if the order is cancelled). Nothing is given before that.
   */
  deferUntilOrderDone?: boolean;
};

export type GrantStoreGiftResult =
  | {
      status: "claimed";
      claimId: string;
      rewardType: StoreGiftRewardType;
      rewardValue: number | null;
    }
  | {
      status: "earned";
      claimId: string;
      rewardType: StoreGiftRewardType;
      rewardValue: number | null;
    }
  | {
      status: "pending";
      claimId: string;
      rewardType: StoreGiftRewardType;
      rewardValue: number | null;
    }
  | {
      status: "duplicate";
    }
  | {
      status: "limit_reached";
    };

let storeGiftRewardTestFailpoint:
  | "after_claim"
  | "after_wallet_balance"
  | "after_points_balance"
  | "after_gl"
  | null = null;

export function setStoreGiftRewardTestFailpoint(
  value: typeof storeGiftRewardTestFailpoint,
) {
  storeGiftRewardTestFailpoint = value;
}

function triggerStoreGiftRewardTestFailpoint(
  point: Exclude<typeof storeGiftRewardTestFailpoint, null>,
) {
  if (
    process.env.NODE_ENV === "test" &&
    storeGiftRewardTestFailpoint === point
  ) {
    throw new Error(
      `STORE_GIFT_REWARD_TEST_FAILPOINT:${point}`,
    );
  }
}

function normalizedRewardValue(
  input: GrantStoreGiftInput,
): number | null {
  if (input.rewardType === "wallet") {
    return Math.max(
      0,
      Number(input.rewardWalletAmount ?? 0),
    );
  }

  if (input.rewardType === "points") {
    return Math.max(
      0,
      Math.floor(
        Number(input.rewardPoints ?? 0),
      ),
    );
  }

  if (input.rewardType === "discount") {
    return Math.max(
      0,
      Number(input.discountAmount ?? 0),
    );
  }

  return null;
}

async function lockGiftUser(
  tx: TransactionClient,
  userId: string,
) {
  await tx.$queryRaw`
    SELECT id
    FROM User
    WHERE id = ${userId}
    FOR UPDATE
  `;
}

/**
 * Atomic Store Gift claim.
 *
 * claim
 * + wallet / points balance
 * + WalletTransaction / RewardHistory
 * + accounting journal
 * + claimed state
 *
 * are committed or rolled back together.
 */
export async function grantStoreGiftClaimAtomic(
  input: GrantStoreGiftInput,
): Promise<GrantStoreGiftResult> {
  const rewardValue =
    normalizedRewardValue(input);

  /*
   * Capture the current configured point value before
   * entering the DB transaction.
   *
   * The journal records the EGP liability value at
   * the moment the points are granted.
   */
  const rewardSettings =
    input.rewardType === "points"
      ? await getRewardSettings()
      : null;

  return db.$transaction(async (tx) => {
    await lockGiftUser(
      tx,
      input.userId,
    );

    if (input.storeOrderId) {
      const duplicate =
        await tx.storeGiftCampaignClaim.findFirst({
          where: {
            storeOrderId:
              input.storeOrderId,
          },
          select: {
            id: true,
          },
        });

      if (duplicate) {
        return {
          status: "duplicate",
        };
      }
    }

    const existingClaims =
      await tx.storeGiftCampaignClaim.count({
        where: {
          userId:
            input.userId,
          status: {
            in: [
              "pending",
              "earned",
              "claimed",
            ],
          },
        },
      });

    if (
      existingClaims >=
      Math.max(
        0,
        input.maxClaimsPerUser,
      )
    ) {
      return {
        status:
          "limit_reached",
      };
    }

    const claim =
      await tx.storeGiftCampaignClaim.create({
        data: {
          userId:
            input.userId,

          storeOrderId:
            input.storeOrderId ??
            null,

          rewardType:
            input.rewardType,

          rewardValue,

          rewardProductId:
            input.rewardProductId ??
            null,

          status: "earned",

          source:
            input.source,
        },
      });

    triggerStoreGiftRewardTestFailpoint(
      "after_claim",
    );

    if (input.deferUntilOrderDone && input.storeOrderId) {
      await tx.storeGiftCampaignClaim.update({
        where: { id: claim.id },
        data: { status: "pending" },
      });
      return {
        status: "pending",
        claimId: claim.id,
        rewardType: input.rewardType,
        rewardValue,
      };
    }

    return payStoreGiftClaimInTx(tx, {
      claimId: claim.id,
      userId: input.userId,
      rewardType: input.rewardType,
      rewardValue,
      rewardSettings,
    });
  });
}

async function payStoreGiftClaimInTx(
  tx: TransactionClient,
  input: {
    claimId: string;
    userId: string;
    rewardType: StoreGiftRewardType;
    rewardValue: number | null;
    rewardSettings: Awaited<ReturnType<typeof getRewardSettings>> | null;
  },
): Promise<GrantStoreGiftResult> {
    const { rewardValue, rewardSettings } = input;
    const claim = { id: input.claimId };

    // ─────────────────────────────────────────
    // WALLET REWARD
    // ─────────────────────────────────────────
    if (
      input.rewardType ===
        "wallet" &&
      rewardValue != null &&
      rewardValue > 0
    ) {
      const wallet =
        await tx.wallet.upsert({
          where: {
            userId:
              input.userId,
          },

          create: {
            userId:
              input.userId,

            balance:
              rewardValue,
          },

          update: {
            balance: {
              increment:
                rewardValue,
            },
          },
        });

      triggerStoreGiftRewardTestFailpoint(
        "after_wallet_balance",
      );

      const walletTransaction =
        await tx.walletTransaction.create({
          data: {
            walletId:
              wallet.id,

            amount:
              rewardValue,

            type:
              "credit",
            source: "store_gift",

            description:
              "مكافأة من حملة هدايا المتجر",
          },
        });

      await postPromotionalWalletCreditJournal(
        tx,
        walletTransaction.id,
        rewardValue,
      );

      triggerStoreGiftRewardTestFailpoint(
        "after_gl",
      );

      await tx.storeGiftCampaignClaim.update({
        where: {
          id: claim.id,
        },

        data: {
          status:
            "claimed",

          claimedAt:
            new Date(),
        },
      });

      return {
        status:
          "claimed",

        claimId:
          claim.id,

        rewardType:
          input.rewardType,

        rewardValue,
      };
    }

    // ─────────────────────────────────────────
    // POINTS REWARD
    // ─────────────────────────────────────────
    if (
      input.rewardType ===
        "points" &&
      rewardValue != null &&
      rewardValue > 0
    ) {
      const points =
        Math.floor(
          rewardValue,
        );

      const rp =
        await tx.rewardPoints.upsert({
          where: {
            userId:
              input.userId,
          },

          create: {
            userId:
              input.userId,

            points,

            tier:
              "bronze",
          },

          update: {
            points: {
              increment:
                points,
            },
          },
        });

      triggerStoreGiftRewardTestFailpoint(
        "after_points_balance",
      );

      const rewardHistory =
        await tx.rewardHistory.create({
          data: {
            rewardId:
              rp.id,

            points,

            reason:
              "store_gift_campaign",
          },
        });

      const pointValueEGP =
        Number(
          rewardSettings?.pointValueEGP ??
            0,
        );

      const pointsLiabilityAmount =
        Math.round(
          points *
            pointValueEGP *
            100,
        ) / 100;

      await postPromotionalPointsGrantJournal(
        tx,
        rewardHistory.id,
        pointsLiabilityAmount,
      );

      triggerStoreGiftRewardTestFailpoint(
        "after_gl",
      );

      await tx.storeGiftCampaignClaim.update({
        where: {
          id: claim.id,
        },

        data: {
          status:
            "claimed",

          claimedAt:
            new Date(),
        },
      });

      return {
        status:
          "claimed",

        claimId:
          claim.id,

        rewardType:
          input.rewardType,

        rewardValue:
          points,
      };
    }

    /*
     * Discount / free product / free shipping:
     * not an immediate monetary liability here.
     *
     * Keep the claim "earned" for its existing
     * fulfillment flow.
     */
    return {
      status:
        "earned",

      claimId:
        claim.id,

      rewardType:
        input.rewardType,

      rewardValue,
    };
}

/**
 * Pays (or cancels) a claim that waited for its order. Safe to call many times:
 * only a claim that is still "pending" is touched.
 */
export async function settleStoreGiftClaimAtomic(
  claimId: string,
  outcome: "pay" | "cancel",
): Promise<"paid" | "earned" | "cancelled" | "skipped"> {
  const first = await db.storeGiftCampaignClaim.findUnique({
    where: { id: claimId },
    select: { userId: true, rewardType: true, status: true },
  });
  if (!first || first.status !== "pending") return "skipped";

  const rewardSettings =
    outcome === "pay" && first.rewardType === "points"
      ? await getRewardSettings()
      : null;

  return db.$transaction(async (tx) => {
    await lockGiftUser(tx, first.userId);
    const claim = await tx.storeGiftCampaignClaim.findUnique({
      where: { id: claimId },
      select: { id: true, userId: true, status: true, rewardType: true, rewardValue: true },
    });
    if (!claim || claim.status !== "pending") return "skipped" as const;

    if (outcome === "cancel") {
      await tx.storeGiftCampaignClaim.update({
        where: { id: claim.id },
        data: { status: "cancelled" },
      });
      return "cancelled" as const;
    }

    // Leave "pending" first so the wallet / points step below sees a normal claim.
    await tx.storeGiftCampaignClaim.update({
      where: { id: claim.id },
      data: { status: "earned" },
    });
    const result = await payStoreGiftClaimInTx(tx, {
      claimId: claim.id,
      userId: claim.userId,
      rewardType: claim.rewardType as StoreGiftRewardType,
      rewardValue: claim.rewardValue,
      rewardSettings,
    });
    return result.status === "claimed" ? ("paid" as const) : ("earned" as const);
  });
}

