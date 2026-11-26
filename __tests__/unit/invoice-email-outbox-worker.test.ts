import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  executeRaw: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    $queryRaw: mocks.queryRaw,
    $executeRaw: mocks.executeRaw,
  },
}));

import {
  enqueueInvoiceEmail,
  claimDueInvoiceEmails,
  markInvoiceEmailSent,
  markInvoiceEmailFailed,
  processInvoiceEmailBatch,
} from "@/lib/invoice-email-outbox";

const job = {
  id: "job-1",
  deliveryKey: "delivery-key",
  kind: "store",
  entityId: "order-1",
  recipientEmail: "customer@example.com",
  status: "processing",
  attempts: 2,
  nextAttemptAt: new Date("2026-11-19T00:00:00Z"),
  lockedUntil: new Date("2099-01-01T00:00:00Z"),
  sentAt: null,
};

describe("invoice outbox worker regression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enqueues with an idempotent insert contract", async () => {
    mocks.executeRaw.mockResolvedValueOnce(1);

    await enqueueInvoiceEmail({
      kind: "store",
      entityId: "order-1",
      recipientEmail: "CUSTOMER@example.com",
    });

    expect(mocks.executeRaw).toHaveBeenCalledTimes(1);

    const [sql, ...values] = mocks.executeRaw.mock.calls[0];
    const statement = sql.join(" ");

    expect(statement).toContain("ON DUPLICATE KEY UPDATE");
    expect(statement).toContain("deliveryKey");
    expect(values).toContain("customer@example.com");
  });

  it("only returns jobs successfully claimed by compare-and-swap", async () => {
    mocks.queryRaw
      .mockResolvedValueOnce([{ id: "job-1" }, { id: "job-2" }])
      .mockResolvedValueOnce([job]);

    mocks.executeRaw
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);

    const claimed = await claimDueInvoiceEmails(2);

    expect(claimed).toHaveLength(1);
    expect(claimed[0].id).toBe("job-1");
    expect(mocks.executeRaw).toHaveBeenCalledTimes(2);

    const [sql] = mocks.executeRaw.mock.calls[0];
    const statement = sql.join(" ");

    expect(statement).toContain("UPDATE InvoiceEmailOutbox");
    expect(statement).toContain("attempts = attempts + 1");
    expect(statement).toContain("lockedUntil");
  });

  it("rejects stale completion using the attempt fencing condition", async () => {
    mocks.executeRaw.mockResolvedValueOnce(0);

    const updated = await markInvoiceEmailSent(job);

    expect(updated).toBe(false);

    const [sql, ...values] = mocks.executeRaw.mock.calls[0];
    const statement = sql.join(" ");

    expect(statement).toContain("attempts =");
    expect(statement).toContain("lockedUntil >=");
    expect(values).toContain(job.attempts);
  });

  it("records retry state without repeating payment settlement", async () => {
    mocks.executeRaw.mockResolvedValueOnce(1);

    const updated = await markInvoiceEmailFailed(
      job,
      new Error("SMTP_TEMPORARY_FAILURE"),
    );

    expect(updated).toBe(true);

    const [sql, ...values] = mocks.executeRaw.mock.calls[0];
    const statement = sql.join(" ");

    expect(statement).toContain("nextAttemptAt");
    expect(statement).toContain("lockedUntil = NULL");
    expect(values).toContain("retry");
    expect(values).toContain("SMTP_TEMPORARY_FAILURE");
  });

  it("stops retrying when the attempt limit is reached", async () => {
    mocks.executeRaw.mockResolvedValueOnce(1);

    await markInvoiceEmailFailed(
      { ...job, attempts: 8 },
      "RETRY_LIMIT",
    );

    const values = mocks.executeRaw.mock.calls[0].slice(1);

    expect(values).toContain("failed");
  });

  it("reports failed delivery without marking it sent", async () => {
    mocks.queryRaw
      .mockResolvedValueOnce([{ id: "job-1" }])
      .mockResolvedValueOnce([job]);

    mocks.executeRaw
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);

    const sender = vi.fn().mockRejectedValue(
      new Error("SMTP_UNAVAILABLE"),
    );

    const result = await processInvoiceEmailBatch(sender, 1);

    expect(result).toEqual({
      claimed: 1,
      sent: 0,
      failed: 1,
    });

    expect(sender).toHaveBeenCalledTimes(1);
    expect(mocks.executeRaw).toHaveBeenCalledTimes(2);
  });
});