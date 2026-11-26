import { describe, expect, it } from "vitest";
import { filterShopProducts } from "../../../src/lib/store/shop-product-filter";

const products = [
  { id: "a", name: "Yoga Mat", cat: "Fitness", categoryKey: "fitness", price: 300, stock: 5, sizes: [] },
  { id: "b", name: "Training Bag", cat: "Accessories", categoryKey: "accessories", price: 650, stock: 0, sizes: [] },
  { id: "c", name: "Yoga Blocks", cat: "Fitness", categoryKey: "fitness", price: 150, stock: 2, sizes: [] },
  { id: "d", name: "Fitness Gloves", cat: "Accessories", categoryKey: "accessories", price: 400, stock: null, sizes: [] },
];

const base = {
  category: "__all__",
  search: "",
  minPrice: "",
  maxPrice: "",
  availableOnly: false,
  priceSort: "",
};

const ids = (options: Partial<typeof base> & {
  coachRequestedIds?: string[];
  coachPriceSort?: string;
} = {}) =>
  filterShopProducts(products, { ...base, ...options }).map((p) => p.id);

describe("FitZone Store Filter 2027", () => {
  it("shows the full catalog with filters cleared", () => {
    expect(ids()).toEqual(["a", "b", "c", "d"]);
  });

  it("filters by actual category key", () => {
    expect(ids({ category: "fitness" })).toEqual(["a", "c"]);
  });

  it("searches product names case-insensitively", () => {
    expect(ids({ search: "YOGA" })).toEqual(["a", "c"]);
  });

  it("applies inclusive price boundaries", () => {
    expect(ids({ minPrice: "300", maxPrice: "400" })).toEqual(["a", "d"]);
  });

  it("excludes out-of-stock and unknown-stock products", () => {
    expect(ids({ availableOnly: true })).toEqual(["a", "c"]);
  });

  it("combines category, stock, search and price", () => {
    expect(ids({
      category: "fitness",
      search: "yoga",
      maxPrice: "200",
      availableOnly: true,
    })).toEqual(["c"]);
  });

  it("sorts by price ascending and descending", () => {
    expect(ids({ priceSort: "price_asc" })).toEqual(["c", "a", "d", "b"]);
    expect(ids({ priceSort: "price_desc" })).toEqual(["b", "d", "a", "c"]);
  });

  it("respects active coach IDs and releases them when cleared", () => {
    expect(ids({ coachRequestedIds: ["b"] })).toEqual(["b"]);
    expect(ids({ coachRequestedIds: [] })).toEqual(["a", "b", "c", "d"]);
  });

  it("lets explicit price sorting override coach sorting", () => {
    expect(ids({
      priceSort: "price_asc",
      coachPriceSort: "price_desc",
    })).toEqual(["c", "a", "d", "b"]);
  });
});