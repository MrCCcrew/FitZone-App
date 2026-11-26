import { createHash, randomUUID } from "node:crypto";
import { db } from "@/lib/db";

export type InvoiceEmailKind = "membership" | "store";

export type InvoiceEmailJob = {
  id: string;
  deliveryKey: string;
  kind: string;
  entityId: string;
  recipientEmail: string;
  status: string;
  attempts: number;
  nextAttemptAt: Date;
  lockedUntil: Date | null;
  sentAt: Date | null;
};

export function invoiceDeliveryKey(
  kind: InvoiceEmailKind,
  entityId: string,
  recipientEmail: string,
): string {
  if (!entityId.trim() || !recipientEmail.trim()) {
    throw new Error("INVOICE_OUTBOX_INVALID_IDENTITY");
  }

  return createHash("sha256")
    .update(JSON.stringify([
      kind,
      entityId,
      recipientEmail.trim().toLowerCase(),
    ]))
    .digest("hex");
}

export function invoiceRetryDelayMs(attempts: number): number {
  const exponent = Math.max(0, Math.min(attempts - 1, 6));
  return Math.min(60 * 60_000, 60_000 * 2 ** exponent);
}

export async function enqueueInvoiceEmail(input: {
  kind: InvoiceEmailKind;
  entityId: string;
  recipientEmail: string;
}): Promise<void> {
  const email = input.recipientEmail.trim().toLowerCase();
  const key = invoiceDeliveryKey(input.kind, input.entityId, email);
  const now = new Date();

  // Atomic and idempotent: a duplicate payment callback cannot
  // reset an already-sent job or create another job with this key.
  await db.$executeRaw`
    INSERT INTO InvoiceEmailOutbox (
      id, deliveryKey, kind, entityId, recipientEmail,
      status, attempts, nextAttemptAt, lockedUntil,
      sentAt, lastError, createdAt, updatedAt
    )
    VALUES (
      ${randomUUID()}, ${key}, ${input.kind}, ${input.entityId},
      ${email}, 'pending', 0, ${now}, NULL,
      NULL, NULL, ${now}, ${now}
    )
    ON DUPLICATE KEY UPDATE deliveryKey = deliveryKey
  `;
}

export async function claimDueInvoiceEmails(
  limit = 10,
): Promise<InvoiceEmailJob[]> {
  const batchSize = Math.max(1, Math.min(20, Math.trunc(limit)));
  const now = new Date();

  const candidates = await db.$queryRaw<Pick<InvoiceEmailJob, "id">[]>`
    SELECT id
    FROM InvoiceEmailOutbox
    WHERE nextAttemptAt <= ${now}
      AND (
        status IN ('pending', 'retry')
        OR (status = 'processing' AND lockedUntil < ${now})
      )
    ORDER BY nextAttemptAt ASC, createdAt ASC
    LIMIT ${batchSize}
  `;

  const claimed: InvoiceEmailJob[] = [];

  for (const candidate of candidates) {
    const claimTime = new Date();
    const leaseUntil = new Date(claimTime.getTime() + 120_000);

    // Atomic compare-and-swap. Only one worker wins this update.
    const updated = await db.$executeRaw`
      UPDATE InvoiceEmailOutbox
      SET status = 'processing',
          attempts = attempts + 1,
          lockedUntil = ${leaseUntil},
          updatedAt = ${claimTime}
      WHERE id = ${candidate.id}
        AND nextAttemptAt <= ${claimTime}
        AND (
          status IN ('pending', 'retry')
          OR (status = 'processing' AND lockedUntil < ${claimTime})
        )
    `;

    if (updated !== 1) continue;

    const rows = await db.$queryRaw<InvoiceEmailJob[]>`
      SELECT id, deliveryKey, kind, entityId, recipientEmail,
             status, attempts, nextAttemptAt, lockedUntil, sentAt
      FROM InvoiceEmailOutbox
      WHERE id = ${candidate.id}
    `;

    if (rows[0] && rows[0].status === "processing") {
      claimed.push(rows[0]);
    }
  }

  return claimed;
}

export async function markInvoiceEmailSent(
  job: InvoiceEmailJob,
): Promise<boolean> {
  const now = new Date();

  // attempts acts as a fencing token:
  // an expired worker cannot finalize a newer worker's claim.
  const updated = await db.$executeRaw`
    UPDATE InvoiceEmailOutbox
    SET status = 'sent',
        sentAt = ${now},
        lockedUntil = NULL,
        lastError = NULL,
        updatedAt = ${now}
    WHERE id = ${job.id}
      AND status = 'processing'
      AND attempts = ${job.attempts}
      AND lockedUntil >= ${now}
  `;

  return updated === 1;
}

export async function markInvoiceEmailFailed(
  job: InvoiceEmailJob,
  error: unknown,
): Promise<boolean> {
  const now = new Date();
  const retryable = job.attempts < 8;
  const nextAttempt = new Date(
    now.getTime() + invoiceRetryDelayMs(job.attempts),
  );
  const message = String(
    error instanceof Error ? error.message : error,
  ).slice(0, 1500);

  const updated = await db.$executeRaw`
    UPDATE InvoiceEmailOutbox
    SET status = ${retryable ? "retry" : "failed"},
        nextAttemptAt = ${nextAttempt},
        lockedUntil = NULL,
        lastError = ${message},
        updatedAt = ${now}
    WHERE id = ${job.id}
      AND status = 'processing'
      AND attempts = ${job.attempts}
      AND lockedUntil >= ${now}
  `;

  return updated === 1;
}

// Transport-independent worker core. The sender must throw on failure
// and must not return until the SMTP operation finishes.
export async function processInvoiceEmailBatch(
  sender: (job: InvoiceEmailJob) => Promise<boolean>,
  limit = 10,
): Promise<{ claimed: number; sent: number; failed: number }> {
  const jobs = await claimDueInvoiceEmails(limit);
  let sent = 0;
  let failed = 0;

  for (const job of jobs) {
    try {
      const accepted = await sender(job);
      if (!accepted) throw new Error("INVOICE_EMAIL_NOT_ACCEPTED");

      if (await markInvoiceEmailSent(job)) sent++;
    } catch (error) {
      failed++;
      await markInvoiceEmailFailed(job, error);
    }
  }

  return { claimed: jobs.length, sent, failed };
}