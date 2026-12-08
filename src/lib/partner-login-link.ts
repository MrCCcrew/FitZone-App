import { db } from "@/lib/db";

/** Marker stored on an old partner login after its partner record moved to a shop login. */
export const MERGED_PARTNER_LOGIN_REASON = "merged_into_shop_login";

export type PartnerLoginOption = {
  userId: string;
  name: string;
  email: string;
  role: "supplier" | "partner";
  shopName: string | null;
  isActive: boolean;
  /** Partner already using this login (null when free). */
  usedByPartnerId: string | null;
};

/** Logins a partner can be moved to: shop logins, plus old partner logins (to move back). */
export async function listPartnerLoginOptions(): Promise<PartnerLoginOption[]> {
  const users = await db.user.findMany({
    where: {
      OR: [
        { role: "supplier", supplierId: { not: null } },
        { role: "partner" },
      ],
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      supplierPortal: { select: { name: true, deletedAt: true } },
      partnerProfile: { select: { id: true } },
    },
    orderBy: [{ role: "desc" }, { name: "asc" }],
    take: 1000,
  });
  return users
    .filter((u) => u.role !== "supplier" || !u.supplierPortal?.deletedAt)
    .map((u) => ({
      userId: u.id,
      name: u.name ?? "",
      email: u.email ?? "",
      role: u.role === "supplier" ? "supplier" : "partner",
      shopName: u.supplierPortal?.name ?? null,
      isActive: u.isActive,
      usedByPartnerId: u.partnerProfile?.id ?? null,
    }));
}

export class PartnerLinkError extends Error {}

/**
 * Moves a partner to another login. Codes, links, commissions and withdrawals belong to the
 * partner record, so nothing is lost. The previous partner-only login is switched off (kept, not
 * deleted) so the partner has one login only; moving back to it switches it on again.
 */
export async function movePartnerLogin(partnerId: string, targetUserId: string) {
  return db.$transaction(async (tx) => {
    const partner = await tx.partner.findUnique({
      where: { id: partnerId },
      select: { id: true, name: true, userId: true, user: { select: { id: true, role: true } } },
    });
    if (!partner) throw new PartnerLinkError("الشريك غير موجود.");
    if (partner.userId === targetUserId) return { changed: false, previousUserId: partner.userId };

    const target = await tx.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        role: true,
        supplierId: true,
        suspensionReason: true,
        partnerProfile: { select: { id: true } },
        supplierPortal: { select: { deletedAt: true } },
      },
    });
    if (!target) throw new PartnerLinkError("الحساب المختار غير موجود.");
    if (target.role !== "supplier" && target.role !== "partner") {
      throw new PartnerLinkError("ينفع تربط الشريك بحساب محل أو حساب شريك بس.");
    }
    if (target.role === "supplier" && (!target.supplierId || target.supplierPortal?.deletedAt)) {
      throw new PartnerLinkError("حساب المحل ده مش مربوط بمحل شغال.");
    }
    if (target.partnerProfile) throw new PartnerLinkError("الحساب ده مربوط بشريك تاني.");

    await tx.partner.update({ where: { id: partner.id }, data: { userId: target.id } });

    // The old partner-only login goes quiet; a shop login is never touched.
    if (partner.user.role === "partner") {
      await tx.user.update({
        where: { id: partner.userId },
        data: { isActive: false, adminAccess: false, suspendedAt: new Date(), suspensionReason: MERGED_PARTNER_LOGIN_REASON },
      });
    }
    // Moving back to an old partner login that was switched off by a previous move.
    if (target.role === "partner" && target.suspensionReason === MERGED_PARTNER_LOGIN_REASON) {
      await tx.user.update({
        where: { id: target.id },
        data: { isActive: true, adminAccess: true, suspendedAt: null, suspensionReason: null },
      });
    }
    return { changed: true, previousUserId: partner.userId };
  });
}
