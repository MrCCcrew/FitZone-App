import { describe, expect, it } from "vitest";
import { isCoachSessionClaimOwner } from "@/lib/ai-coach/session-guard";

describe("AI Coach session ownership", () => {
  const future = Math.floor(Date.now() / 1000) + 60;
  it("accepts only the matching signed-session claim owner", () => {
    expect(isCoachSessionClaimOwner({ sessionId: "session-a", userId: "user-a", exp: future }, "session-a", "user-a")).toBe(true);
  });
  it("rejects a different session id, forged user id, and expired claim", () => {
    expect(isCoachSessionClaimOwner({ sessionId: "session-a", userId: "user-a", exp: future }, "session-b", "user-a")).toBe(false);
    expect(isCoachSessionClaimOwner({ sessionId: "session-a", userId: "user-a", exp: future }, "session-a", "user-b")).toBe(false);
    expect(isCoachSessionClaimOwner({ sessionId: "session-a", userId: "user-a", exp: 1 }, "session-a", "user-a")).toBe(false);
  });
});

import {
  makeCoachMemoryInterest,
  readConsentedCoachMemory,
  updateCoachMemoryConsent,
  rememberCoachCatalogInterest,
} from "@/lib/ai-coach/customer-memory";

// R19 D129 consented customer memory
describe("R19 customer memory security", () => {
  const interest = {
    domain: "offers" as const,
    entityId: "verified_offer_123",
    observedAt: "2026-11-21T10:00:00.000Z",
  };

  it("returns memory to its authenticated owner only", () => {
    const record = {
      userId: "customer-a",
      consentEnabled: true,
      interests: [interest],
    };

    expect(readConsentedCoachMemory(record, "customer-a"))
      .toEqual([interest]);
    expect(readConsentedCoachMemory(record, "customer-b"))
      .toEqual([]);
  });

  it("does not use memory without consent", () => {
    const record = {
      userId: "customer-a",
      consentEnabled: false,
      interests: [interest],
    };

    expect(readConsentedCoachMemory(record, "customer-a"))
      .toEqual([]);
  });

  it("does not expose customer memory to guests", () => {
    const record = {
      userId: "customer-a",
      consentEnabled: true,
      interests: [interest],
    };

    expect(readConsentedCoachMemory(record, null))
      .toEqual([]);
  });

  it("rejects free-text and sensitive memory categories", () => {
    const now = new Date("2026-11-21T10:00:00.000Z");

    expect(makeCoachMemoryInterest(
      "health", "verified_offer_123", now
    )).toBeNull();

    expect(makeCoachMemoryInterest(
      "offers", "بياناتي الصحية والشخصية", now
    )).toBeNull();
  });

  it("filters invalid references and keeps valid interests", () => {
    const record = {
      userId: "customer-a",
      consentEnabled: true,
      interests: [
        interest,
        {
          domain: "medical",
          entityId: "private_data_123",
          observedAt: interest.observedAt,
        },
      ] as typeof interest[],
    };

    expect(readConsentedCoachMemory(record, "customer-a"))
      .toEqual([interest]);
  });
});

// R19 D130 memory lifecycle
describe("R19 consent lifecycle and bounded interests", () => {
  const first = {
    domain: "offers" as const,
    entityId: "verified_offer_123",
    observedAt: "2026-11-21T10:00:00.000Z",
  };

  const initial = {
    userId: "customer-a",
    consentEnabled: false,
    interests: [] as typeof first[],
  };

  it("enables memory only for the authenticated owner", () => {
    expect(updateCoachMemoryConsent(initial, "customer-b", true))
      .toBeNull();

    expect(updateCoachMemoryConsent(initial, "customer-a", true))
      .toEqual({ ...initial, consentEnabled: true });
  });

  it("does not remember interests before consent", () => {
    expect(rememberCoachCatalogInterest(initial, "customer-a", first))
      .toBeNull();
  });

  it("remembers a validated catalog reference without duplicates", () => {
    const enabled = updateCoachMemoryConsent(initial, "customer-a", true)!;
    const saved = rememberCoachCatalogInterest(enabled, "customer-a", first)!;
    const again = rememberCoachCatalogInterest(saved, "customer-a", first)!;

    expect(again.interests).toHaveLength(1);
    expect(again.interests[0]).toEqual(first);
  });

  it("revocation clears interests and blocks future reads", () => {
    const enabled = updateCoachMemoryConsent(initial, "customer-a", true)!;
    const saved = rememberCoachCatalogInterest(enabled, "customer-a", first)!;
    const revoked = updateCoachMemoryConsent(saved, "customer-a", false)!;

    expect(revoked.consentEnabled).toBe(false);
    expect(revoked.interests).toEqual([]);
    expect(readConsentedCoachMemory(revoked, "customer-a")).toEqual([]);
    expect(rememberCoachCatalogInterest(revoked, "customer-a", first))
      .toBeNull();
  });

  it("bounds the number of remembered interests to twelve", () => {
    let record = updateCoachMemoryConsent(initial, "customer-a", true)!;

    for (let i = 0; i < 20; i++) {
      record = rememberCoachCatalogInterest(record, "customer-a", {
        domain: "offers",
        entityId: `verified_offer_${String(i).padStart(3, "0")}`,
        observedAt: first.observedAt,
      })!;
    }

    expect(record.interests).toHaveLength(12);
    expect(record.interests[0].entityId).toBe("verified_offer_019");
    expect(record.interests.some((item) =>
      item.entityId === "verified_offer_000"
    )).toBe(false);
  });
});

