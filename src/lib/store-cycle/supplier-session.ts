import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAdminSession } from "@/lib/admin-session";
import { enterAuditActor } from "@/lib/audit-context";

export type SupplierPortalContext = {
  userId: string;
  supplier: {
    id: string;
    name: string;
    fulfillmentMode: string;
    settlementMode: string;
    portalCanAddProducts: boolean;
    portalCanEditPrices: boolean;
    commissionRate: number | null;
    commissionType: string | null;
    /** shop | restaurant */
    kind: string;
    publicName: string | null;
  };
};

/**
 * The shop behind the current portal login. The shop is read from the database on every call
 * (never from the session token), so disabling a login or the portal takes effect at once.
 */
export async function requireSupplierPortal(): Promise<{ ctx: SupplierPortalContext } | { error: NextResponse }> {
  const session = await getAdminSession();
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (session.role !== "supplier") return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };

  const user = await db.user.findUnique({
    where: { id: session.id },
    select: {
      id: true,
      role: true,
      isActive: true,
      supplierPortal: {
        select: {
          id: true,
          name: true,
          isActive: true,
          deletedAt: true,
          portalEnabled: true,
          fulfillmentMode: true,
          settlementMode: true,
          portalCanAddProducts: true,
          portalCanEditPrices: true,
          commissionRate: true,
          commissionType: true,
          kind: true,
          publicName: true,
        },
      },
    },
  });
  const supplier = user?.supplierPortal;
  if (!user || user.role !== "supplier" || !user.isActive || !supplier || !supplier.isActive || supplier.deletedAt || !supplier.portalEnabled) {
    return { error: NextResponse.json({ error: "بوابة المحل مقفولة. كلّم إدارة FitZone." }, { status: 403 }) };
  }

  enterAuditActor({ userId: session.id, name: session.name, email: session.email, role: "supplier" });
  return {
    ctx: {
      userId: user.id,
      supplier: {
        id: supplier.id,
        name: supplier.name,
        fulfillmentMode: supplier.fulfillmentMode,
        settlementMode: supplier.settlementMode,
        portalCanAddProducts: supplier.portalCanAddProducts,
        portalCanEditPrices: supplier.portalCanEditPrices,
        commissionRate: supplier.commissionRate,
        commissionType: supplier.commissionType,
        kind: supplier.kind,
        publicName: supplier.publicName,
      },
    },
  };
}
