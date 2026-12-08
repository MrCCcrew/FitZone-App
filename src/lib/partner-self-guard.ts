import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { getAdminSession } from "@/lib/admin-session";
import { canAccessAdminFeature } from "@/lib/admin-permissions";
import { enterAuditActor } from "@/lib/audit-context";

/**
 * Access to a partner's own referral tools (/api/partner/*).
 *
 * Allowed:
 *  - any login holding the "partners" feature (old partner logins, admin, staff) — unchanged;
 *  - a shop login (role "supplier") whose account owns a Partner record, so a shop that is
 *    also a referral partner manages everything from one login inside its shop portal.
 *
 * The routes still look the partner up by the session user id, so a shop only ever sees its
 * own partner record. Admin-only actions keep checking role admin/staff and stay closed to shops.
 */
export async function requirePartnerSelf() {
  const viaFeature = await requireAdminFeature("partners");
  if (!("error" in viaFeature)) return viaFeature;

  const session = await getAdminSession();
  if (!session || session.role !== "supplier" || !canAccessAdminFeature(session.role, session.permissions, "supplier-portal")) {
    return viaFeature;
  }

  const user = await db.user.findUnique({
    where: { id: session.id },
    select: {
      isActive: true,
      role: true,
      partnerProfile: { select: { id: true } },
      supplierPortal: { select: { isActive: true, deletedAt: true, portalEnabled: true } },
    },
  });
  const shop = user?.supplierPortal;
  if (
    !user ||
    user.role !== "supplier" ||
    !user.isActive ||
    !user.partnerProfile ||
    !shop ||
    !shop.isActive ||
    shop.deletedAt ||
    !shop.portalEnabled
  ) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  enterAuditActor({ userId: session.id, name: session.name, email: session.email, role: "supplier" });
  return {
    session: {
      user: {
        id: session.id,
        email: session.email,
        name: session.name,
        role: session.role,
        jobTitle: session.jobTitle ?? null,
        permissions: session.permissions ?? [],
      },
    },
    role: session.role,
    permissions: session.permissions ?? [],
  };
}
