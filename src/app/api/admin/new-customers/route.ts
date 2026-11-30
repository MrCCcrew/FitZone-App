import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";

export const dynamic = "force-dynamic";

/**
 * New customers for the front desk:
 * - signups: member accounts created in the window
 * - subscriptions: memberships that were really activated (paid / approved) in the window,
 *   marked first-time or renewal.
 * `?since=<iso>` returns only what arrived after that moment (the admin alert polls this).
 */
const MAX_DAYS = 90;

export async function GET(req: Request) {
  const guard = await requireAdminFeature("new-customers");
  if ("error" in guard) return guard.error;

  const params = new URL(req.url).searchParams;
  const sinceParam = params.get("since");
  const days = Math.min(MAX_DAYS, Math.max(1, Number(params.get("days") ?? 7) || 7));
  const now = new Date();
  let from: Date;
  if (sinceParam) {
    const since = new Date(sinceParam);
    // Never look further back than a day for the live alert.
    from = Number.isNaN(since.getTime()) ? now : new Date(Math.max(since.getTime(), now.getTime() - 86_400_000));
  } else if (params.get("range") === "today") {
    const cairo = new Date(now.toLocaleString("en-US", { timeZone: "Africa/Cairo" }));
    const offset = now.getTime() - cairo.getTime();
    cairo.setHours(0, 0, 0, 0);
    from = new Date(cairo.getTime() + offset);
  } else {
    from = new Date(now.getTime() - days * 86_400_000);
  }
  const take = sinceParam ? 20 : 300;

  const [signups, activations] = await Promise.all([
    db.user.findMany({
      where: { role: "member", adminAccess: false, createdAt: { gt: from } },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        createdAt: true,
        memberships: {
          where: { activatedAt: { not: null } },
          select: { id: true },
          take: 1,
        },
      },
    }),
    db.userMembership.findMany({
      where: { activatedAt: { gt: from } },
      orderBy: { activatedAt: "desc" },
      take,
      select: {
        id: true,
        userId: true,
        activatedAt: true,
        status: true,
        paymentAmount: true,
        paymentMethod: true,
        offerTitle: true,
        endDate: true,
        totalSessions: true,
        membership: { select: { name: true } },
        user: { select: { name: true, phone: true, email: true } },
      },
    }),
  ]);

  // First-time vs renewal: did this customer have an activated membership before this one?
  const userIds = Array.from(new Set(activations.map((a) => a.userId)));
  const earlier = userIds.length
    ? await db.userMembership.findMany({
        where: { userId: { in: userIds }, activatedAt: { not: null } },
        select: { id: true, userId: true, activatedAt: true },
      })
    : [];
  const isRenewal = (a: (typeof activations)[number]) =>
    earlier.some((e) => e.userId === a.userId && e.id !== a.id && e.activatedAt && a.activatedAt && e.activatedAt < a.activatedAt);

  return NextResponse.json({
    serverTime: now.toISOString(),
    from: from.toISOString(),
    signups: signups.map((u) => ({
      id: u.id,
      name: u.name,
      phone: u.phone,
      email: u.email,
      at: u.createdAt.toISOString(),
      subscribed: u.memberships.length > 0,
    })),
    subscriptions: activations.map((a) => ({
      id: a.id,
      userId: a.userId,
      name: a.user?.name ?? null,
      phone: a.user?.phone ?? null,
      email: a.user?.email ?? null,
      plan: a.membership?.name ?? null,
      offerTitle: a.offerTitle,
      amount: a.paymentAmount,
      method: a.paymentMethod,
      status: a.status,
      sessions: a.totalSessions,
      endDate: a.endDate.toISOString(),
      at: (a.activatedAt ?? now).toISOString(),
      renewal: isRenewal(a),
    })),
  });
}
