import { describe, expect, it } from "vitest";
import { matchesSearch } from "@/lib/search-match";

describe("matchesSearch (name or phone)", () => {
  it.each([
    ["01099839014", ["tamer"], ["01099839014"], true],
    ["٠١٠٩٩٨٣٩٠١٤", ["tamer"], ["01099839014"], true],
    ["+201099839014", ["tamer"], ["01099839014"], true],
    ["1099 839", ["tamer"], ["010 9983 9014"], true],
    ["839014", ["x"], ["+20 109 983 9014"], true],
    ["احمد", ["أحمد علي"], [], true],
    ["مكتبه", ["مكتبة النور"], [], true],
    ["TAMER", ["tamer"], [], true],
    ["0122", ["tamer"], ["01099839014"], false],
    ["", ["a"], [], true],
  ] as Array<[string, string[], string[], boolean]>)("%s → %s", (q, texts, phones, want) => {
    expect(matchesSearch(q, texts, phones)).toBe(want);
  });
});
