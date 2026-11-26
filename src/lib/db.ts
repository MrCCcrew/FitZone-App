import { PrismaClient } from "@prisma/client";
import { getAuditActor } from "@/lib/audit-context";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function getConnectionLimit() {
  const raw = Number(
    process.env.DB_CONNECTION_LIMIT ??
      process.env.PRISMA_CONNECTION_LIMIT ??
      "",
  );
  if (Number.isFinite(raw) && raw > 0) {
    return Math.min(Math.max(Math.floor(raw), 1), 10);
  }

  return process.env.NODE_ENV === "production" ? 5 : 2;
}

function normalizeDatabaseUrl(value: string) {
  let trimmed = value.trim();

  const prefixMatch = trimmed.match(/^DATABASE_URL\s*=\s*(.+)$/i);
  if (prefixMatch) {
    trimmed = prefixMatch[1].trim();
  }

  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function getDatabaseUrl() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured");
  }

  const url = new URL(normalizeDatabaseUrl(databaseUrl));
  const database = url.pathname.replace(/^\//, "");

  /*
   * ENVIRONMENT DATABASE SAFETY
   *
   * The source code is intentionally identical in Staging and Production.
   * Environment variables decide which database is allowed:
   *
   * - APP_ENV=staging  => fitzone_staging only
   * - NODE_ENV=production (and not staging) => fitzone_prod only
   *
   * This prevents an accidental deployment/config mix from connecting one
   * environment to the other environment's database.
   */
  const r13Requested =
    process.env.FITZONE_R13_ISOLATED_INTEGRATION === "1";

  if (
    r13Requested &&
    (process.env.APP_ENV !== "test" || process.env.NODE_ENV !== "test")
  ) {
    throw new Error("[TEST_SAFETY] R13 mode requires test environment");
  }

  // Dedicated R19 integration mode must never run in staging/production
  // or alongside either historical isolated-integration mode.
  if (
    process.env.FITZONE_R19_OFFERBOX_ISOLATED_INTEGRATION === "1" &&
    (
      process.env.APP_ENV !== "test" ||
      process.env.NODE_ENV !== "test" ||
      r13Requested ||
      process.env.FITZONE_R19_B59_ISOLATED_INTEGRATION === "1"
    )
  ) {
    throw new Error(
      "[TEST_SAFETY] R19 Offer Box requires exclusive test mode",
    );
  }
  const r19GateRequested =
    process.env.FITZONE_R19_GATE_INTEGRATION === "1";

  if (
    r19GateRequested &&
    (
      process.env.APP_ENV !== "test" ||
      process.env.NODE_ENV !== "test" ||
      r13Requested ||
      process.env.FITZONE_R19_B59_ISOLATED_INTEGRATION === "1" ||
      process.env.FITZONE_R19_OFFERBOX_ISOLATED_INTEGRATION === "1"
    )
  ) {
    throw new Error("[TEST_SAFETY] R19 gate requires exclusive test mode");
  }

  if (process.env.APP_ENV === "test") {
    const allowedTestDatabase = r13Requested
      ? (
          process.env.NODE_ENV === "test" &&
          url.protocol === "mysql:" &&
          url.hostname === "127.0.0.1" &&
          url.port === "3306" &&
          database === "fitzone_final_release_r13_test" &&
          decodeURIComponent(url.username) === "fitzone_r13_user"
        )
      : (
          database === "fitzone_test" &&
          url.hostname === "127.0.0.1" &&
          decodeURIComponent(url.username) === "fitzone_test_user"
        );

    const allowedR19B59 =
      process.env.FITZONE_R19_B59_ISOLATED_INTEGRATION === "1" &&
      process.env.NODE_ENV === "test" &&
      url.protocol === "mysql:" &&
      url.hostname === "127.0.0.1" &&
      url.port === "3306" &&
      database === "fitzone_r19_b59_gate_20261116223306" &&
      decodeURIComponent(url.username) === "fitzone_b59_1917d4fa";

    /*
     * Dedicated R19 Offer Box integration database.
     * This test mode is fail-closed and never authorizes another schema.
     */
    const r19OfferBoxRequested =
      process.env.FITZONE_R19_OFFERBOX_ISOLATED_INTEGRATION === "1";

    const allowedR19OfferBox =
      r19OfferBoxRequested &&
      !r13Requested &&
      process.env.FITZONE_R19_B59_ISOLATED_INTEGRATION !== "1" &&
      process.env.APP_ENV === "test" &&
      process.env.NODE_ENV === "test" &&
      url.protocol === "mysql:" &&
      url.hostname === "127.0.0.1" &&
      url.port === "3306" &&
      database === "fitzone_r19_offerbox_isolated_test" &&
      decodeURIComponent(url.username) ===
        "fitzone_r19_offerbox_user" &&
      Boolean(url.password) &&
      Boolean(process.env.DIRECT_URL) &&
      Boolean(process.env.TEST_DATABASE_URL) &&
      normalizeDatabaseUrl(process.env.DIRECT_URL!) ===
        normalizeDatabaseUrl(databaseUrl) &&
      normalizeDatabaseUrl(process.env.TEST_DATABASE_URL!) ===
        normalizeDatabaseUrl(databaseUrl);

    const allowedR19Gate =
      r19GateRequested &&
      !r13Requested &&
      process.env.FITZONE_R19_B59_ISOLATED_INTEGRATION !== "1" &&
      !r19OfferBoxRequested &&
      process.env.APP_ENV === "test" &&
      process.env.NODE_ENV === "test" &&
      url.protocol === "mysql:" &&
      url.hostname === "127.0.0.1" &&
      url.port === "13306" &&
      database === "fitzone_r19_gate_test" &&
      decodeURIComponent(url.username) === "fitzone_r19_gate_user" &&
      Boolean(url.password) &&
      Boolean(process.env.DIRECT_URL) &&
      Boolean(process.env.TEST_DATABASE_URL) &&
      normalizeDatabaseUrl(process.env.DIRECT_URL!) ===
        normalizeDatabaseUrl(databaseUrl) &&
      normalizeDatabaseUrl(process.env.TEST_DATABASE_URL!) ===
        normalizeDatabaseUrl(databaseUrl);

    if (r19GateRequested && !allowedR19Gate) {
      throw new Error("[TEST_SAFETY] R19 gate database identity rejected");
    }

    // Explicit R19 mode must never fall back to R13 or legacy test access.
    if (r19OfferBoxRequested && !allowedR19OfferBox) {
      throw new Error(
        "[TEST_SAFETY] R19 Offer Box database identity rejected",
      );
    }

    if (
      !allowedTestDatabase &&
      !allowedR19B59 &&
      !allowedR19OfferBox && !allowedR19Gate
    ) {
      throw new Error(
        "[TEST_SAFETY] Refusing database connection outside the selected test database",
      );
    }
  } else if (process.env.APP_ENV === "staging") {
    if (database !== "fitzone_staging") {
      throw new Error(
        `[STAGING_SAFETY] Refusing database connection to "${database}". Expected "fitzone_staging".`,
      );
    }
  } else if (process.env.NODE_ENV === "production") {
    if (database !== "fitzone_prod") {
      throw new Error(
        `[PRODUCTION_SAFETY] Refusing database connection to "${database}". Expected "fitzone_prod".`,
      );
    }
  }

  url.searchParams.set("connection_limit", String(getConnectionLimit()));

  if (!url.searchParams.has("connect_timeout")) {
    url.searchParams.set("connect_timeout", "5");
  }

  return url.toString();
}

const basePrisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: getDatabaseUrl(),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

globalForPrisma.prisma = basePrisma;

const AUDITABLE_OPERATIONS = new Set([
  "create",
  "update",
  "delete",
  "upsert",
  "createMany",
  "updateMany",
  "deleteMany",
]);

function normalizeAuditValue(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (value == null) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object") return value;

  if (seen.has(value as object)) return "[Circular]";
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) => normalizeAuditValue(item, seen));
  }

  const protoName = Object.getPrototypeOf(value)?.constructor?.name ?? "";
  if (
    protoName === "Decimal" &&
    "toString" in (value as Record<string, unknown>)
  ) {
    return String(value);
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    output[key] = normalizeAuditValue(entry, seen);
  }
  return output;
}

function serializeAuditDetails(payload: Record<string, unknown>) {
  const normalized = normalizeAuditValue(payload);
  const json = JSON.stringify(normalized);
  if (!json) return null;

  const MAX_LENGTH = 50000;
  if (json.length <= MAX_LENGTH) return json;

  return JSON.stringify({
    truncated: true,
    maxLength: MAX_LENGTH,
    preview: json.slice(0, MAX_LENGTH),
  });
}

export const db = basePrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const result = await query(args);

        if (
          !model ||
          model === "AuditLog" ||
          !AUDITABLE_OPERATIONS.has(operation)
        ) {
          return result;
        }

        const actor = getAuditActor();
        if (!actor) return result;

        try {
          const targetId =
            typeof result === "object" && result !== null && "id" in result
              ? String((result as { id?: string | number }).id ?? "")
              : args &&
                  typeof args === "object" &&
                  "where" in args &&
                  (args as { where?: { id?: string | number } }).where?.id !=
                    null
                ? String(
                    (args as { where?: { id?: string | number } }).where?.id,
                  )
                : null;

          await basePrisma.auditLog.create({
            data: {
              actorUserId: actor.userId ?? null,
              actorName: actor.name ?? null,
              actorEmail: actor.email ?? null,
              actorRole: actor.role ?? null,
              action: operation,
              targetType: model,
              targetId,
              details: serializeAuditDetails({
                args,
                result,
              }),
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
          });
        } catch (error) {
          console.error("[AUDIT_LOG_WRITE_FAILED]", error);
        }

        return result;
      },
    },
  },
});

/**
 * Prisma extension transaction typing bridge.
 *
 * Runtime note:
 * interactive transaction callbacks from the extended `db` client expose the
 * normal Prisma transaction API, but Prisma's generated TypeScript types for
 * extended clients are not structurally assignable to Prisma.TransactionClient.
 *
 * Keep that generated-type incompatibility isolated HERE rather than spreading
 * casts across business services.
 */
export function asDbTransactionClient(
  tx: unknown,
): import("@prisma/client").Prisma.TransactionClient {
  return tx as import("@prisma/client").Prisma.TransactionClient;
}
