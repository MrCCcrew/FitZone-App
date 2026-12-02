import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/store-gift-campaign-settings", () => ({ getStoreCampaignSettings: vi.fn() }));
vi.mock("@/lib/store-gift-reward-service", () => ({ settleStoreGiftClaimAtomic: vi.fn() }));
import { storeGiftOrderOutcome } from "@/lib/store-gift-claim-settlement";

describe("store gift waits for its order", () => {
  it("pays only after delivery when the order must be completed", () => {
    expect(storeGiftOrderOutcome({ status: "pending", confirmedAt: null }, true)).toBe("wait");
    expect(storeGiftOrderOutcome({ status: "shipped_to_courier", confirmedAt: new Date() }, true)).toBe("wait");
    expect(storeGiftOrderOutcome({ status: "delivered", confirmedAt: new Date() }, true)).toBe("pay");
  });
  it("pays after a confirmed sale when completion is not required", () => {
    expect(storeGiftOrderOutcome({ status: "pending", confirmedAt: null }, false)).toBe("wait");
    expect(storeGiftOrderOutcome({ status: "confirmed", confirmedAt: new Date() }, false)).toBe("pay");
  });
  it("cancels the gift of a cancelled, returned or missing order", () => {
    for (const status of ["cancelled", "returned", "refunded"]) {
      expect(storeGiftOrderOutcome({ status, confirmedAt: new Date() }, true)).toBe("cancel");
      expect(storeGiftOrderOutcome({ status, confirmedAt: new Date() }, false)).toBe("cancel");
    }
    expect(storeGiftOrderOutcome(null, true)).toBe("cancel");
  });
});
