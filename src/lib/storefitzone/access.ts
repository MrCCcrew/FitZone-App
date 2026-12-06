import { getAdminSession } from "@/lib/admin-session";
import { canAccessAdminFeature, normalizeAdminPermissions, type AdminFeature } from "@/lib/admin-permissions";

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

export async function storeViewer() {
  const session = await getAdminSession();
  if (!session || session.role === "supplier") return null;
  const allowed = normalizeAdminPermissions(session.role, session.permissions).filter((f) => (STORE_FEATURES as string[]).includes(f));
  if (allowed.length === 0) return null;
  return {
    id: session.id,
    role: session.role,
    allowed: allowed as AdminFeature[],
    can: (f: AdminFeature) => canAccessAdminFeature(session.role, session.permissions, f),
  };
}
