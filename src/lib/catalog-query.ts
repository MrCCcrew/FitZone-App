export type CatalogSearchKind = "membership" | "product" | "class" | "goal" | "trainer" | "offer";

export type CatalogSearchQuery = { searchTerm: string; isListAll: boolean };

const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670]/g;
const PUNCTUATION = /[^\p{L}\p{N}\s-]/gu;

function normalize(value: string) {
  return value
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/(\d)([^\d\s.,])/g, "$1 $2")
    .replace(/([^\d\s.,])(\d)/g, "$1 $2")
    .toLowerCase().replace(ARABIC_DIACRITICS, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(PUNCTUATION, " ").replace(/\s+/g, " ").trim();
}

const COMMON_WORDS = new Set(["ايه", "اي", "ما", "ماهي", "ماهو", "هل", "عندكم", "عندك", "في", "من", "عن", "على", "و", "او", "طب", "بس", "وريني", "اعرض", "كل", "وال", "بكام", "موجود", "الموجود", "متاح", "المتاح", "متاحه", "المتاحه", "الحالي", "الحاليه", "حاليه", "حاليا", "الجديد", "الجديده", "جديد", "جديده", "دلوقتي", "عايز", "عايزه", "اريد", "اشوف", "شوف", "عايزة", "عاوز", "عاوزه", "افتح", "افتحلي", "الحاجات", "اللي", "بتتباع", "فيت", "زون", "fitzone", "والمدربات", "بالنسبه", "قوليلي", "مين", "ايه", "انواع", "الانواع", "التانيه", "التانية", "الاخرى"]);
// Conversational filler that must never become a class/package name filter.
const CHAT_FILLER = new Set([
  "لي", "ليا", "ليه", "رشحي", "رشحيلي", "رشحلي", "ترشيح", "رشح", "مناسب", "مناسبه", "المناسب", "المناسبه", "انسب", "الانسب", "امته", "امتي", "امتا", "اليوم", "النهارده", "النهاردة", "بكره", "بكرا", "سيدات", "السيدات", "ستات", "الستات", "بنات", "البنات", "حضرتك", "احتاج", "واحتاج", "محتاجه", "ابدا", "ابدأ", "ان", "رحلتي", "تعليم", "كورس", "كورسات", "الكورسات", "مبتدئات", "المبتدئات", "مساء", "صباح", "الخير", "النور", "كنت", "اسال", "اسأل", "اعرف", "اشترك", "الاشتراك", "وهل", "فيه", "مخصصه", "ازاي", "ازي", "يا", "لو", "سمحت", "ممكن", "عاوزة", "عايزين", "ايوه", "اه", "طيب", "طب", "افضل", "احسن", "تفيدني", "تفيد", "مفيد", "مفيده", "ينفعني", "ينفع", "حاجه", "حاجات", "انا", "ليكي", "ليكم"
]);
// Words that are real product descriptors (girls' or ladies' sizes, beginner kits), so product search keeps them.
const PRODUCT_KEEP = new Set(["سيدات", "السيدات", "ستات", "الستات", "بنات", "البنات", "مبتدئات", "المبتدئات", "تعليم"]);
const KIND_WORDS: Record<CatalogSearchKind, Set<string>> = {
  membership: new Set(["اسعار", "سعر", "الاشتراكات", "اشتراكات", "اشتراك", "الباقات", "باقات", "الباقه", "باقه", "باقة", "عضوية", "عضويات"]),
  product: new Set(["المنتجات", "المنتج", "منتجات", "منتج", "المتجر", "متجر", "الشوب", "شوب", "shop", "store", "الموجود"]),
  class: new Set(["مواعيد", "المواعيد", "ميعاد", "كلاس", "كلاسات", "الكلاسات", "الجدول", "جدول", "الحصص", "حصص", "الكلاس"]),
  goal: new Set(["الاهداف", "اهداف", "الهدف", "هدف", "goals", "goal", "اختار", "اختاري"]),
  trainer: new Set(["المدربات", "مدربات", "مدربة", "مدرب", "trainers", "trainer", "coach", "coaches", "افضل", "احسن", "رشح", "رشحي"]),
  offer: new Set([
    "ال", "ف", "عرض", "العرض", "عروض", "العروض", "الخصومات", "خصومات", "خصم", "الخصم", "offer", "offers", "discount", "discounts", "promo",
    // question words around an offer name: "ايه هو عرض X ده", "عرض X هيخلص امتى"
    "هو", "هي", "ده", "دي", "دا", "تفاصيل", "يعني", "بتاع", "بتاعة", "بتاعه", "عباره", "عبارة", "اخر", "يوم", "هيخلص", "بيخلص", "يخلص", "ينتهي", "هينتهي", "بينتهي", "تاريخ", "انتهاء", "لحد", "شروط", "شروطه", "سعره", "بكام", "كام", "حصصه", "مدته",
  ]),
};

/** Extracts the catalog subject, never passing the full conversational question to a text filter. */
export function extractCatalogSearchQuery(kind: CatalogSearchKind, question: string): CatalogSearchQuery {
  const terms = normalize(question)
    .split(" ")
    .map((term) => term === "الكيك" ? "كيك" : term.startsWith("لل") && term.length > 3 ? term.slice(2) : term)
    .map((term) => term.startsWith("و") && term.length > 2 && (COMMON_WORDS.has(term.slice(1)) || CHAT_FILLER.has(term.slice(1)) || KIND_WORDS[kind].has(term.slice(1))) ? term.slice(1) : term)
    // Goal words point to the matching class/package: نحافة/تنحيف -> تخسيس.
    .map((term) => kind !== "product" && /^(?:ال)?(?:نحافه|تنحيف|رجيم|خساره)$/.test(term) ? "تخسيس" : term)
    .filter((term) => (term.length > 1 || /^\d+$/.test(term)) && !COMMON_WORDS.has(term) && !KIND_WORDS[kind].has(term) && !(CHAT_FILLER.has(term) && !(kind === "product" && PRODUCT_KEEP.has(term))));
  return { searchTerm: terms.join(" "), isListAll: terms.length === 0 };
}

export function normalizeCatalogText(value: string) { return normalize(value); }
