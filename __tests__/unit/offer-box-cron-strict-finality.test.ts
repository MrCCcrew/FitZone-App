import {
  afterAll, beforeAll, beforeEach, describe, expect, it, vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  findOrders: vi.fn(),
  countPayments: vi.fn(),
  findPayments: vi.fn(),
  findPayment: vi.fn(),
  inquire: vi.fn(),
  strictUnpaid: vi.fn(),
  updateStatus: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    order: { findMany: mocks.findOrders },
    paymentTransaction: {
      count: mocks.countPayments,
      findMany: mocks.findPayments,
      findUnique: mocks.findPayment,
    },
  },
}));

vi.mock("@/lib/payments/service", () => ({
  updatePaymentTransactionStatus: mocks.updateStatus,
}));

vi.mock("@/lib/payments/providers/paymob", () => ({
  inquirePaymobTransactionByMerchantReference: mocks.inquire,
  inquireStrictOfferBoxUnpaidOrder: mocks.strictUnpaid,
}));

import { GET } from "@/app/api/cron/cancel-pending-orders/route";

const original = {
  cron: process.env.CRON_SECRET,
  appEnv: process.env.APP_ENV,
  disabled: process.env.FITZONE_DISABLE_BACKGROUND_JOBS,
};

const payment = {
  id: "offer-payment-expired-1",
  provider: "paymob",
  purpose: "offer_box",
  status: "pending",
  expiresAt: new Date("2020-01-01T00:00:00.000Z"),
  amount: 100,
  currency: "EGP",
  externalReference: null,
  providerPayload: JSON.stringify({
    intentionOrderId: "123456",
  }),
};

async function runCron() {
  const response = await GET(new Request(
    "http://localhost/api/cron/cancel-pending-orders",
    { headers: { "x-cron-secret": "d330-local-only" } },
  ));
  return response;
}

describe("R19 Offer Box expiry requires strict provider finality", () => {
  beforeAll(() => {
    process.env.CRON_SECRET = "d330-local-only";
    process.env.APP_ENV = "test";
    delete process.env.FITZONE_DISABLE_BACKGROUND_JOBS;
  });

  beforeEach(() => {
    vi.resetAllMocks();

    mocks.findOrders.mockResolvedValue([]);
    mocks.countPayments.mockResolvedValue(1);
    mocks.findPayments.mockResolvedValue([{
      id: payment.id,
      status: payment.status,
      expiresAt: payment.expiresAt,
    }]);
    mocks.findPayment.mockResolvedValue({ ...payment });
    mocks.updateStatus.mockResolvedValue({
      id: payment.id,
      status: "expired",
    });
    mocks.inquire.mockResolvedValue({
      found: false,
      status: "pending",
      merchantOrderId: payment.id,
      paymobTransactionId: null,
      amountCents: null,
      currency: null,
      pending: null,
      success: null,
    });
  });

  afterAll(() => {
    if (original.cron === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = original.cron;
    }

    if (original.appEnv === undefined) {
      delete process.env.APP_ENV;
    } else {
      process.env.APP_ENV = original.appEnv;
    }

    if (original.disabled === undefined) {
      delete process.env.FITZONE_DISABLE_BACKGROUND_JOBS;
    } else {
      process.env.FITZONE_DISABLE_BACKGROUND_JOBS = original.disabled;
    }
  });

  it("does not expire after inquiry 404 without full unpaid proof", async () => {
    mocks.strictUnpaid.mockResolvedValue(false);

    const response = await runCron();

    expect(response.status).toBe(200);
    expect(mocks.strictUnpaid).toHaveBeenCalledOnce();
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });

  it("expires only when strict negative finality is confirmed", async () => {
    mocks.strictUnpaid.mockResolvedValue(true);

    const response = await runCron();

    expect(response.status).toBe(200);
    expect(mocks.strictUnpaid).toHaveBeenCalledWith({
      paymentId: payment.id,
      providerPayload: payment.providerPayload,
      amount: payment.amount,
      currency: payment.currency,
    });
    expect(mocks.updateStatus).toHaveBeenCalledExactlyOnceWith(
      payment.id,
      "expired",
    );
  });

  it("preserves a provider-pending transaction", async () => {
    mocks.inquire.mockResolvedValue({
      found: true,
      status: "pending",
      merchantOrderId: payment.id,
      paymobTransactionId: "98765",
      amountCents: 10000,
      currency: "EGP",
      pending: true,
      success: false,
    });

    const response = await runCron();

    expect(response.status).toBe(200);
    expect(mocks.strictUnpaid).not.toHaveBeenCalled();
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });

  it("fails closed if the strict inquiry throws", async () => {
    mocks.strictUnpaid.mockRejectedValue(
      new Error("PAYMOB_UNAVAILABLE"),
    );

    const response = await runCron();

    expect(response.status).toBe(200);
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });
});