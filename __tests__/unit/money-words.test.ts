import { describe, expect, it } from "vitest";
import { arabicPounds, englishPounds } from "@/lib/money-words";

describe("wallet banknote words", () => {
  it("writes Arabic pounds with the right noun form", () => {
    expect(arabicPounds(0)).toBe("صفر جنيه");
    expect(arabicPounds(2)).toBe("جنيهان");
    expect(arabicPounds(5)).toBe("خمسة جنيهات");
    expect(arabicPounds(25)).toBe("خمسة وعشرون جنيهًا");
    expect(arabicPounds(200)).toBe("مائتا جنيه");
    expect(arabicPounds(2000)).toBe("ألفا جنيه");
    expect(arabicPounds(3500)).toBe("ثلاثة آلاف وخمسمائة جنيه");
    expect(arabicPounds(199.75)).toBe("مائة وتسعة وتسعون جنيهًا");
  });
  it("writes English pounds", () => {
    expect(englishPounds(1)).toBe("ONE POUND");
    expect(englishPounds(200)).toBe("TWO HUNDRED POUNDS");
    expect(englishPounds(1250)).toBe("ONE THOUSAND TWO HUNDRED FIFTY POUNDS");
  });
});
