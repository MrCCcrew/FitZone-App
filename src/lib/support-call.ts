import { db } from "@/lib/db";
import { canAccessAdminFeature } from "@/lib/admin-permissions";
import { sendOnePush } from "@/lib/push";

/** How long a customer's "talk to staff" request keeps ringing before it counts as missed. */
export const SUPPORT_CALL_RING_MS = 3 * 60 * 1000;

/** Staff and admins who may answer live chat (same rule as the admin "chat" section). */
export async function listSupportResponders() {
  const users = await db.user.findMany({
    where: {
      isActive: true,
      OR: [{ role: { in: ["admin", "staff"] } }, { adminAccess: true }],
    },
    select: { id: true, role: true, adminPermissions: true },
  });
  return users.filter((user: { id: string; role: string; adminPermissions: string | null }) => {
    let permissions: string[] = [];
    try {
      const parsed = JSON.parse(user.adminPermissions || "[]");
      if (Array.isArray(parsed)) permissions = parsed.filter((p): p is string => typeof p === "string");
    } catch {
      permissions = [];
    }
    return canAccessAdminFeature(user.role, permissions, "chat");
  });
}

/**
 * Rings every responder's registered devices with a call-style push.
 * Open admin pages also ring by polling /api/chat/admin/incoming, so this is for closed tabs and phones.
 */
export async function ringSupportResponders(input: { sessionId: string; customerName?: string | null }) {
  const responders = await listSupportResponders();
  if (responders.length === 0) return { sent: 0 };

  const subs = await db.pushSubscription.findMany({
    where: { userId: { in: responders.map((r: { id: string }) => r.id) } },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });

  const who = input.customerName?.trim() || "عميلة";
  let sent = 0;
  await Promise.all(
    subs.map(async (sub: { id: string; endpoint: string; p256dh: string; auth: string }) => {
      const result = await sendOnePush(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        {
          title: "📞 مكالمة دعم من AI Coach",
          body: `${who} عايزة تكلم موظفة دلوقتي — اضغطي للرد`,
          url: `/admin?section=chat&session=${encodeURIComponent(input.sessionId)}`,
          kind: "support_call",
          sessionId: input.sessionId,
        },
        { ttlSeconds: Math.round(SUPPORT_CALL_RING_MS / 1000), urgency: "high" },
      );
      if (result.ok) sent += 1;
      if (result.expired) await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => null);
    }),
  );
  return { sent };
}
