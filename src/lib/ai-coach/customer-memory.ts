/**
 * FitZone R19 customer-interest memory foundation.
 *
 * Stores references to catalog items only.
 * Does not store conversation text, health records, or account balances.
 *
 * This helper is NOT a database authorization boundary.
 * All future queries must be scoped to a verified authenticated userId.
 */

export const COACH_MEMORY_DOMAINS = [
  "offers",
  "classes",
  "memberships",
  "packages",
  "products",
] as const;

export type CoachMemoryDomain =
  (typeof COACH_MEMORY_DOMAINS)[number];

export type CoachMemoryInterest = {
  domain: CoachMemoryDomain;
  entityId: string;
  observedAt: string;
};

export type CoachCustomerMemoryRecord = {
  userId: string;
  consentEnabled: boolean;
  interests: CoachMemoryInterest[];
};

const MAX_INTERESTS = 12;

function isDomain(value: unknown): value is CoachMemoryDomain {
  return typeof value === "string" &&
    (COACH_MEMORY_DOMAINS as readonly string[]).includes(value);
}

function isSafeCatalogId(value: unknown): value is string {
  return typeof value === "string" &&
    /^[A-Za-z0-9_-]{8,128}$/.test(value);
}

export function readConsentedCoachMemory(
  record: CoachCustomerMemoryRecord | null | undefined,
  authenticatedUserId: string | null | undefined,
): CoachMemoryInterest[] {
  if (
    !authenticatedUserId ||
    !record ||
    !record.consentEnabled ||
    record.userId !== authenticatedUserId
  ) {
    return [];
  }

  if (!Array.isArray(record.interests)) return [];

  return record.interests
    .filter((item) =>
      item != null &&
      isDomain(item.domain) &&
      isSafeCatalogId(item.entityId) &&
      typeof item.observedAt === "string" &&
      Number.isFinite(Date.parse(item.observedAt))
    )
    .slice(0, MAX_INTERESTS)
    .map((item) => ({
      domain: item.domain,
      entityId: item.entityId,
      observedAt: item.observedAt,
    }));
}

/**
 * The calling code must verify that the catalog item exists and is visible.
 * Never pass raw customer messages as catalog IDs.
 */
export function makeCoachMemoryInterest(
  domain: unknown,
  verifiedCatalogId: unknown,
  observedAt: Date,
): CoachMemoryInterest | null {
  if (
    !isDomain(domain) ||
    !isSafeCatalogId(verifiedCatalogId) ||
    !Number.isFinite(observedAt.getTime())
  ) {
    return null;
  }

  return {
    domain,
    entityId: verifiedCatalogId,
    observedAt: observedAt.toISOString(),
  };
}

// R19 D130 memory lifecycle.
// A caller must obtain authenticatedUserId from the server session.
// These pure functions do not themselves grant API or database access.
export function updateCoachMemoryConsent(
  record: CoachCustomerMemoryRecord,
  authenticatedUserId: string | null,
  enabled: boolean,
): CoachCustomerMemoryRecord | null {
  if (!authenticatedUserId || record.userId !== authenticatedUserId) {
    return null;
  }

  return {
    ...record,
    consentEnabled: enabled === true,
    interests: enabled === true
      ? (record.consentEnabled
          ? readConsentedCoachMemory(record, authenticatedUserId)
          : [])
      : [],
  };
}

/**
 * The caller must verify catalog visibility independently before saving.
 * Only explicitly consented catalog references may be remembered.
 */
export function rememberCoachCatalogInterest(
  record: CoachCustomerMemoryRecord,
  authenticatedUserId: string | null,
  interest: CoachMemoryInterest,
): CoachCustomerMemoryRecord | null {
  if (
    !authenticatedUserId ||
    record.userId !== authenticatedUserId ||
    !record.consentEnabled
  ) {
    return null;
  }

  const validated = makeCoachMemoryInterest(
    interest?.domain,
    interest?.entityId,
    new Date(interest?.observedAt ?? ""),
  );

  if (!validated) return null;

  const previous = readConsentedCoachMemory(
    record,
    authenticatedUserId,
  ).filter((item) =>
    !(item.domain === validated.domain &&
      item.entityId === validated.entityId)
  );

  return {
    ...record,
    interests: [validated, ...previous].slice(0, MAX_INTERESTS),
  };
}
