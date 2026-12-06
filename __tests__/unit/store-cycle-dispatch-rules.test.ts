import { describe, expect, it } from "vitest";
import { canChangeOrderStatus, dispatchBlocker, pickupBlocker } from "@/lib/store-cycle/dispatch-rules";

const item = (supplierId: string | null) => ({ product: { supplierId } });

describe("dispatchBlocker", () => {
  it("lets a gym-only order go to a courier", () => {
    expect(dispatchBlocker({ items: [item(null)], supplierFulfillments: [] })).toBeNull();
  });
  it("waits for a shop our courier collects from to confirm", () => {
    expect(dispatchBlocker({ items: [item("s1")], supplierFulfillments: [{ status: "new", mode: "courier_pickup", supplierId: "s1" }] })).toMatch(/يأكد/);
    expect(dispatchBlocker({ items: [item("s1")], supplierFulfillments: [{ status: "accepted", mode: "courier_pickup", supplierId: "s1" }] })).toBeNull();
  });
  it("stops the order when a shop refused", () => {
    expect(dispatchBlocker({ items: [item("s1")], supplierFulfillments: [{ status: "rejected", mode: "courier_pickup", supplierId: "s1" }] })).toMatch(/رفض/);
  });
  it("holds an order whose shop part was cancelled on its own (bill still has the old total)", () => {
    expect(dispatchBlocker({ items: [item(null), item("s1")], supplierFulfillments: [{ status: "cancelled", mode: "courier_pickup", supplierId: "s1" }] })).toMatch(/الإجمالي القديم/);
    expect(pickupBlocker([{ status: "cancelled", mode: "courier_pickup" }])).not.toBeNull();
  });
  it("waits for goods a shop sends to the gym", () => {
    expect(dispatchBlocker({ items: [item("s1")], supplierFulfillments: [{ status: "ready", mode: "via_club", supplierId: "s1" }] })).toMatch(/للجيم/);
    expect(dispatchBlocker({ items: [item("s1")], supplierFulfillments: [{ status: "handed_over", mode: "via_club", supplierId: "s1" }] })).toBeNull();
  });
  it("sends no courier when the shop ships everything itself", () => {
    expect(dispatchBlocker({ items: [item("s1")], supplierFulfillments: [{ status: "accepted", mode: "ship_direct", supplierId: "s1" }] })).toMatch(/بنفسه/);
    expect(dispatchBlocker({ items: [item("s1"), item(null)], supplierFulfillments: [{ status: "accepted", mode: "ship_direct", supplierId: "s1" }] })).toBeNull();
  });
});

describe("pickupBlocker", () => {
  it("refuses a pickup from a shop that refused or never confirmed", () => {
    expect(pickupBlocker([{ status: "rejected", mode: "courier_pickup" }])).not.toBeNull();
    expect(pickupBlocker([{ status: "new", mode: "courier_pickup" }])).not.toBeNull();
    expect(pickupBlocker([{ status: "ready", mode: "courier_pickup" }])).toBeNull();
  });
});

describe("order status moves", () => {
  it("never brings back a cancelled order and only returns a delivered one", () => {
    expect(canChangeOrderStatus("cancelled", "confirmed")).toBe(false);
    expect(canChangeOrderStatus("delivered", "pending")).toBe(false);
    expect(canChangeOrderStatus("delivered", "returned")).toBe(true);
    expect(canChangeOrderStatus("pending", "confirmed")).toBe(true);
    expect(canChangeOrderStatus("in_transit", "cancelled")).toBe(true);
  });
});

describe("lines decide what the shop sends and what the gym sends", () => {
  it("a shop product the gym covers from its own stock is not 'shipped by the shop'", () => {
    expect(
      dispatchBlocker({
        items: [{ id: "a", product: { supplierId: "s1" } }, { id: "b", product: { supplierId: "s1" } }],
        supplierFulfillments: [{ status: "accepted", mode: "ship_direct", supplierId: "s1", lines: [{ orderItemId: "a" }] }],
      }),
    ).toBeNull();
    expect(
      dispatchBlocker({
        items: [{ id: "a", product: { supplierId: "s1" } }],
        supplierFulfillments: [{ status: "accepted", mode: "ship_direct", supplierId: "s1", lines: [{ orderItemId: "a" }] }],
      }),
    ).toMatch(/بنفسه/);
  });
});
