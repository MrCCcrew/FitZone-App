import { db } from "@/lib/db";
import { hashDeviceHardware, hashReferralDeviceId, hashReferralIp } from "@/lib/referral-identity";

/**
 * One phone / computer = one customer account.
 *
 * Two signals identify a device:
 *  - "id": a random id the site keeps in the browser (storage + cookie). Exact, never shared
 *    between devices — a match always blocks.
 *  - "hw": the hardware signature (screen, processor, graphics, time zone…), the same in every
 *    browser and in private mode. Two phones of the same model can share it, so it blocks only
 *    together with the same network address seen recently — the same device at home trying
 *    again from another browser or private mode. Different devices on the same Wi-Fi keep
 *    different ids and, unless they are the same model, different signatures.
 */

export const DEVICE_HAS_ACCOUNT_CODE = "DEVICE_HAS_ACCOUNT";
export const DEVICE_HAS_ACCOUNT_MESSAGE =
  "الموبايل أو الكمبيوتر ده متسجل عليه حساب في فيتزون بالفعل، ومينفعش يتعمل منه حساب تاني. سجّلي دخول بحسابك، ولو محتاجة مساعدة كلّمي الجيم.";
export const DEVICE_MISSING_MESSAGE =
  "حدّثي الصفحة وحاولي تاني — مش قادرين نتعرف على الجهاز.";

/** A hardware + network match counts only when that device was seen on that network lately. */
export const HARDWARE_MATCH_DAYS = 30;

/** Accounts that count: customers only (staff / admin / shop logins on a shared device do not). */
const CUSTOMER_ROLE = "member";

export type DeviceSignals = {
  idHash: string | null;
  hwHash: string | null;
  ipHash: string | null;
};

function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v || v.length > max) return null;
  return v;
}

export function buildDeviceSignals(input: {
  deviceId?: unknown;
  hardware?: unknown;
  ip?: string | null;
}): DeviceSignals {
  const ip = input.ip && input.ip !== "unknown" ? input.ip : null;
  return {
    idHash: hashReferralDeviceId(clean(input.deviceId, 100)),
    hwHash: hashDeviceHardware(clean(input.hardware, 600)),
    ipHash: hashReferralIp(ip),
  };
}

/** True when a customer account already used this device. */
export async function deviceHasCustomerAccount(
  signals: DeviceSignals,
  options: { exceptUserId?: string } = {},
): Promise<boolean> {
  const notUser = options.exceptUserId ? { not: options.exceptUserId } : undefined;

  if (signals.idHash) {
    const [byDevice, byRegistration] = await Promise.all([
      db.userDevice.findFirst({
        where: { kind: "id", hash: signals.idHash, userId: notUser, user: { role: CUSTOMER_ROLE } },
        select: { id: true },
      }),
      db.user.findFirst({
        where: { referralDeviceHash: signals.idHash, role: CUSTOMER_ROLE, id: notUser },
        select: { id: true },
      }),
    ]);
    if (byDevice || byRegistration) return true;
  }

  if (signals.hwHash && signals.ipHash) {
    const since = new Date(Date.now() - HARDWARE_MATCH_DAYS * 24 * 60 * 60 * 1000);
    const byHardware = await db.userDevice.findFirst({
      where: {
        kind: "hw",
        hash: signals.hwHash,
        ipHash: signals.ipHash,
        lastSeenAt: { gte: since },
        userId: notUser,
        user: { role: CUSTOMER_ROLE },
      },
      select: { id: true },
    });
    if (byHardware) return true;
  }

  return false;
}

/** Remember that this account is used on this device (best effort). */
export async function recordUserDevice(userId: string, signals: DeviceSignals): Promise<void> {
  const now = new Date();
  const rows: Array<{ kind: string; hash: string }> = [];
  if (signals.idHash) rows.push({ kind: "id", hash: signals.idHash });
  if (signals.hwHash) rows.push({ kind: "hw", hash: signals.hwHash });
  for (const row of rows) {
    await db.userDevice
      .upsert({
        where: { userId_kind_hash: { userId, kind: row.kind, hash: row.hash } },
        create: { userId, kind: row.kind, hash: row.hash, ipHash: signals.ipHash },
        update: { lastSeenAt: now, ...(signals.ipHash ? { ipHash: signals.ipHash } : {}) },
      })
      .catch(() => null);
  }
}