import { createCoachMemoryStore } from "@/lib/ai-coach/customer-memory-store";

// R19 D132 memory persistence
describe("R19 D132 server-scoped memory persistence", () => {
  const interest = {
    domain: "offers" as const,
    entityId: "verified_offer_123",
    observedAt: "2026-11-21T10:00:00.000Z",
  };

  function setup() {
    let identity: string | null = "customer-a";
    const records = new Map<string, {
      userId: string;
      consentEnabled: boolean;
      interests: typeof interest[];
    }>();

    const store = createCoachMemoryStore({
      async getCurrentUserId() { return identity; },
      async findByUserId(userId) {
        return records.get(userId) ?? null;
      },
      async enableForUser(userId) {
        records.set(userId, {
          userId,
          consentEnabled: true,
          interests: [],
        });
      },
      async deleteForUser(userId) {
        records.delete(userId);
      },
    });

    return {
      store,
      records,
      login(userId: string | null) { identity = userId; },
    };
  }

  it("does not create or read memory for a guest", async () => {
    const env = setup();
    env.login(null);

    expect(await env.store.setConsent(true)).toBe(false);
    expect(await env.store.status()).toBe(false);
    expect(await env.store.read()).toEqual([]);
    expect(env.records.size).toBe(0);
  });

  it("uses the authenticated account, not another customer's record", async () => {
    const env = setup();
    env.records.set("customer-a", {
      userId: "customer-a",
      consentEnabled: true,
      interests: [interest],
    });

    expect(await env.store.read()).toEqual([interest]);

    env.login("customer-b");
    expect(await env.store.read()).toEqual([]);
    expect(await env.store.status()).toBe(false);
  });

  it("revokes consent by deleting only the current user's record", async () => {
    const env = setup();
    env.records.set("customer-a", {
      userId: "customer-a",
      consentEnabled: true,
      interests: [interest],
    });
    env.records.set("customer-b", {
      userId: "customer-b",
      consentEnabled: true,
      interests: [interest],
    });

    expect(await env.store.setConsent(false)).toBe(true);
    expect(env.records.has("customer-a")).toBe(false);
    expect(env.records.has("customer-b")).toBe(true);
    expect(await env.store.read()).toEqual([]);
  });

  it("enables consent with an empty memory", async () => {
    const env = setup();
    expect(await env.store.setConsent(true)).toBe(true);
    expect(await env.store.status()).toBe(true);
    expect(await env.store.read()).toEqual([]);
  });
});

import {
  createCoachMemoryController,
} from "@/lib/ai-coach/customer-memory-controller";

