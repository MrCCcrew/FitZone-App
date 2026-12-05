import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
import {
  confirmOrderInventoryAllocationSale,
  reserveOrderInventoryOwnedFirst,
} from "@/lib/order-inventory-allocation-service";
import { isShopHeld } from "@/lib/saleable-stock-service";

const product = (extra: Record<string, unknown>) => ({
  id: "p1", name: "Shop product", stock: 0, reservedStock: 0, trackInventory: true, ...extra,
});

function txFor(p: ReturnType<typeof product>, quantity = 2) {
  return {
    orderItem: {
      findMany: vi.fn().mockResolvedValue([{ id: "i1", productId: "p1", variantId: null, quantity, product: p }]),
    },
    orderInventoryAllocation: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
    product: { findUnique: vi.fn().mockResolvedValue(p), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    consignmentLot: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() },
  };
}

describe("goods that stay at the shop", () => {
  it("knows a shop product unless the shop marked it out of stock", () => {
    expect(isShopHeld({ supplierId: "s1", supplierAvailable: true })).toBe(true);
    expect(isShopHeld({ supplierId: "s1", supplierAvailable: false })).toBe(false);
    expect(isShopHeld({ supplierId: null, supplierAvailable: true })).toBe(false);
  });

  it("takes an order for a shop product the gym holds none of", async () => {
    const tx = txFor(product({ supplierId: "s1", supplierAvailable: true }));
    const result = await reserveOrderInventoryOwnedFirst(tx as never, "o1");
    expect(result).toEqual([{ orderItemId: "i1", productId: "p1", ownedQuantity: 0, consignmentQuantity: 0 }]);
    expect(tx.orderInventoryAllocation.create).not.toHaveBeenCalled();
  });

  it("still refuses a gym product with no stock", async () => {
    const tx = txFor(product({ supplierId: null, supplierAvailable: true }));
    await expect(reserveOrderInventoryOwnedFirst(tx as never, "o1")).rejects.toThrow(/غير كافٍ/);
  });

  it("still refuses a shop product the shop marked out of stock", async () => {
    const tx = txFor(product({ supplierId: "s1", supplierAvailable: false }));
    await expect(reserveOrderInventoryOwnedFirst(tx as never, "o1")).rejects.toThrow(/غير كافٍ/);
  });

  it("confirms the sale of shop-held items with nothing to take from the gym", async () => {
    const tx = txFor(product({ supplierId: "s1", supplierAvailable: true }));
    await expect(confirmOrderInventoryAllocationSale(tx as never, "o1")).resolves.toEqual([]);
  });

  it("still blocks a gym order whose reservation went missing", async () => {
    const tx = txFor(product({ supplierId: null, supplierAvailable: true }));
    await expect(confirmOrderInventoryAllocationSale(tx as never, "o1")).rejects.toThrow(/لا توجد حجوزات/);
  });
});
