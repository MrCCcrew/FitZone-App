import { db } from "@/lib/db";

type Client = { userMembership: Pick<typeof db.userMembership, "findFirst"> };

/**
 * Referral credit is for renewals only: true when she already had a real (paid) membership —
 * any running or finished one that isn't a free trial.
 */
export async function hasPaidMembershipBefore(userId: string, client: Client = db): Promise<boolean> {
  const row = await client.userMembership.findFirst({
    where: {
      userId,
      membership: { kind: { not: "trial" } },
      OR: [{ status: { in: ["active", "expired"] } }, { activatedAt: { not: null } }],
    },
    select: { id: true },
  });
  return Boolean(row);
}
