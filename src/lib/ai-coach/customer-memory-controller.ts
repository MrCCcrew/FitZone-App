import type { CoachMemoryInterest } from "@/lib/ai-coach/customer-memory";

export type MemoryApiResult = {
  status: 200 | 400 | 401;
  body: {
    consentEnabled?: boolean;
    interests?: CoachMemoryInterest[];
    error?: string;
  };
};

type MemoryApiDependencies = {
  getAuthenticatedUserId: () => Promise<string | null>;
  getConsent: () => Promise<boolean>;
  readInterests: () => Promise<CoachMemoryInterest[]>;
  setConsent: (enabled: boolean) => Promise<boolean>;
};

// R19 D133 customer memory API.
// This controller accepts identity only from trusted server dependencies.
export function createCoachMemoryController(deps: MemoryApiDependencies) {
  return {
    async get(): Promise<MemoryApiResult> {
      const userId = await deps.getAuthenticatedUserId();
      if (!userId) {
        return { status: 401, body: { error: "authentication_required" } };
      }

      const enabled = await deps.getConsent();
      if (!enabled) {
        return { status: 200, body: { consentEnabled: false, interests: [] } };
      }

      const interests = await deps.readInterests();
      return {
        status: 200,
        body: { consentEnabled: true, interests },
      };
    },

    async changeConsent(value: unknown): Promise<MemoryApiResult> {
      const userId = await deps.getAuthenticatedUserId();
      if (!userId) {
        return { status: 401, body: { error: "authentication_required" } };
      }

      if (typeof value !== "boolean") {
        return { status: 400, body: { error: "invalid_consent" } };
      }

      const changed = await deps.setConsent(value);
      if (!changed) {
        return { status: 401, body: { error: "authentication_required" } };
      }

      return {
        status: 200,
        body: {
          consentEnabled: value,
          interests: [],
        },
      };
    },
  };
}