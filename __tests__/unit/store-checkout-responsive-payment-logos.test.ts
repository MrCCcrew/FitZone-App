import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  resolve(process.cwd(), "src/app/FitzoneApp.tsx"),
  "utf8",
);

const start = source.indexOf(
  '{availablePayMethods.map((method) => (',
);
const end = source.indexOf(
  '{(rewardsValue > 0 || walletBalance > 0)',
  start,
);
const checkout = source.slice(start, end);

describe("R19 store checkout responsive payment logos", () => {
  it("keeps the payment method selection behavior", () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(checkout).toContain(
      "onClick={() => setPayMethod(method.id)}",
    );
    expect(checkout).toContain('method.id === "paymob"');
    expect(checkout).toContain('payMethod === method.id');
  });

  it("uses a responsive grid and avoids the squeezed horizontal logo strip", () => {
    expect(checkout).toContain(
      'data-testid="store-checkout-payment-logos"',
    );
    expect(checkout).toContain(
      '"repeat(3, minmax(0, 1fr))"',
    );
    expect(checkout).toContain(
      '"repeat(5, minmax(0, 1fr))"',
    );
    expect(checkout).toContain("height: 48");
    expect(checkout).toContain(
      'flexDirection: method.id === "paymob" ? "column" : "row"',
    );
  });

  it("preserves the original payment logo assets individually", () => {
    for (const logo of [
      "visa.svg",
      "mastercard.svg",
      "u-valu-logo.webp",
      "sympl-menu2.png",
      "vodafone-cash.svg",
      "we-pay.svg",
      "etisalat-cash.svg",
      "orange-cash.svg",
      "fawry.svg",
    ]) {
      expect(checkout).toContain(`/payment-logos/${logo}`);
    }
    expect(checkout).not.toContain('fontSize: 7');
    expect(checkout).not.toContain('height: 10');
  });
});