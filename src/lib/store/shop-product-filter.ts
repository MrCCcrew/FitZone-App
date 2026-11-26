export type FilterableShopProduct = {
  id?: string;
  name: string;
  description?: string | null;
  cat: string;
  categoryKey?: string | null;
  sizes?: string[] | null;
  price: number;
  stock?: number | null;
};

export type ShopFilterOptions = {
  category: string;
  search: string;
  minPrice: string;
  maxPrice: string;
  availableOnly: boolean;
  priceSort: string;
  coachRequestedIds?: readonly string[];
  coachPriceSort?: string | null;
};

export function filterShopProducts<T extends FilterableShopProduct>(
  products: readonly T[],
  options: ShopFilterOptions,
): T[] {
  const term = options.search.trim().toLowerCase();
  const minimum =
    options.minPrice.trim() === "" ? null : Number(options.minPrice);
  const maximum =
    options.maxPrice.trim() === "" ? null : Number(options.maxPrice);
  const ids = options.coachRequestedIds ?? [];

  const matching = products.filter((product) => {
    if (
      options.category !== "__all__" &&
      (product.categoryKey ?? product.cat) !== options.category
    ) return false;

    if (
      term &&
      !(
        product.name.toLowerCase().includes(term) ||
        (product.description ?? "").toLowerCase().includes(term) ||
        product.cat.toLowerCase().includes(term) ||
        (product.sizes ?? []).some((size) =>
          size.toLowerCase().includes(term)
        )
      )
    ) return false;

    if (ids.length > 0 && !ids.includes(product.id ?? "")) {
      return false;
    }

    if (
      minimum !== null &&
      (!Number.isFinite(minimum) || product.price < minimum)
    ) return false;

    if (
      maximum !== null &&
      (!Number.isFinite(maximum) || product.price > maximum)
    ) return false;

    if (
      options.availableOnly &&
      !(typeof product.stock === "number" && product.stock > 0)
    ) return false;

    return true;
  });

  const sort = options.priceSort || options.coachPriceSort;

  if (sort === "price_asc") {
    return [...matching].sort((a, b) => a.price - b.price);
  }

  if (sort === "price_desc") {
    return [...matching].sort((a, b) => b.price - a.price);
  }

  return matching;
}