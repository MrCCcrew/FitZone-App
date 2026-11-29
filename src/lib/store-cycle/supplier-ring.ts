import { db } from "@/lib/db";
import { sendOnePush } from "@/lib/push";

/** How long a new shop order keeps ringing in the portal before it counts as missed. */
export const SUPPLIER_ORDER_RING_MS = 10 * 60 * 1000;

/**
 * Rings the shop's registered devices with a call-style push for each new fulfilment.
 * Open portal pages also ring by polling /api/supplier/incoming; this reaches closed tabs and phones.
 */
export async function ringSuppliersForFulfillments(fulfillmentIds: string[]): Promise<{ sent: number }> {
  if (fulfillmentIds.length === 0) return { sent: 0 };
  const rows = await db.supplierFulfillment.findMany({
    where: { id: { in: fulfillmentIds } },
    select: {
      id: true,
      supplierId: true,
      order: { select: { id: true } },
      lines: { select: { quantity: true } },
    },
  });
  let sent = 0;
  for (const row of rows) {
    const users = await db.user.findMany({
      where: { supplierId: row.supplierId, role: "supplier", isActive: true },
      select: { id: true },
    });
    if (users.length === 0) continue;
    const subs = await db.pushSubscription.findMany({
      where: { userId: { in: users.map((u: { id: string }) => u.id) } },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    const pieces = row.lines.reduce((sum: number, line: { quantity: number }) => sum + line.quantity, 0);
    const number = `ORD-${row.order.id.slice(-8).toUpperCase()}`;
    await Promise.all(
      subs.map(async (sub: { id: string; endpoint: string; p256dh: string; auth: string }) => {
        const result = await sendOnePush(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          {
            title: "🛍️ أوردر جديد من FitZone",
            body: `طلب ${number} — ${pieces} قطعة. افتح البوابة وأكّد التوفر.`,
            url: "/admin?section=supplier-portal",
            kind: "supplier_order",
            sessionId: row.id,
          },
          { ttlSeconds: Math.round(SUPPLIER_ORDER_RING_MS / 1000), urgency: "high" },
        );
        if (result.ok) sent += 1;
        if (result.expired) await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => null);
      }),
    );
  }
  return { sent };
}
