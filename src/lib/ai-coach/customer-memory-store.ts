import { db } from "@/lib/db";
import { getCurrentAppUser } from "@/lib/app-session";
import {
  readConsentedCoachMemory,
  type CoachCustomerMemoryRecord,
  type CoachMemoryInterest,
} from "@/lib/ai-coach/customer-memory";

/**
 * The identity and persistence operations are injected to make
 * authorization behavior testable without accessing a real database.
 */
type MemoryPort = {
  getCurrentUserId: () => Promise<string | null>;
  findByUserId: (userId: string) => Promise<CoachCustomerMemoryRecord | null>;
  enableForUser: (userId: string) => Promise<void>;
  deleteForUser: (userId: string) => Promise<void>;
};

export function createCoachMemoryStore(port: MemoryPort) {
  return {
    async read(): Promise<CoachMemoryInterest[]> {
      const userId = await port.getCurrentUserId();
      if (!userId) return [];
      const record = await port.findByUserId(userId);
      return readConsentedCoachMemory(record, userId);
    },

    async status(): Promise<boolean> {
      const userId = await port.getCurrentUserId();
      if (!userId) return false;
      const record = await port.findByUserId(userId);
      return record?.userId === userId && record.consentEnabled === true;
    },

    async setConsent(enabled: boolean): Promise<boolean> {
      const userId = await port.getCurrentUserId();
      if (!userId) return false;

      if (enabled === true) {
        await port.enableForUser(userId);
      } else {
        // Revocation is deletion, not merely hiding interests.
        await port.deleteForUser(userId);
      }

      return true;
    },
  };
}

function parseStoredInterests(json: string): CoachMemoryInterest[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value as CoachMemoryInterest[] : [];
  } catch {
    return [];
  }
}

const liveStore = createCoachMemoryStore({
  async getCurrentUserId() {
    const user = await getCurrentAppUser();
    return user?.id ?? null;
  },

  async findByUserId(userId) {
    const record = await db.coachCustomerMemory.findUnique({
      where: { userId },
    });

    if (!record) return null;

    return {
      userId: record.userId,
      consentEnabled: record.consentEnabled,
      interests: parseStoredInterests(record.interestsJson),
    };
  },

  async enableForUser(userId) {
    await db.coachCustomerMemory.upsert({
      where: { userId },
      create: {
        userId,
        consentEnabled: true,
        interestsJson: "[]",
      },
      update: {
        consentEnabled: true,
        // An earlier revoked or disabled record must not restore old interests.
        interestsJson: "[]",
      },
    });
  },

  async deleteForUser(userId) {
    await db.coachCustomerMemory.deleteMany({
      where: { userId },
    });
  },
});

export const readMyCoachMemory = () => liveStore.read();
export const getMyCoachMemoryConsent = () => liveStore.status();
export const setMyCoachMemoryConsent = (enabled: boolean) =>
  liveStore.setConsent(enabled);