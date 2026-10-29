import type { LocalizedText } from "@damascus/shared";
import { lang } from "./format";

/** The text in the interface language; English falls back to the Arabic original. */
export function localized(text: LocalizedText, language: string): string {
  return lang(language) === "en" ? (text.en ?? text.ar) : text.ar;
}
