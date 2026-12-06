/**
 * When our courier may be sent for an order, and when he may take it from the shop.
 * Pure functions so the rules are tested on their own.
 */

export type RuleFulfillment = { status: string; mode: string; supplierId?: string | null; lines?: Array<{ orderItemId: string }> };
export type RuleItem = { id?: string; product: { supplierId: string | null } };

/**
 * Why the order can't go to a courier yet, or null when it can.
 *  - a shop refused its part → the office decides first (re-open, another shop, or cancel)
 *  - a shop our courier collects from hasn't confirmed it has the goods yet
 *  - a shop that sends its part to the gym hasn't handed it over yet
 *  - every product is shipped by the shop itself → no courier from us at all
 */
export function dispatchBlocker(order: { items?: RuleItem[]; supplierFulfillments: RuleFulfillment[] }): string | null {
  // A shop part cancelled while the order is still on: the bill still has its price (older data / outside
  // tools). Nothing goes out until the office fixes it, so no one collects or pays the old total.
  if (order.supplierFulfillments.some((f) => f.status === "cancelled")) return "جزء من الطلب اتلغى والحساب لسه على الإجمالي القديم — الإدارة لازم تلغي الطلب كله";
  const live = order.supplierFulfillments;
  if (live.some((f) => f.status === "rejected")) return "المحل رفض جزء من الطلب — مستني قرار الإدارة";
  if (live.some((f) => f.mode === "courier_pickup" && f.status === "new")) return "مستني المحل يأكد إن المنتج موجود";
  if (live.some((f) => f.mode === "via_club" && ["new", "accepted", "ready"].includes(f.status))) return "مستني المحل يوصّل البضاعة للجيم";
  if (order.items && order.items.length > 0 && live.length > 0) {
    const directShops = live.filter((f) => f.mode === "ship_direct");
    if (directShops.length > 0) {
      const byLines = order.items.every((i) => i.id) && directShops.every((f) => Array.isArray(f.lines));
      const directLines = new Set(directShops.flatMap((f) => f.lines?.map((l) => l.orderItemId) ?? []));
      const direct = new Set(directShops.map((f) => f.supplierId).filter(Boolean));
      const allDirect = byLines
        ? order.items.every((i) => directLines.has(i.id!))
        : order.items.every((i) => i.product.supplierId && direct.has(i.product.supplierId));
      if (allDirect) return "المحل بيشحن الطلب بنفسه";
    }
  }
  return null;
}

/** Why the courier can't mark the order as collected, or null. */
export function pickupBlocker(fulfillments: RuleFulfillment[]): string | null {
  if (fulfillments.some((f) => f.status === "cancelled")) return "جزء من الطلب اتلغى. ماتستلمش حاجة وكلّم الإدارة.";
  if (fulfillments.some((f) => f.status === "rejected")) return "المحل رفض الطلب. ماتستلمش حاجة وكلّم الإدارة.";
  if (fulfillments.some((f) => f.mode === "courier_pickup" && f.status === "new")) return "المحل لسه ماأكدش الطلب. كلّم الإدارة.";
  return null;
}

/** Order status changes the office may make by hand. Anything else must go through its own screen. */
export const ORDER_TRANSITIONS: Record<string, string[]> = {
  pending: ["confirmed", "preparing", "cancelled"],
  confirmed: ["preparing", "ready_to_ship", "shipped_to_courier", "in_transit", "delivered", "cancelled"],
  preparing: ["confirmed", "ready_to_ship", "shipped_to_courier", "in_transit", "delivered", "cancelled"],
  ready_to_ship: ["preparing", "shipped_to_courier", "in_transit", "delivered", "cancelled"],
  shipped_to_courier: ["in_transit", "delivered", "cancelled", "returned"],
  in_transit: ["delivered", "cancelled", "returned"],
  delivered: ["returned"],
  cancelled: [],
  returned: [],
};

export function canChangeOrderStatus(from: string, to: string) {
  if (from === to) return true;
  return (ORDER_TRANSITIONS[from] ?? []).includes(to);
}
