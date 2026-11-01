import { type CatalogList, catalogStore, inFilters, type Money } from "@damascus/shared";

export type Lang = "ar" | "en";
export const lang = (language: string): Lang => (language === "en" ? "en" : "ar");

/**
 * A code's label from the catalog (`GET /catalog`, or the compiled seed in sample mode and
 * until it loads). Hidden codes keep their label for old records.
 */
export function catalogLabel(list: CatalogList, code: string, language: string): string {
  const entry = catalogStore.get().lists[list].find((item) => item.code === code);
  return entry?.label[lang(language)] ?? code;
}

/** The codes offered in the filters, in the catalog's order: not hidden, `inFilters`. */
export function catalogCodes(list: CatalogList, parent?: string): string[] {
  return catalogStore
    .get()
    .lists[list].filter(
      (item) => inFilters(item) && (parent === undefined || item.parent === parent),
    )
    .map((item) => item.code);
}

/** A code's map colour from the catalog, if it has one. */
export function catalogColor(list: CatalogList, code: string): string | undefined {
  return catalogStore.get().lists[list].find((item) => item.code === code)?.color;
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
