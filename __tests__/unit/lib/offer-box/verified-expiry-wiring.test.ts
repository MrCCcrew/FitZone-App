import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const cron = readFileSync(
  resolve(process.cwd(), "src/app/api/cron/cancel-pending-orders/route.ts"),
  "utf8",
);
const provider = readFileSync(
  resolve(process.cwd(), "src/lib/payments/providers/paymob.ts"),
  "utf8",
);

describe("R19 strict Offer Box expiry wiring", () => {
  it("loads original persisted provider identity", () => {
    expect(cron).toContain("providerPayload: true");
    expect(cron).toContain(
      "inquireStrictOfferBoxUnpaidOrder({",
    );
  });

  it("does not expire after a single failed or missing inquiry", () => {
    const start = cron.indexOf(
      "const unpaidProven = await inquireStrictOfferBoxUnpaidOrder",
    );
    expect(start).toBeGreaterThan(-1);

    const tail = cron.slice(start);
    const guard = tail.indexOf("if (!unpaidProven)");
    const expiry = tail.indexOf('updatePaymentTransactionStatus(');

    expect(guard).toBeGreaterThan(-1);
    expect(expiry).toBeGreaterThan(guard);
    expect(tail.slice(guard, expiry)).toContain("continue;");
  });

  it("requires a fresh Order and delegates to the strict proof", () => {
    const start = provider.indexOf(
      "export async function inquireStrictOfferBoxUnpaidOrder",
    );
    expect(start).toBeGreaterThan(-1);

    const block = provider.slice(
      start,
      provider.indexOf(
        "export async function inquirePaymobUnpaidOrder",
        start,
      ),
    );

    expect(block).toContain("/api/ecommerce/orders/");
    expect(block).toContain("assessStrictOfferBoxUnpaidOrder(");
    expect(block).toContain("if (!response.ok) return false");
  });
});