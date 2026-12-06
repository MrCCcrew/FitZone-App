import { db } from "@/lib/db";

export type SaleableStockSnapshot = {
  productId: string;
  variantId: string | null;
  ownedAvailable: number;
  consignmentAvailable: number;
  totalAvailable: number;
  trackInventory: boolean;
};

type SaleableItemKey = {
  productId: string;
  variantId?: string | null;
};

function key(productId: string, variantId: string | null) {
  return `${productId}::${variantId ?? "__BASE__"}`;
}

/**
 * A shop's product whose goods stay at the shop (consignment is the exception: goods the admin received
 * into the gym). The shop confirms each order from its portal, so the gym's count never limits it;
 * the shop marks it out of stock there (supplierAvailable = false) when it runs out.
 */
/**
 * Consignment lots of a shop that works from its own portal are records of goods that stay at the shop
 * (older setup), not stock in the gym: the shop's portal is the only stock for those products, and the
 * shop is paid through its order statement — never also through the consignment ledger.
 */
export const LOTS_AT_GYM_ONLY = { NOT: { supplier: { portalEnabled: true, isActive: true, deletedAt: null } } } as const;

export function isShopHeld(product: { supplierId?: string | null; supplierAvailable?: boolean | null }) {
  return Boolean(product.supplierId) && product.supplierAvailable !== false;
}

/**
 * Product-card availability.
 *
 * Owned stock keeps its existing Product-level semantics.
 * Consignment availability includes every open lot belonging to the product,
 * including variant-specific lots, because the customer can enter the product
 * and choose one of those variants.
 */
export async function getSaleableStockByProductIds(
  productIds: string[],
): Promise<Map<string, SaleableStockSnapshot>> {
  const ids = [...new Set(productIds.filter(Boolean))];

  if (ids.length === 0) {
    return new Map();
  }

  const [products, lots] = await Promise.all([
    db.product.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        stock: true,
        reservedStock: true,
        trackInventory: true,
        supplierId: true,
        supplierAvailable: true,
      },
    }),

    db.consignmentLot.findMany({
      where: {
        productId: { in: ids },
        status: "open",
        ...LOTS_AT_GYM_ONLY,
      },
      select: {
        productId: true,
        quantityAvailable: true,
        quantityReserved: true,
      },
    }),
  ]);

  const consignmentByProduct = new Map<string, number>();

  for (const lot of lots) {
    const available = Math.max(
      0,
      lot.quantityAvailable - lot.quantityReserved,
    );

    consignmentByProduct.set(
      lot.productId,
      (consignmentByProduct.get(lot.productId) ?? 0) + available,
    );
  }

  const result = new Map<string, SaleableStockSnapshot>();

  for (const product of products) {
    const ownedAvailable = product.trackInventory
      ? Math.max(0, product.stock - product.reservedStock)
      : 0;

    const consignmentAvailable = product.trackInventory
      ? (consignmentByProduct.get(product.id) ?? 0)
      : 0;

    result.set(product.id, {
      productId: product.id,
      variantId: null,
      ownedAvailable,
      consignmentAvailable,
      totalAvailable: product.trackInventory && !isShopHeld(product)
        ? ownedAvailable + consignmentAvailable
        : Number.MAX_SAFE_INTEGER,
      trackInventory: product.trackInventory && !isShopHeld(product),
    });
  }

  return result;
}

/**
 * Public catalog availability.
 *
 * Transient reservations must not make a product appear sold out.
 * Physical inventory is reduced only when a sale is confirmed.
 *
 * Checkout/allocation MUST NOT use these functions. Checkout continues
 * to use the saleable-stock functions below, which subtract reservations.
 */
export async function getCatalogStockByProductIds(
  productIds: string[],
): Promise<Map<string, SaleableStockSnapshot>> {
  const ids = [...new Set(productIds.filter(Boolean))];

  if (ids.length === 0) {
    return new Map();
  }

  const [products, lots] = await Promise.all([
    db.product.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        stock: true,
        trackInventory: true,
        supplierId: true,
        supplierAvailable: true,
      },
    }),

    db.consignmentLot.findMany({
      where: {
        productId: { in: ids },
        status: "open",
        ...LOTS_AT_GYM_ONLY,
      },
      select: {
        productId: true,
        quantityAvailable: true,
      },
    }),
  ]);

  const consignmentByProduct = new Map<string, number>();

  for (const lot of lots) {
    const available = Math.max(
      0,
      lot.quantityAvailable,
    );

    consignmentByProduct.set(
      lot.productId,
      (consignmentByProduct.get(lot.productId) ?? 0) + available,
    );
  }

  const result = new Map<string, SaleableStockSnapshot>();

  for (const product of products) {
    const ownedAvailable = product.trackInventory
      ? Math.max(0, product.stock)
      : 0;

    const consignmentAvailable = product.trackInventory
      ? (consignmentByProduct.get(product.id) ?? 0)
      : 0;

    result.set(product.id, {
      productId: product.id,
      variantId: null,
      ownedAvailable,
      consignmentAvailable,
      totalAvailable: product.trackInventory && !isShopHeld(product)
        ? ownedAvailable + consignmentAvailable
        : Number.MAX_SAFE_INTEGER,
      trackInventory: product.trackInventory && !isShopHeld(product),
    });
  }

  return result;
}

