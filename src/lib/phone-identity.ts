import { db } from "@/lib/db";
import { normalizeGuestPhone } from "@/lib/store-guest-verify";

/** All stored spellings of one Egyptian mobile (+201… and 01…). */
export function phoneVariants(input: unknown): string[] {
  const phone = normalizeGuestPhone(typeof input === "string" ? input.trim() : input);
  if (!phone) return [];
  return [phone, phone.replace(/^\+2/, "")];
}

/** True when another customer account already owns this mobile as a verified number. */
export async function isPhoneVerifiedByAnotherAccount(phone: string, userId: string | null): Promise<boolean> {
  const variants = phoneVariants(phone);
  if (variants.length === 0) return false;
  const other = await db.user.findFirst({
    where: {
      verifiedPhone: { in: variants },
      phoneVerifiedAt: { not: null },
      ...(userId ? { id: { not: userId } } : {}),
    },
    select: { id: true },
  });
  return Boolean(other);
}
