import { type CatalogList, catalogSeed, type Money } from "@damascus/shared";

export type Lang = "ar" | "en";
export const lang = (language: string): Lang => (language === "en" ? "en" : "ar");

/** A code's label from the catalog compiled into the app (no catalog route, by the contract). */
export function catalogLabel(list: CatalogList, code: string, language: string): string {
  const entry = (
    catalogSeed.lists[list] as readonly { code: string; label: Record<Lang, string> }[]
  ).find((item) => item.code === code);
  return entry?.label[lang(language)] ?? code;
}

export function catalogCodes(list: CatalogList, parent?: string): string[] {
  return (catalogSeed.lists[list] as readonly { code: string; parent?: string }[])
    .filter((item) => parent === undefined || item.parent === parent)
    .map((item) => item.code);
}

const locale = (language: string) => (lang(language) === "ar" ? "ar-SY-u-nu-latn" : "en-GB");

export function formatNumber(value: number, language: string): string {
  return new Intl.NumberFormat(locale(language), { maximumFractionDigits: 0 }).format(value);
}

/** Whole numbers in a short form for map pills: 95K, 2.5M. */
export function formatCompact(value: number, language: string): string {
  return new Intl.NumberFormat(locale(language), {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

/** `t` with the "money.USD" / "money.SYP" patterns from the translation files. */
export function formatMoney(
  money: Money,
  t: (key: string, values: { amount: string }) => string,
  language: string,
  compact = false,
): string {
  const amount = compact
    ? formatCompact(money.amount, language)
    : formatNumber(money.amount, language);
  return t(`money.${money.currency}`, { amount });
}

export function formatDate(iso: string, language: string): string {
  return new Intl.DateTimeFormat(locale(language), { dateStyle: "medium" }).format(new Date(iso));
}
