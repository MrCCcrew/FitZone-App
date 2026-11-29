/**
 * Writes a whole number of Egyptian pounds in words (Arabic and English),
 * used on the banknote-style wallet card. Fractions (piastres) are dropped.
 */

const AR_ONES = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
const AR_TEENS = ["عشرة", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
const AR_TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const AR_HUNDREDS = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];

function arBelow1000(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(AR_HUNDREDS[h]);
  if (rest) {
    if (rest < 10) parts.push(AR_ONES[rest]);
    else if (rest < 20) parts.push(AR_TEENS[rest - 10]);
    else {
      const o = rest % 10;
      const t = Math.floor(rest / 10);
      parts.push(o ? `${AR_ONES[o]} و${AR_TENS[t]}` : AR_TENS[t]);
    }
  }
  return parts.join(" و");
}

function arScale(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${arBelow1000(n)} ${few}`;
  return `${arBelow1000(n)} ${many}`;
}

export function arabicPounds(value: number): string {
  const n = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  if (n === 0) return "صفر جنيه";
  if (n === 1) return "جنيه واحد";
  if (n === 2) return "جنيهان";

  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions) parts.push(arScale(millions, "مليون", "مليونان", "ملايين", "مليون"));
  if (thousands) parts.push(arScale(thousands, "ألف", "ألفان", "آلاف", "ألف"));
  if (rest) parts.push(arBelow1000(rest));
  let words = parts.join(" و");
  // "مائتان" becomes "مائتا" when the number ends there (مائتا جنيه)
  if (rest === 200 && !thousands && !millions) words = words.replace(/مائتان$/, "مائتا");
  if (!rest && thousands === 2) words = words.replace(/ألفان$/, "ألفا");
  if (!rest && !thousands && millions === 2) words = words.replace(/مليونان$/, "مليونا");

  const lastTwo = n % 100;
  const noun = lastTwo >= 3 && lastTwo <= 10 ? "جنيهات" : lastTwo >= 11 ? "جنيهًا" : "جنيه";
  return `${words} ${noun}`;
}

const EN_ONES = ["", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN", "NINETEEN"];
const EN_TENS = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"];

function enBelow1000(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(`${EN_ONES[h]} HUNDRED`);
  if (rest) {
    if (rest < 20) parts.push(EN_ONES[rest]);
    else parts.push(rest % 10 ? `${EN_TENS[Math.floor(rest / 10)]}-${EN_ONES[rest % 10]}` : EN_TENS[Math.floor(rest / 10)]);
  }
  return parts.join(" ");
}

export function englishPounds(value: number): string {
  const n = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  if (n === 0) return "ZERO POUNDS";
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions) parts.push(`${enBelow1000(millions)} MILLION`);
  if (thousands) parts.push(`${enBelow1000(thousands)} THOUSAND`);
  if (rest) parts.push(enBelow1000(rest));
  return `${parts.join(" ")} ${n === 1 ? "POUND" : "POUNDS"}`;
}
