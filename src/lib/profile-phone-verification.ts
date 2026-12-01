import { normalizeGuestPhone } from "@/lib/store-guest-verify";

export function isVerifiedProfilePhone(user: {
  phone?: string | null;
  verifiedPhone?: string | null;
  phoneVerifiedAt?: Date | null;
}): boolean {
  if (!user.phoneVerifiedAt || !user.phone || !user.verifiedPhone) {
    return false;
  }

  const current = normalizeGuestPhone(user.phone);
  const verified = normalizeGuestPhone(user.verifiedPhone);

  return Boolean(current && verified && current === verified);
}

export function isCompletedVerifiedProfile(user: {
  phone?: string | null;
  verifiedPhone?: string | null;
  phoneVerifiedAt?: Date | null;
  gender?: string | null;
  birthDate?: Date | null;
  governorate?: string | null;
}): boolean {
  return Boolean(
    isVerifiedProfilePhone(user) &&
    user.gender &&
    user.birthDate &&
    user.governorate
  );
}
/**
 * New customer accounts (created on/after this moment) must verify their mobile before the account is usable.
 * Older accounts keep the optional reminder. Override with PHONE_REQUIRED_SINCE (ISO date) if ever needed.
 */
export const PHONE_REQUIRED_SINCE_DEFAULT = "2026-12-02T00:00:00+02:00";

export function phoneRequiredSince(): Date {
  const raw = process.env.PHONE_REQUIRED_SINCE?.trim();
  const parsed = raw ? new Date(raw) : new Date(PHONE_REQUIRED_SINCE_DEFAULT);
  return Number.isFinite(parsed.getTime()) ? parsed : new Date(PHONE_REQUIRED_SINCE_DEFAULT);
}

export function requiresPhoneVerification(user: {
  role?: string | null;
  createdAt?: Date | null;
  phone?: string | null;
  verifiedPhone?: string | null;
  phoneVerifiedAt?: Date | null;
}): boolean {
  if (user.role !== "member") return false;
  if (!user.createdAt || user.createdAt.getTime() < phoneRequiredSince().getTime()) return false;
  return !isVerifiedProfilePhone(user);
}
