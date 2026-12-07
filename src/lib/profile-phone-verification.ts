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
 * Every customer account (old or new) must verify its mobile before the account can be used (owner's
 * rule, h69). PHONE_REQUIRED_SINCE (ISO date) can still limit it to accounts created on/after a date.
 */
export function phoneRequiredSince(): Date | null {
  const raw = process.env.PHONE_REQUIRED_SINCE?.trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export function requiresPhoneVerification(user: {
  role?: string | null;
  createdAt?: Date | null;
  phone?: string | null;
  verifiedPhone?: string | null;
  phoneVerifiedAt?: Date | null;
}): boolean {
  if (user.role !== "member") return false;
  const since = phoneRequiredSince();
  if (since && (!user.createdAt || user.createdAt.getTime() < since.getTime())) return false;
  return !isVerifiedProfilePhone(user);
}
