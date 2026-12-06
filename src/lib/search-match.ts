/**
 * Search by name or phone, forgiving the way people type: Arabic or English digits, spaces, dashes,
 * a +20 / 0 prefix, and Arabic letter variants (أ إ آ ا / ى ي / ة ه).
 */
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const EN_ARABIC_INDIC = "۰۱۲۳۴۵۶۷۸۹";

export function toLatinDigits(value: string) {
  return value.replace(/[٠-٩۰-۹]/g, (d) => String(AR_DIGITS.indexOf(d) >= 0 ? AR_DIGITS.indexOf(d) : EN_ARABIC_INDIC.indexOf(d)));
}

function normalizeText(value: string) {
  return toLatinDigits(value)
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ً-ْ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Digits of a phone without the country code or leading zeros, so 01099839014, +201099839014 and 1099839014 match. */
function phoneDigits(value: string) {
  return toLatinDigits(value).replace(/\D/g, "").replace(/^0+/, "").replace(/^20(?=1\d{9}$)/, "");
}

export function matchesSearch(query: string, texts: Array<string | null | undefined>, phones: Array<string | null | undefined> = []) {
  const q = normalizeText(query);
  if (!q) return true;
  if (texts.some((t) => t && normalizeText(t).includes(q))) return true;
  const qDigits = phoneDigits(q);
  if (qDigits.length >= 3 && /^[\d\s+\-()]+$/.test(q)) {
    return phones.some((p) => p && phoneDigits(p).includes(qDigits));
  }
  return false;
}
