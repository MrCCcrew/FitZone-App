import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { parseDateEnd, parseDateStart } from "@/lib/accounting-report-service";
import { customerRightKindLabel, loadEverSubscribed, loadRunningRights } from "@/lib/customer-rights";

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
  let toEnd: Date | null = null;
  const fromYmd = params.get("from");
  const toYmd = params.get("to");
  const ymdOk = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!sinceParam && ymdOk(fromYmd)) {
    // Custom period picked in the admin: whole Cairo days, "to" day included.
    from = parseDateStart(fromYmd) ?? now;
    toEnd = ymdOk(toYmd) ? parseDateEnd(toYmd) : null;
    if (toEnd && toEnd <= from) {
      return NextResponse.json({ error: "تاريخ «إلى» لازم يكون بعد «من»" }, { status: 400 });
    }
    if ((toEnd ?? now).getTime() - from.getTime() > 400 * 86_400_000) {
      return NextResponse.json({ error: "الفترة طويلة قوي — اختار سنة أو أقل" }, { status: 400 });
    }
  } else if (sinceParam) {
    const since = new Date(sinceParam);
    // Never look further back than a day for the live alert.
    from = Number.isNaN(since.getTime()) ? now : new Date(Math.max(since.getTime(), now.getTime() - 86_400_000));
  } else {
    // Calendar days in Cairo: "today" starts at Cairo midnight, "last 7 days" = today and
    // the 6 days before it (not a rolling 168 hours that cuts a day in half).
    const back = params.get("range") === "today" ? 0 : days - 1;
    const todayYmd = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    const [y, m, d] = todayYmd.split("-").map(Number);
    const startYmd = new Date(Date.UTC(y, m - 1, d - back)).toISOString().slice(0, 10);
    from = parseDateStart(startYmd) ?? new Date(now.getTime() - days * 86_400_000);
  }
  const take = sinceParam ? 20 : toEnd || fromYmd ? 1000 : 300;
  // Live alert: strictly after the last check. Reports: from the first moment of the day.
  const after = sinceParam ? { gt: from } : { gte: from, ...(toEnd ? { lt: toEnd } : {}) };

  const [signups, activations] = await Promise.all([
    db.user.findMany({
      where: { role: "member", adminAccess: false, createdAt: after },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        createdAt: true,
      },
    }),
    db.userMembership.findMany({
      where: { activatedAt: after },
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

  // Friend-offer and Offer Box / package / direct-offer rights paid in the window.
  // They are not UserMemberships, so without this they never showed as subscriptions.
  const [friendNew, boxNew] = await Promise.all([
    db.friendOfferEntitlement.findMany({
      where: { createdAt: after, status: { in: ["active", "pending_settlement", "expired"] } },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        userId: true,
        status: true,
        createdAt: true,
        endDate: true,
        totalSessions: true,
        paymentTransaction: { select: { amount: true, paymentMethod: true } },
        participant: { select: { group: { select: { config: { select: { offer: { select: { title: true } } } } } } } },
        user: { select: { name: true, phone: true, email: true } },
      },
    }),
    db.offerBoxPurchase.findMany({
      where: {
        paidAt: after,
        status: { in: ["available", "redeemed", "paid_activation_pending", "paid_review"] },
        redeemedUserMembershipId: null,
      },
      orderBy: { paidAt: "desc" },
      take,
      select: {
        id: true,
        userId: true,
        status: true,
        commercialKind: true,
        offerSnapshot: true,
        priceSnapshot: true,
        paymentMethod: true,
        paidAt: true,
        paymentTransaction: { select: { amount: true, status: true } },
        user: { select: { name: true, phone: true, email: true } },
      },
    }),
  ]);
  const boxEnt = boxNew.length
    ? await db.offerBoxEntitlement.findMany({
        where: { purchaseId: { in: boxNew.map((b) => b.id) } },
        select: { purchaseId: true, endDate: true, totalSessions: true },
      })
    : [];
  const boxEntMap = new Map(boxEnt.map((e) => [e.purchaseId, e]));
  const boxTitle = (raw: string) => {
    try {
      const snap = JSON.parse(raw) as { offer?: { title?: unknown }; membershipTemplate?: { name?: unknown } };
      const t = typeof snap.offer?.title === "string" && snap.offer.title.trim() ? snap.offer.title : snap.membershipTemplate?.name;
      return typeof t === "string" && t.trim() ? t.trim() : null;
    } catch {
      return null;
    }
  };

  const everSubscribed = await loadEverSubscribed(signups.map((u) => u.id));
  const runningRights = await loadRunningRights(signups.map((u) => u.id), now);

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
    to: toEnd ? toEnd.toISOString() : null,
    signups: signups.map((u) => ({
      id: u.id,
      name: u.name,
      phone: u.phone,
      email: u.email,
      at: u.createdAt.toISOString(),
      subscribed: everSubscribed.has(u.id),
      rights: (runningRights.get(u.id) ?? []).map((r) => ({
        title: r.title,
        kind: customerRightKindLabel(r),
        state: r.state,
        endDate: r.endDate,
      })),
    })),
    subscriptions: [
      ...activations.map((a) => ({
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
      kind: "اشتراك",
    })),
      ...friendNew.map((f) => ({
        id: `friend:${f.id}`,
        userId: f.userId,
        name: f.user?.name ?? null,
        phone: f.user?.phone ?? null,
        email: f.user?.email ?? null,
        plan: f.participant?.group?.config?.offer?.title ?? "عرض الصحاب",
        offerTitle: null,
        amount: f.paymentTransaction?.amount ?? 0,
        method: f.paymentTransaction?.paymentMethod ?? null,
        status: f.status === "pending_settlement" ? "pending" : f.status,
        sessions: f.totalSessions,
        endDate: f.endDate.toISOString(),
        at: f.createdAt.toISOString(),
        renewal: false,
        kind: "عرض الصحاب",
      })),
      ...boxNew.map((b) => {
        const ent = boxEntMap.get(b.id);
        return {
          id: `box:${b.id}`,
          userId: b.userId,
          name: b.user?.name ?? null,
          phone: b.user?.phone ?? null,
          email: b.user?.email ?? null,
          plan: boxTitle(b.offerSnapshot) ?? customerRightKindLabel({ source: "offer_box", kind: b.commercialKind }),
          offerTitle: null,
          amount: b.paymentTransaction?.status === "paid" ? b.paymentTransaction.amount : b.priceSnapshot,
          method: b.paymentMethod,
          status: b.status === "available" ? "not_activated" : b.status === "redeemed" ? "active" : "pending",
          sessions: ent?.totalSessions ?? null,
          endDate: ent ? ent.endDate.toISOString() : null,
          at: (b.paidAt ?? now).toISOString(),
          renewal: false,
          kind: customerRightKindLabel({ source: "offer_box", kind: b.commercialKind }),
        };
      }),
    ].sort((x, y) => (x.at < y.at ? 1 : -1)),
  });
}
