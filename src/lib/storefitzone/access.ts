import { getAdminSession } from "@/lib/admin-session";
import { canAccessAdminFeature, normalizeAdminPermissions, type AdminFeature } from "@/lib/admin-permissions";
import { enterAuditActor } from "@/lib/audit-context";
import { STORE_FEATURES } from "./features";

export { STORE_FEATURES };

export async function storeViewer() {
  const session = await getAdminSession();
  if (!session || session.role === "supplier") return null;
  const allowed = normalizeAdminPermissions(session.role, session.permissions).filter((f) => (STORE_FEATURES as string[]).includes(f));
  if (allowed.length === 0) return null;
  // Changes made from the store dashboard are written to the audit log under this person.
  enterAuditActor({ userId: session.id, name: session.name, email: session.email, role: session.role });
  return {
    id: session.id,
    name: session.name,
    role: session.role,
    allowed: allowed as AdminFeature[],
    /** The site admin or whoever manages all staff in the admin settings. */
    isSuper: session.role === "admin" || canAccessAdminFeature(session.role, session.permissions, "settings"),
    can: (f: AdminFeature) => canAccessAdminFeature(session.role, session.permissions, f),
  };
}
