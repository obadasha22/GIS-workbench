import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "./locales/ar.json";
import en from "./locales/en.json";

export const LOCALES = ["ar", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

// Same key as the back office: both apps share one origin from Phase 3 on.
export function storedLocale(): Locale {
  try {
    const value = localStorage.getItem("locale");
    return value && isLocale(value) ? value : "ar";
  } catch {
    return "ar";
  }
}

export function applyLocale(locale: Locale): void {
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  document.title = i18n.getFixedT(locale)("app.title");
  try {
    localStorage.setItem("locale", locale);
  } catch {
    // Private windows may refuse storage; the choice then lasts for this page only.
  }
  void i18n.changeLanguage(locale);
}

void i18n.use(initReactI18next).init({
  resources: {
    ar: { translation: ar },
    en: { translation: en },
  },
  lng: storedLocale(),
  fallbackLng: "ar",
  interpolation: { escapeValue: false },
});

export default i18n;
