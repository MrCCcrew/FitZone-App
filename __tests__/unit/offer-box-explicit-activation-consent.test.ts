import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const route = readFileSync(
  resolve(process.cwd(), "src/app/api/offer-box/redeem/route.ts"),
  "utf8",
);

const ui = readFileSync(
  resolve(process.cwd(), "src/components/AccountOfferBoxPurchases.tsx"),
  "utf8",
);

describe("Offer Box explicit activation consent contract", () => {
  it("rejects missing confirmation before purchase or provider operations", () => {
    const gate = route.indexOf("if (body.confirmed !== true)");
    const purchaseRead = route.indexOf(
      "const initialPurchase =",
    );
    const providerCall = route.indexOf(
      "await provider.verifyTransaction(",
    );
    const paymentUpdate = route.indexOf(
      "await updatePaymentTransactionStatus(",
    );

    expect(gate).toBeGreaterThan(0);
    expect(route).toContain(
      "OFFER_BOX_EXPLICIT_CONFIRMATION_REQUIRED",
    );
    expect(purchaseRead).toBeGreaterThan(gate);
    expect(providerCall).toBeGreaterThan(gate);
    expect(paymentUpdate).toBeGreaterThan(gate);
  });

  it("preserves transactional activation and exact-once guards", () => {
    expect(route).toContain("body.confirmed === true");
    expect(route).toContain("prepareConfirmedOfferBoxActivation(");
    expect(route).toContain("lockMembershipLifecycleUserTx(");
    expect(route).toContain("settleIndependentOfferBoxActivationTx(");
    expect(route).toContain("OFFER_BOX_REDEEM_CLAIM_LOST");
    expect(route).toContain('status: "redeemed"');
  });

  it("requires an unchecked-by-default consent for the selected times", () => {
    expect(ui).toContain(
      "useState<string | null>(null)",
    );
    expect(ui).toContain(
      'data-testid="offer-box-activation-consent"',
    );
    expect(ui).toContain(
      "activationConsentSelection === activationSelectionKey",
    );
    expect(ui).toContain(
      "activationConsentSelection !== activationSelectionKey",
    );
    expect(ui).toContain(
      "event.target.checked ? activationSelectionKey : null",
    );
  });

  it("keeps final confirmation before submitting activation", () => {
    const consentGuard = ui.indexOf(
      "activationConsentSelection !== activationSelectionKey",
    );
    const confirm = ui.indexOf("!window.confirm(");
    const request = ui.indexOf('"/api/offer-box/redeem"');

    expect(consentGuard).toBeGreaterThan(0);
    expect(confirm).toBeGreaterThan(consentGuard);
    expect(request).toBeGreaterThan(confirm);
    expect(ui).toContain("confirmed: true");
  });
});