export async function getCatalogStockForItems(
  items: SaleableItemKey[],
): Promise<Map<string, SaleableStockSnapshot>> {
  const normalized = Array.from(
    new Map(
      items
        .filter((item) => item.productId)
        .map((item) => [
          key(item.productId, item.variantId ?? null),
          {
            productId: item.productId,
            variantId: item.variantId ?? null,
          },
        ]),
    ).values(),
  );

  if (normalized.length === 0) {
    return new Map();
  }

  const productIds = [
    ...new Set(normalized.map((item) => item.productId)),
  ];

  const [products, lots] = await Promise.all([
    db.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        stock: true,
        trackInventory: true,
        supplierId: true,
        supplierAvailable: true,
      },
    }),

    db.consignmentLot.findMany({
      where: {
        productId: { in: productIds },
        status: "open",
        ...LOTS_AT_GYM_ONLY,
      },
      select: {
        productId: true,
        variantId: true,
        quantityAvailable: true,
      },
    }),
  ]);

  const productById = new Map(
    products.map((product) => [product.id, product]),
  );

  const result = new Map<string, SaleableStockSnapshot>();

  for (const item of normalized) {
    const product = productById.get(item.productId);
    if (!product) continue;

    const ownedAvailable = product.trackInventory
      ? Math.max(0, product.stock)
      : 0;

    const consignmentAvailable = product.trackInventory
      ? lots
          .filter(
            (lot) =>
              lot.productId === item.productId &&
              (lot.variantId ?? null) === item.variantId,
          )
          .reduce(
            (sum, lot) =>
              sum + Math.max(0, lot.quantityAvailable),
            0,
          )
      : 0;

    result.set(key(item.productId, item.variantId), {
      productId: item.productId,
      variantId: item.variantId,
      ownedAvailable,
      consignmentAvailable,
      totalAvailable: product.trackInventory && !isShopHeld(product)
        ? ownedAvailable + consignmentAvailable
        : Number.MAX_SAFE_INTEGER,
      trackInventory: product.trackInventory && !isShopHeld(product),
    });
  }

  return result;
}
/**
 * Checkout/allocation availability for an exact requested variant.
 *
 * IMPORTANT:
 * - Owned inventory preserves the application's current Product-level model.
 * - Consignment inventory is exact:
 *      variantId X -> only lot.variantId X
 *      variantId null -> only variant-less lots
 *
 * We never infer a variant from size/color text.
 */
export async function getSaleableStockForItems(
  items: SaleableItemKey[],
): Promise<Map<string, SaleableStockSnapshot>> {
  const normalized = Array.from(
    new Map(
      items
        .filter((item) => item.productId)
        .map((item) => [
          key(item.productId, item.variantId ?? null),
          {
            productId: item.productId,
            variantId: item.variantId ?? null,
          },
        ]),
    ).values(),
  );

  if (normalized.length === 0) {
    return new Map();
  }

  const productIds = [
    ...new Set(normalized.map((item) => item.productId)),
  ];

  const [products, lots] = await Promise.all([
    db.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        stock: true,
        reservedStock: true,
        trackInventory: true,
        supplierId: true,
        supplierAvailable: true,
      },
    }),

    db.consignmentLot.findMany({
      where: {
        productId: { in: productIds },
        status: "open",
        ...LOTS_AT_GYM_ONLY,
      },
      select: {
        productId: true,
        variantId: true,
        quantityAvailable: true,
        quantityReserved: true,
      },
    }),
  ]);

  const productById = new Map(
    products.map((product) => [product.id, product]),
  );

  const result = new Map<string, SaleableStockSnapshot>();

  for (const item of normalized) {
    const product = productById.get(item.productId);
    if (!product) continue;

    const ownedAvailable = product.trackInventory
      ? Math.max(0, product.stock - product.reservedStock)
      : 0;

    const consignmentAvailable = product.trackInventory
      ? lots
          .filter(
            (lot) =>
              lot.productId === item.productId &&
              (lot.variantId ?? null) === item.variantId,
          )
          .reduce(
            (sum, lot) =>
              sum +
              Math.max(
                0,
                lot.quantityAvailable - lot.quantityReserved,
              ),
            0,
          )
      : 0;

    result.set(key(item.productId, item.variantId), {
      productId: item.productId,
      variantId: item.variantId,
      ownedAvailable,
      consignmentAvailable,
      totalAvailable: product.trackInventory && !isShopHeld(product)
        ? ownedAvailable + consignmentAvailable
        : Number.MAX_SAFE_INTEGER,
      trackInventory: product.trackInventory && !isShopHeld(product),
    });
  }

  return result;
}

export function getSaleableItemKey(
  productId: string,
  variantId?: string | null,
) {
  return key(productId, variantId ?? null);
}