// R19 D133 customer memory API
describe("R19 D133 memory API authorization", () => {
  const interest = {
    domain: "offers" as const,
    entityId: "verified_offer_123",
    observedAt: "2026-11-21T10:00:00.000Z",
  };

  function setup() {
    let userId: string | null = "customer-a";
    let enabled = false;
    let interests = [] as typeof interest[];

    const controller = createCoachMemoryController({
      async getAuthenticatedUserId() { return userId; },
      async getConsent() { return enabled; },
      async readInterests() { return interests; },
      async setConsent(value) {
        if (!userId) return false;
        enabled = value;
        interests = [];
        return true;
      },
    });

    return {
      controller,
      login(value: string | null) { userId = value; },
      seed() { enabled = true; interests = [interest]; },
    };
  }

  it("rejects guest memory reads", async () => {
    const env = setup();
    env.login(null);

    expect((await env.controller.get()).status).toBe(401);
  });

  it("rejects guest consent mutations", async () => {
    const env = setup();
    env.login(null);

    expect((await env.controller.changeConsent(true)).status).toBe(401);
    expect((await env.controller.changeConsent(false)).status).toBe(401);
  });

  it("requires a real boolean consent value", async () => {
    const env = setup();

    expect((await env.controller.changeConsent("true")).status).toBe(400);
    expect((await env.controller.changeConsent(null)).status).toBe(400);
  });

  it("returns empty interests when consent is disabled", async () => {
    const env = setup();
    const result = await env.controller.get();

    expect(result.status).toBe(200);
    expect(result.body.consentEnabled).toBe(false);
    expect(result.body.interests).toEqual([]);
  });

  it("supports consent, read and revocation", async () => {
    const env = setup();

    expect((await env.controller.changeConsent(true)).status).toBe(200);

    env.seed();
    expect((await env.controller.get()).body.interests).toEqual([interest]);

    expect((await env.controller.changeConsent(false)).status).toBe(200);
    expect((await env.controller.get()).body.interests).toEqual([]);
  });
});

import {
  createCoachOfferMemoryWriter,
} from "@/lib/ai-coach/customer-memory-interest-store";

// R19 D134 atomic offer memory
describe("R19 D134 atomic offer memory", () => {
  const offerId = "verified_offer_123";

  function setup() {
    let identity: string | null = "customer-a";
    let active = true;

    const records = new Map<string, {
      userId: string;
      consentEnabled: boolean;
      interests: {
        domain: "offers";
        entityId: string;
        observedAt: string;
      }[];
    }>();

    records.set("customer-a", {
      userId: "customer-a",
      consentEnabled: true,
      interests: [],
    });

    const writer = createCoachOfferMemoryWriter({
      async getAuthenticatedUserId() {
        return identity;
      },

      async withTransaction(work) {
        return work({
          async offerIsActive() {
            return active;
          },
          async findMemory(userId) {
            return records.get(userId) ?? null;
          },
          async updateIfConsented(userId, interests) {
            const row = records.get(userId);

            if (!row || !row.consentEnabled) return 0;

            records.set(userId, {
              ...row,
              interests: interests.filter(
                (item) => item.domain === "offers"
              ) as typeof row.interests,
            });

            return 1;
          },
        });
      },
    });

    return {
      writer,
      records,
      login(value: string | null) {
        identity = value;
      },
      setOfferActive(value: boolean) {
        active = value;
      },
    };
  }

  it("saves a real catalog reference for a consented owner", async () => {
    const env = setup();

    expect(await env.writer(offerId)).toBe(true);

    expect(
      env.records.get("customer-a")?.interests[0]?.entityId
    ).toBe(offerId);
  });

  it("rejects guests and other accounts", async () => {
    const env = setup();

    env.login(null);
    expect(await env.writer(offerId)).toBe(false);

    env.login("customer-b");
    expect(await env.writer(offerId)).toBe(false);

    expect(env.records.get("customer-a")?.interests).toEqual([]);
  });

  it("rejects unavailable offers and arbitrary text", async () => {
    const env = setup();

    env.setOfferActive(false);
    expect(await env.writer(offerId)).toBe(false);

    env.setOfferActive(true);
    expect(await env.writer("بيانات صحية شخصية")).toBe(false);

    expect(env.records.get("customer-a")?.interests).toEqual([]);
  });

  it("does not save anything after consent revocation", async () => {
    const env = setup();

    env.records.delete("customer-a");

    expect(await env.writer(offerId)).toBe(false);
    expect(env.records.has("customer-a")).toBe(false);
  });

  it("does not recreate a record revoked before the final update", async () => {
    let identity = "customer-a";
    let exists = true;

    const writer = createCoachOfferMemoryWriter({
      async getAuthenticatedUserId() {
        return identity;
      },

      async withTransaction(work) {
        return work({
          async offerIsActive() {
            return true;
          },
          async findMemory(userId) {
            return {
              userId,
              consentEnabled: true,
              interests: [],
            };
          },
          async updateIfConsented() {
            // Simulate consent deletion before the conditional update.
            exists = false;
            return 0;
          },
        });
      },
    });

    expect(await writer(offerId)).toBe(false);
    expect(exists).toBe(false);
    expect(identity).toBe("customer-a");
  });
});
