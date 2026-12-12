import { db } from "@/lib/db";
import { canAccessAdminFeature, type AdminFeature } from "@/lib/admin-permissions";
import { sendOnePush } from "@/lib/push";

/**
 * Office alerts for the store cycle. Each alert names the permissions that should see it
 * (e.g. a shop rejecting goes to "store-ops" and "orders"), so every staff member only gets
 * what is his to handle. Open admin pages poll for them; phones/closed tabs get a web push.
 */

export type AlertKind =
  | "confirm_late"
  | "shop_rejected"
  | "shop_late"
  | "shop_missing"
  | "courier_problem"
  | "courier_stalled"
  | "courier_late"
  | "no_courier"
  | "goods_back"
  | "cancel_with_courier"
  | "refund_needed"
  | "return_requested"
  | "restaurant_delivered"
  | "restaurant_profile"
  | "restaurant_plan"
  | "return_picked"
  | "return_pickup_problem";

export type RaiseAlertInput = {
  kind: AlertKind;
  features: AdminFeature[];
  title: string;
  body?: string | null;
  orderId?: string | null;
  returnId?: string | null;
  severity?: "info" | "warn" | "urgent";
  /** Same key never alerts twice (e.g. one "stalled" alert per order). */
  dedupeKey?: string | null;
  /** Where the push opens; defaults to the store-ops tasks tab. */
  url?: string;
};

function parsePermissions(raw: string | null): string[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}

/** Staff members who hold at least one of the features. */
export async function staffWithFeatures(features: AdminFeature[]) {
  const users = await db.user.findMany({
    where: { isActive: true, role: { not: "supplier" }, OR: [{ role: { in: ["admin", "staff", "accountant"] } }, { adminAccess: true }] },
    select: { id: true, role: true, adminPermissions: true },
  });
  return users.filter((u: { id: string; role: string; adminPermissions: string | null }) =>
    features.some((f) => canAccessAdminFeature(u.role, parsePermissions(u.adminPermissions), f)),
  );
}

export function alertVisibleTo(alertFeatures: string, allowed: string[]) {
  return alertFeatures.split(",").some((f) => allowed.includes(f.trim()));
}

/** Creates the alert (once per dedupeKey) and pushes it to the right staff. Never throws. */
export async function raiseStaffAlert(input: RaiseAlertInput): Promise<string | null> {
  try {
    let id: string;
    try {
      const row = await db.staffAlert.create({
        data: {
          kind: input.kind,
          features: input.features.join(","),
          severity: input.severity ?? "warn",
          title: input.title.slice(0, 200),
          body: input.body?.slice(0, 2000) ?? null,
          orderId: input.orderId ?? null,
          returnId: input.returnId ?? null,
          dedupeKey: input.dedupeKey ?? null,
        },
        select: { id: true },
      });
      id = row.id;
    } catch (error) {
      if ((error as { code?: string })?.code === "P2002") return null; // already raised
      throw error;
    }
    void pushToStaff(input).catch(() => null);
    return id;
  } catch (error) {
    console.error("[STAFF_ALERT]", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

async function pushToStaff(input: RaiseAlertInput) {
  const staff = await staffWithFeatures(input.features);
  if (staff.length === 0) return;
  const subs = await db.pushSubscription.findMany({
    where: { userId: { in: staff.map((s: { id: string }) => s.id) } },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });
  await Promise.all(
    subs.map(async (sub: { id: string; endpoint: string; p256dh: string; auth: string }) => {
      const result = await sendOnePush(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        { title: input.title, body: input.body ?? "", url: input.url ?? "/admin?section=store-ops&tab=tasks" },
        { ttlSeconds: 6 * 3600, urgency: input.severity === "urgent" ? "high" : "normal" },
      );
      if (result.expired) await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => null);
    }),
  );
}

/** Closes open alerts of an order (or a return), e.g. once the shop accepted or the order is done. */
export async function resolveStaffAlerts(where: { orderId?: string; returnId?: string; kinds?: AlertKind[] }, userId: string | null = null) {
  if (!where.orderId && !where.returnId) return;
  await db.staffAlert
    .updateMany({
      where: {
        resolvedAt: null,
        ...(where.orderId ? { orderId: where.orderId } : {}),
        ...(where.returnId ? { returnId: where.returnId } : {}),
        ...(where.kinds ? { kind: { in: where.kinds } } : {}),
      },
      data: { resolvedAt: new Date(), resolvedById: userId },
    })
    .catch(() => null);
}

export function orderRef(orderId: string) {
  return `ORD-${orderId.slice(-8).toUpperCase()}`;
}
