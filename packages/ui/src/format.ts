export type GisLang = "ar" | "en";

export const gisLang = (language: string): GisLang => (language === "en" ? "en" : "ar");

/** Western digits across Arabic and English so prices, areas, counts, and map coordinates match. */
export const gisNumberLocale = (language: string): string =>
  gisLang(language) === "ar" ? "ar-SY-u-nu-latn" : "en-GB";

export function formatGisNumber(
  value: number,
  language: string,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(gisNumberLocale(language), {
    maximumFractionDigits: 0,
    ...options,
  }).format(value);
}

export function formatGisCompact(value: number, language: string): string {
  return new Intl.NumberFormat(gisNumberLocale(language), {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatGisDate(
  iso: string | Date,
  language: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(gisNumberLocale(language), {
    dateStyle: "medium",
    ...options,
  }).format(date);
}
