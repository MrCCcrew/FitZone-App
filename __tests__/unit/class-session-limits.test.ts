import { describe, expect, it } from "vitest";
import { buildClassSessionLimits, classLimitCheck } from "@/lib/class-session-limits";

const selfDefence = { id: "c-sd", classTypeId: "t-sd", type: "self_defense" };
const kickbox = { id: "c-kb", classTypeId: "t-kb", type: "kickboxing" };
const kickbox2 = { id: "c-kb-evening", classTypeId: "t-kb", type: "kickboxing" };
const yoga = { id: "c-yoga", classTypeId: "t-yoga", type: "yoga" };
const split = JSON.stringify([
  { classTypeId: "t-sd", classType: "self_defense", sessions: 6 },
  { classTypeId: "t-kb", classType: "kickboxing", sessions: 6 },
]);

describe("class session limits", () => {
  it("freezes the split only when it adds up to the total", () => {
    expect(buildClassSessionLimits(split, 12)).not.toBeNull();
    expect(buildClassSessionLimits(split, null)).not.toBeNull();
    // 6 + 6 < 20: the numbers were not a split, only the total counts.
    expect(buildClassSessionLimits(split, 20)).toBeNull();
    expect(buildClassSessionLimits("[]", 12)).toBeNull();
    expect(buildClassSessionLimits(null, 12)).toBeNull();
  });

  it("6 + 6: the 7th kickboxing is refused, self-defence still allowed", () => {
    const limits = buildClassSessionLimits(split, 12);
    const six = Array.from({ length: 6 }, () => kickbox);
    expect(classLimitCheck(limits, kickbox, six)).toEqual({ ok: false, limit: 6 });
    expect(classLimitCheck(limits, kickbox2, six)).toEqual({ ok: false, limit: 6 });
    expect(classLimitCheck(limits, selfDefence, six)).toEqual({ ok: true });
    expect(classLimitCheck(limits, kickbox, six.slice(0, 5))).toEqual({ ok: true });
  });

  it("counts booking units", () => {
    const limits = buildClassSessionLimits(split, 12);
    expect(classLimitCheck(limits, kickbox, [{ ...kickbox, units: 3 }, { ...kickbox, units: 3 }])).toEqual({ ok: false, limit: 6 });
  });

  it("no limits stored (old memberships) or class without a limit: allowed", () => {
    expect(classLimitCheck(null, kickbox, Array.from({ length: 50 }, () => kickbox))).toEqual({ ok: true });
    expect(classLimitCheck(buildClassSessionLimits(split, 12), yoga, [])).toEqual({ ok: true });
  });

  it("legacy entries by class id", () => {
    const limits = JSON.stringify([{ classId: "c-kb", sessions: 2 }]);
    expect(classLimitCheck(limits, kickbox, [kickbox, kickbox])).toEqual({ ok: false, limit: 2 });
    expect(classLimitCheck(limits, kickbox2, [kickbox, kickbox])).toEqual({ ok: true });
  });
});
