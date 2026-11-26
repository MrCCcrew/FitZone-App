import { describe, expect, it, vi } from "vitest";

// This policy test must never initialize a database client.
vi.mock("@/lib/db", () => ({ db: {} }));
import {
  invoiceDeliveryKey,
  invoiceRetryDelayMs,
} from "@/lib/invoice-email-outbox";

describe("invoice outbox policy", () => {
  it("produces a stable idempotency key", () => {
    expect(invoiceDeliveryKey("store", "order-1", "A@EXAMPLE.COM"))
      .toBe(invoiceDeliveryKey("store", "order-1", "a@example.com"));
  });

  it("separates different invoices and invoice kinds", () => {
    const first = invoiceDeliveryKey("store", "order-1", "a@example.com");
    expect(first).not.toBe(
      invoiceDeliveryKey("store", "order-2", "a@example.com"),
    );
    expect(first).not.toBe(
      invoiceDeliveryKey("membership", "order-1", "a@example.com"),
    );
  });

  it("rejects missing identity", () => {
    expect(() => invoiceDeliveryKey("store", "", "a@example.com"))
      .toThrow("INVOICE_OUTBOX_INVALID_IDENTITY");
  });

  it("applies bounded exponential retry delay", () => {
    expect(invoiceRetryDelayMs(1)).toBe(60_000);
    expect(invoiceRetryDelayMs(2)).toBe(120_000);
    expect(invoiceRetryDelayMs(3)).toBe(240_000);
    expect(invoiceRetryDelayMs(100)).toBe(3_600_000);
  });
});