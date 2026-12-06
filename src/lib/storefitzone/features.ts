import { canAccessAdminFeature, type AdminFeature } from "@/lib/admin-permissions";

/** Everything that belongs to running the store; a staff member sees the parts his permissions cover. */
export const STORE_FEATURES: AdminFeature[] = [
  "orders",
  "store-ops",
  "store-ops-shops",
  "store-ops-finance",
  "store-ops-returns",
  "products",
  "inventory",
  "suppliers",
  "delivery-companies",
  "store-campaigns",
  "store-free-gifts",
];

/** Who may open /storefitzone (same rule as the page and its API): any store permission, never a supplier. */
export function canOpenStoreDashboard(role: string | undefined, permissions: string[] | undefined) {
  if (!role || role === "supplier") return false;
  return STORE_FEATURES.some((f) => canAccessAdminFeature(role, permissions, f));
}
