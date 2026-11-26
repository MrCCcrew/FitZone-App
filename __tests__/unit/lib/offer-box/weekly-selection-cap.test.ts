import { describe, expect, it } from "vitest";
import { prepareConfirmedOfferBoxActivation } from "@/lib/offer-box/entitlement-contract";

const frozenTerms = {
  membershipTemplate: {
    durationDays: 180,
    sessionsCount: 36,
  },
  eligibilitySnapshot: {
    classIds: ["class-1"],
    classTypes: [],
  },
};

const now = new Date("2026-11-21T12:00:00.000Z");

const scheduleIds = (count: number) =>
  Array.from({ length: count }, (_, i) => `schedule-${i + 1}`);

describe("Offer Box weekly selection cap", () => {
  it("preserves the purchased 36-session entitlement", () => {
    const result = prepareConfirmedOfferBoxActivation(
      frozenTerms,
      true,
      scheduleIds(2),
      now,
    );

    expect(result.totalSessions).toBe(36);
    expect(result.durationDays).toBe(180);
    expect(result.selectedScheduleIds).toHaveLength(2);
  });

  it("allows up to 12 weekly seed schedules", () => {
    const result = prepareConfirmedOfferBoxActivation(
      frozenTerms,
      true,
      scheduleIds(12),
      now,
    );

    expect(result.selectedScheduleIds).toHaveLength(12);
    expect(result.totalSessions).toBe(36);
  });

  it("rejects 13 weekly seed schedules", () => {
    expect(() =>
      prepareConfirmedOfferBoxActivation(
        frozenTerms,
        true,
        scheduleIds(13),
        now,
      ),
    ).toThrow("OFFER_BOX_INVALID_SELECTED_SCHEDULES");
  });

  it("rejects duplicate selected schedules", () => {
    expect(() =>
      prepareConfirmedOfferBoxActivation(
        frozenTerms,
        true,
        ["schedule-1", "schedule-1"],
        now,
      ),
    ).toThrow("OFFER_BOX_DUPLICATE_SELECTED_SCHEDULE");
  });

  it("requires explicit customer confirmation", () => {
    expect(() =>
      prepareConfirmedOfferBoxActivation(
        frozenTerms,
        false,
        scheduleIds(2),
        now,
      ),
    ).toThrow("OFFER_BOX_ACTIVATION_CONFIRMATION_REQUIRED");
  });
});
