import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import { db } from "@/lib/db";
import { isClassAllowedByEligibilitySnapshot, parseEligibilityPolicySnapshot } from "@/lib/get-eligible-classes";

export const dynamic = "force-dynamic";

/**
 * The customer's own friend-offer rights (independent "each friend pays her share" groups).
 * These are not UserMemberships, so the account page needs them separately to show the plan
 * and let her book with it (POST /api/bookings with friendOfferEntitlementId does the real checks).
 */
export async function GET() {
  const user = await getCurrentAppUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const rights = await db.friendOfferEntitlement.findMany({
    where: { userId: user.id, status: { in: ["active", "pending_settlement"] } },
    orderBy: { startDate: "desc" },
    select: {
      id: true,
      status: true,
      startDate: true,
      endDate: true,
      totalSessions: true,
      eligibilitySnapshot: true,
      participant: {
        select: {
          group: { select: { config: { select: { offer: { select: { title: true, titleEn: true } } } } } },
        },
      },
      bookings: {
        where: { status: { in: ["confirmed", "attended", "noshow"] } },
        select: {
          id: true,
          status: true,
          entitlementUnits: true,
          schedule: { select: { date: true, time: true, class: { select: { name: true } } } },
        },
      },
    },
  });

  const classes = await db.class.findMany({ where: { isActive: true }, select: { id: true } });

  const items = [];
  for (const right of rights) {
    const eligibility = parseEligibilityPolicySnapshot(right.eligibilitySnapshot);
    const allowedClassIds: string[] = [];
    if (eligibility) {
      for (const c of classes) {
        if (await isClassAllowedByEligibilitySnapshot(eligibility, c.id)) allowedClassIds.push(c.id);
      }
    }
    const used = right.bookings.reduce((sum, b) => sum + (b.entitlementUnits ?? 1), 0);
    items.push({
      id: right.id,
      status: right.status,
      title: right.participant.group.config.offer.title,
      titleEn: right.participant.group.config.offer.titleEn ?? null,
      startDate: right.startDate.toISOString(),
      endDate: right.endDate.toISOString(),
      totalSessions: right.totalSessions,
      usedSessions: used,
      remainingSessions: right.totalSessions === null ? null : Math.max(0, right.totalSessions - used),
      allowedClassIds,
      bookings: right.bookings
        .map((b) => ({ id: b.id, status: b.status, date: b.schedule.date.toISOString(), time: b.schedule.time, className: b.schedule.class.name }))
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
    });
  }

  return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
}
