import { describe, expect, it } from "vitest";
import { isStrongKnowledgeMatch } from "@/lib/ai-coach/fallback";

const entry = (title: string, keywords: string[]) => ({ id: "k", title, category: "general", answer: "x", priority: 5, keywords, isMandatory: false, allowParaphrasing: true, validFrom: null, validUntil: null }) as never;

describe("admin knowledge answers win only on a clear match", () => {
  it("title or a specific keyword in the question", () => {
    expect(isStrongKnowledgeMatch("ممكن اعرف سياسة الاسترجاع؟", entry("سياسة الاسترجاع", []))).toBe(true);
    expect(isStrongKnowledgeMatch("وازاي استفاد من الشركاء", entry("إزاي أستفيد من الشركاء", ["استفيد من الشركاء", "الشركاء"]))).toBe(true);
  });
  it("short generic words never take over", () => {
    expect(isStrongKnowledgeMatch("ايه العروض", entry("طرق الدفع", ["عرض", "دفع"]))).toBe(false);
  });
});
