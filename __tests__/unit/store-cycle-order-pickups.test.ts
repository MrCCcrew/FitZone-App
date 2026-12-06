import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
import { orderPickups } from "@/lib/store-cycle/courier-dispatch";

const shop = { name: "محل", phone: null, pickupAddress: "x", address: null, pickupLat: 1, pickupLng: 1 };

describe("orderPickups", () => {
  it("adds the gym when one line of a shop's product comes from the gym's own stock", () => {
    const stops = orderPickups({
      items: [{ id: "a", product: { supplierId: "s1" } }, { id: "b", product: { supplierId: "s1" } }],
      supplierFulfillments: [{ mode: "courier_pickup", supplierId: "s1", lines: [{ orderItemId: "a" }], supplier: shop }],
    });
    expect(stops.map((s) => s.name)).toEqual(["محل", "FIT ZONE (الجيم)"]);
  });
  it("only the shop when it sends every line", () => {
    const stops = orderPickups({
      items: [{ id: "a", product: { supplierId: "s1" } }],
      supplierFulfillments: [{ mode: "courier_pickup", supplierId: "s1", lines: [{ orderItemId: "a" }], supplier: shop }],
    });
    expect(stops.map((s) => s.name)).toEqual(["محل"]);
  });
  it("only the gym when the shop sends nothing (the gym covers it)", () => {
    const stops = orderPickups({ items: [{ id: "a", product: { supplierId: "s1" } }], supplierFulfillments: [] });
    expect(stops.map((s) => s.name)).toEqual(["FIT ZONE (الجيم)"]);
  });
});
