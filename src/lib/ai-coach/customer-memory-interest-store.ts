import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentAppUser } from "@/lib/app-session";
import { activePublicOfferWhere } from "@/lib/offers";
import {
  makeCoachMemoryInterest,
  rememberCoachCatalogInterest,
  type CoachCustomerMemoryRecord,
  type CoachMemoryInterest,
} from "@/lib/ai-coach/customer-memory";

type MemoryTransaction = {
  offerIsActive: (offerId: string) => Promise<boolean>;
  findMemory: (userId: string) => Promise<CoachCustomerMemoryRecord | null>;
  updateIfConsented: (
    userId: string,
    interests: CoachMemoryInterest[],
  ) => Promise<number>;
};

type MemoryWriterPort = {
  getAuthenticatedUserId: () => Promise<string | null>;
  withTransaction: (
    work: (tx: MemoryTransaction) => Promise<boolean>,
  ) => Promise<boolean>;
};

/**
 * R19 D134 atomic offer memory.
 *
 * The catalog ID must be valid and customer-visible.
 * Never save raw customer messages or infer offer eligibility.
 * Failure to save memory must not prevent a normal coach reply.
 */
export function createCoachOfferMemoryWriter(port: MemoryWriterPort) {
  return async function rememberOffer(
    offerId: string,
    observedAt: Date = new Date(),
  ): Promise<boolean> {
    const userId = await port.getAuthenticatedUserId();

    if (!userId) return false;

    const interest = makeCoachMemoryInterest(
      "offers",
      offerId,
      observedAt,
    );

    if (!interest) return false;

    return port.withTransaction(async (tx) => {
      const active = await tx.offerIsActive(offerId);
      if (!active) return false;

      const record = await tx.findMemory(userId);

      if (
        !record ||
        record.userId !== userId ||
        !record.consentEnabled
      ) {
        return false;
      }

      const next = rememberCoachCatalogInterest(
        record,
        userId,
        interest,
      );

      if (!next) return false;

      // The update must only affect an existing consented row.
      // No upsert: a concurrent revocation must never recreate memory.
      const updated = await tx.updateIfConsented(
        userId,
        next.interests,
      );

      return updated === 1;
    });
  };
}

function decodeInterests(raw: string): CoachMemoryInterest[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed as CoachMemoryInterest[]
      : [];
  } catch {
    return [];
  }
}

export const rememberMyVerifiedOfferInterest =
  createCoachOfferMemoryWriter({
    async getAuthenticatedUserId() {
      const user = await getCurrentAppUser();
      return user?.id ?? null;
    },

    async withTransaction(work) {
      // Serializable transactions serialize competing interest updates
      // and consent revocation. Conflicts fail closed.
      return db.$transaction(
        async (prismaTx) => {
          const adapter: MemoryTransaction = {
            async offerIsActive(offerId) {
              const offer = await prismaTx.offer.findFirst({
                where: {
                  ...activePublicOfferWhere(),
                  id: offerId,
                },
                select: { id: true },
              });
              return Boolean(offer);
            },

            async findMemory(userId) {
              const row = await prismaTx.coachCustomerMemory.findUnique({
                where: { userId },
              });

              if (!row) return null;

              return {
                userId: row.userId,
                consentEnabled: row.consentEnabled,
                interests: decodeInterests(row.interestsJson),
              };
            },

            async updateIfConsented(userId, interests) {
              const updated =
                await prismaTx.coachCustomerMemory.updateMany({
                  where: {
                    userId,
                    consentEnabled: true,
                  },
                  data: {
                    interestsJson: JSON.stringify(interests),
                  },
                });

              return updated.count;
            },
          };

          return work(adapter);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 3000,
          timeout: 6000,
        },
      );
    },
  });