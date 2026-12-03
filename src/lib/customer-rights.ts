import { db } from "@/lib/db";

/**
 * One place that answers "does this customer have a running right, and what is it?".
 * A customer can be subscribed through any of these sources, not only UserMembership:
 * - UserMembership (normal subscription, or a legacy redeemed Offer Box)
 * - FriendOfferEntitlement (friends / student-friends offer, each friend paid her share)
 * - OfferBoxPurchase + OfferBoxEntitlement (offer box, direct offer, package)
 * Read-only. Never changes any row.
 */

export type CustomerRightSource = "membership" | "friend_offer" | "offer_box";
export type CustomerRightState = "active" | "not_activated" | "pending";

export type CustomerRight = {
  id: string;
  source: CustomerRightSource;
  /** membership kind, or the offer-box commercialKind (offer_box | direct_offer | package | friend_offer) */
  kind: string;
  title: string;
  state: CustomerRightState;
  startDate: string | null;
  endDate: string | null;
};

const KIND_LABEL_AR: Record<string, string> = {
  membership: "اشتراك",
  friend_offer: "عرض الصحاب",
  offer_box: "بوكس العروض",
  direct_offer: "عرض",
  package: "باقة",
};

const KIND_LABEL_EN: Record<string, string> = {
  membership: "Membership",
  friend_offer: "Friends offer",
  offer_box: "Offer box",
  direct_offer: "Offer",
  package: "Package",
};

export function customerRightKindLabel(right: Pick<CustomerRight, "source" | "kind">, lang: "ar" | "en" = "ar") {
  const key = right.source === "membership" ? "membership" : right.source === "friend_offer" ? "friend_offer" : right.kind;
  return (lang === "en" ? KIND_LABEL_EN : KIND_LABEL_AR)[key] ?? (lang === "en" ? "Offer" : "عرض");
}

const PAID_PENDING_PURCHASE = ["paid_activation_pending", "paid_review"];

function snapshotTitle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const snap = JSON.parse(raw) as { offer?: { title?: unknown }; membershipTemplate?: { name?: unknown } };
    const title = typeof snap.offer?.title === "string" && snap.offer.title.trim() ? snap.offer.title : snap.membershipTemplate?.name;
    return typeof title === "string" && title.trim() ? title.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Running rights per user: active now, paid but not activated yet, or paid and waiting
 * for settlement / review. Expired and cancelled rights are not returned.
 */
export async function loadRunningRights(userIds: string[], now = new Date()): Promise<Map<string, CustomerRight[]>> {
  const result = new Map<string, CustomerRight[]>();
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (!ids.length) return result;
  const push = (userId: string, right: CustomerRight) => {
    const list = result.get(userId) ?? [];
    list.push(right);
    result.set(userId, list);
  };

  const [memberships, friendRights, purchases] = await Promise.all([
    db.userMembership.findMany({
      where: { userId: { in: ids }, status: "active", endDate: { gte: now } },
      select: {
        id: true,
        userId: true,
        offerTitle: true,
        startDate: true,
        endDate: true,
        membership: { select: { name: true, kind: true } },
      },
      orderBy: { endDate: "desc" },
    }),
    db.friendOfferEntitlement.findMany({
      where: {
        userId: { in: ids },
        OR: [{ status: "active", endDate: { gte: now } }, { status: "pending_settlement" }],
      },
      select: {
        id: true,
        userId: true,
        status: true,
        startDate: true,
        endDate: true,
        participant: { select: { group: { select: { config: { select: { offer: { select: { title: true } } } } } } } },
      },
      orderBy: { startDate: "desc" },
    }),
    db.offerBoxPurchase.findMany({
      where: {
        userId: { in: ids },
        OR: [
          { status: { in: ["available", "redeemed"] } },
          { status: { in: PAID_PENDING_PURCHASE } },
        ],
      },
      select: {
        id: true,
        userId: true,
        status: true,
        commercialKind: true,
        offerSnapshot: true,
        redeemedUserMembershipId: true,
        paidAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  for (const m of memberships) {
    push(m.userId, {
      id: m.id,
      source: "membership",
      kind: m.membership?.kind ?? "membership",
      title: m.offerTitle?.trim() || m.membership?.name || "اشتراك",
      state: "active",
      startDate: m.startDate.toISOString(),
      endDate: m.endDate.toISOString(),
    });
  }

  for (const f of friendRights) {
    push(f.userId, {
      id: `friend:${f.id}`,
      source: "friend_offer",
      kind: "friend_offer",
      title: f.participant?.group?.config?.offer?.title ?? "عرض الصحاب",
      state: f.status === "active" ? "active" : "pending",
      startDate: f.startDate.toISOString(),
      endDate: f.endDate.toISOString(),
    });
  }

  const entitlements = purchases.length
    ? await db.offerBoxEntitlement.findMany({
        where: { purchaseId: { in: purchases.map((p) => p.id) } },
        select: { purchaseId: true, status: true, startDate: true, endDate: true },
      })
    : [];
  const entByPurchase = new Map(entitlements.map((e) => [e.purchaseId, e]));

  for (const p of purchases) {
    // A legacy redemption already created a UserMembership, counted above.
    if (p.status === "redeemed" && p.redeemedUserMembershipId) continue;
    const ent = entByPurchase.get(p.id);
    const title = snapshotTitle(p.offerSnapshot) ?? customerRightKindLabel({ source: "offer_box", kind: p.commercialKind });
    if (p.status === "redeemed") {
      if (!ent || ent.status !== "active" || ent.endDate < now) continue;
      push(p.userId, {
        id: `box:${p.id}`,
        source: "offer_box",
        kind: p.commercialKind,
        title,
        state: "active",
        startDate: ent.startDate.toISOString(),
        endDate: ent.endDate.toISOString(),
      });
    } else {
      push(p.userId, {
        id: `box:${p.id}`,
        source: "offer_box",
        kind: p.commercialKind,
        title,
        state: p.status === "available" ? "not_activated" : "pending",
        startDate: null,
        endDate: null,
      });
    }
  }

  return result;
}

/** Ever had a real (paid / approved) right — used for "did she subscribe?" on new signups. */
export async function loadEverSubscribed(userIds: string[]): Promise<Set<string>> {
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  const out = new Set<string>();
  if (!ids.length) return out;
  const [m, f, p] = await Promise.all([
    db.userMembership.findMany({
      where: { userId: { in: ids }, OR: [{ activatedAt: { not: null } }, { status: { in: ["active", "expired"] } }] },
      select: { userId: true },
    }),
    db.friendOfferEntitlement.findMany({
      where: { userId: { in: ids }, status: { in: ["active", "pending_settlement", "expired"] } },
      select: { userId: true },
    }),
    db.offerBoxPurchase.findMany({
      where: { userId: { in: ids }, status: { in: ["available", "redeemed", ...PAID_PENDING_PURCHASE] } },
      select: { userId: true },
    }),
  ]);
  for (const row of [...m, ...f, ...p]) out.add(row.userId);
  return out;
}
