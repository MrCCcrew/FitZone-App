import {
  afterAll, beforeAll, beforeEach, describe, expect, it, vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  findOrders: vi.fn(),
  countPayments: vi.fn(),
  findPayments: vi.fn(),
  findPayment: vi.fn(),
  findPurchase: vi.fn(),
  updateStatus: vi.fn(),
  inquire: vi.fn(),
  strictUnpaid: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    order: { findMany: mocks.findOrders },
    paymentTransaction: {
      count: mocks.countPayments,
      findMany: mocks.findPayments,
      findUnique: mocks.findPayment,
    },
    offerBoxPurchase: {
      findFirst: mocks.findPurchase,
    },
  },
}));

vi.mock("@/lib/app-session", () => ({
  getCurrentAppUser: mocks.getUser,
}));

vi.mock("@/lib/payments/service", () => ({
  updatePaymentTransactionStatus: mocks.updateStatus,
}));

vi.mock("@/lib/payments/providers/paymob", () => ({
  inquirePaymobTransactionByMerchantReference: mocks.inquire,
  inquireStrictOfferBoxUnpaidOrder: mocks.strictUnpaid,
}));

import {
  GET as cronGet,
} from "@/app/api/cron/cancel-pending-orders/route";

import {
  GET as pendingGet,
} from "@/app/api/offer-box/pending/route";

const original = {
  cron: process.env.CRON_SECRET,
  app: process.env.APP_ENV,
  disabled: process.env.FITZONE_DISABLE_BACKGROUND_JOBS,
};

const expiredDate = new Date("2020-01-01T00:00:00.000Z");

const inquiryNotFound = {
  found: false,
  status: "pending",
  merchantOrderId: "d335-payment",
  paymobTransactionId: null,
  amountCents: null,
  currency: null,
  pending: null,
  success: null,
};

let paymentStatus = "pending";
let purchaseStatus = "pending_payment";
let reserved = 1;

function payment() {
  return {
    id: "d335-payment",
    userId: "d335-user",
    purpose: "offer_box",
    provider: "paymob",
    status: paymentStatus,
    expiresAt: expiredDate,
    amount: 100,
    currency: "EGP",
    externalReference: null,
    providerPayload: JSON.stringify({
      intentionOrderId: "123456",
      checkoutUrl: "https://example.com/checkout",
    }),
    checkoutUrl: "https://example.com/checkout",
  };
}

function purchase() {
  if (purchaseStatus !== "pending_payment") return null;

  return {
    id: "d335-purchase",
    userId: "d335-user",
    offerId: "d335-offer",
    status: purchaseStatus,
    holdExpiresAt: expiredDate,
    paymentTransactionId: "d335-payment",
  };
}

async function pendingStatus() {
  const response = await pendingGet(new Request(
    "http://localhost/api/offer-box/pending?offerId=d335-offer",
  ));
  expect(response.status).toBe(200);
  return (await response.json()) as { status: string };
}

async function runCron() {
  const response = await cronGet(new Request(
    "http://localhost/api/cron/cancel-pending-orders",
    { headers: { "x-cron-secret": "d335-test-secret" } },
  ));
  expect(response.status).toBe(200);
}

describe("R19 Offer Box expired retry lifecycle", () => {
  beforeAll(() => {
    process.env.CRON_SECRET = "d335-test-secret";
    process.env.APP_ENV = "test";
    delete process.env.FITZONE_DISABLE_BACKGROUND_JOBS;
  });

  beforeEach(() => {
    vi.resetAllMocks();

    paymentStatus = "pending";
    purchaseStatus = "pending_payment";
    reserved = 1;

    mocks.getUser.mockResolvedValue({ id: "d335-user" });
    mocks.findOrders.mockResolvedValue([]);
    mocks.countPayments.mockImplementation(async () =>
      paymentStatus === "pending" ? 1 : 0
    );
    mocks.findPayments.mockImplementation(async () =>
      paymentStatus === "pending"
        ? [{ id: "d335-payment", status: paymentStatus, expiresAt: expiredDate }]
        : []
    );
    mocks.findPayment.mockImplementation(async () => payment());
    mocks.findPurchase.mockImplementation(async () => purchase());
    mocks.inquire.mockResolvedValue(inquiryNotFound);

    // Simulate the canonical atomic settlement already verified by
    // the real isolated-MySQL integration tests in D334.
    mocks.updateStatus.mockImplementation(async (
      id: string, status: string,
    ) => {
      if (id !== "d335-payment") throw new Error("UNKNOWN_PAYMENT");

      if (status === "expired") {
        if (paymentStatus === "paid") return { status: "paid" };
        if (paymentStatus === "pending") {
          paymentStatus = "expired";
          purchaseStatus = "cancelled";
          reserved--;
        }
      }

      return { id, status: paymentStatus };
    });
  });

  afterAll(() => {
    for (const [name, value] of [
      ["CRON_SECRET", original.cron],
      ["APP_ENV", original.app],
      ["FITZONE_DISABLE_BACKGROUND_JOBS", original.disabled],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("unblocks pending lookup only after strict unpaid settlement", async () => {
    expect((await pendingStatus()).status).toBe("not_payable");

    mocks.strictUnpaid.mockResolvedValue(true);
    await runCron();

    expect(paymentStatus).toBe("expired");
    expect(purchaseStatus).toBe("cancelled");
    expect(reserved).toBe(0);
    expect((await pendingStatus()).status).toBe("none");
    expect(mocks.updateStatus).toHaveBeenCalledExactlyOnceWith(
      "d335-payment", "expired",
    );

    await runCron();
    expect(reserved).toBe(0);
    expect(mocks.updateStatus).toHaveBeenCalledTimes(1);
  });

  it("keeps purchase blocked without complete negative proof", async () => {
    mocks.strictUnpaid.mockResolvedValue(false);

    await runCron();

    expect((await pendingStatus()).status).toBe("not_payable");
    expect(purchaseStatus).toBe("pending_payment");
    expect(reserved).toBe(1);
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });

  it("keeps provider-pending attempts protected", async () => {
    mocks.inquire.mockResolvedValue({
      ...inquiryNotFound,
      found: true,
      status: "pending",
      pending: true,
      success: false,
      paymobTransactionId: "999",
      amountCents: 10000,
      currency: "EGP",
    });

    await runCron();

    expect((await pendingStatus()).status).toBe("not_payable");
    expect(mocks.strictUnpaid).not.toHaveBeenCalled();
    expect(mocks.updateStatus).not.toHaveBeenCalled();
    expect(reserved).toBe(1);
  });

  it("does not cancel or release a locally paid purchase", async () => {
    paymentStatus = "paid";

    expect((await pendingStatus()).status).toBe("awaiting_confirmation");

    await runCron();

    expect(reserved).toBe(1);
    expect(purchaseStatus).toBe("pending_payment");
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });
});