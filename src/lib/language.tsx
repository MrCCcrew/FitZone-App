"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type Lang = "ar" | "en";

type LanguageContextValue = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

const STORAGE_KEY = "fitzone_lang";

// Pages read document.documentElement.lang when they fetch content. Child effects
// run before this provider's effects, so the attribute must change *before* the
// state update; otherwise a page refetches in the old language after a toggle.
function applyDocumentLang(next: Lang) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = next;
  document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ar");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "ar" || saved === "en") {
      applyDocumentLang(saved);
      setLangState(saved);
      return;
    }
    const docLang = document.documentElement.lang;
    if (docLang === "ar" || docLang === "en") {
      setLangState(docLang);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    applyDocumentLang(lang);
    window.localStorage.setItem(STORAGE_KEY, lang);
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    applyDocumentLang(next);
    setLangState(next);
  }, []);
  const toggleLang = useCallback(() => {
    const current = typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "ar";
    const next: Lang = current === "ar" ? "en" : "ar";
    applyDocumentLang(next);
    setLangState(next);
  }, []);

  const value = useMemo(() => ({ lang, setLang, toggleLang }), [lang, setLang, toggleLang]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLang() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useLang must be used within LanguageProvider");
  return ctx;
}
