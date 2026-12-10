import { describe, expect, it } from "vitest";
import { courierFeeForArea, type CourierSettings } from "@/lib/store-cycle/couriers";

const settings: CourierSettings = {
  feePerDelivery: 25,
  defaultCashLimit: 2000,
  adminPhone: "",
  areaFees: [{ area: "شرق النيل", fee: 40 }],
};

describe("courier fee by delivery area", () => {
  it("uses the area's own fee", () => {
    expect(courierFeeForArea(settings, "شرق النيل")).toBe(40);
    expect(courierFeeForArea(settings, "  شرق   النيل ")).toBe(40);
  });
  it("falls back to the general fee", () => {
    expect(courierFeeForArea(settings, "بني سويف")).toBe(25);
    expect(courierFeeForArea(settings, null)).toBe(25);
    expect(courierFeeForArea({ ...settings, areaFees: [] }, "شرق النيل")).toBe(25);
  });
});
