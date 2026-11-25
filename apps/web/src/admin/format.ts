import { useTranslation } from "react-i18next";
import { catalogLabel, type CatalogList } from "@damascus/shared";
import { gisNumberLocale } from "@damascus/ui";
import { useCatalog } from "../lib/catalog";
import { isLocale } from "../i18n";

/** Numbers, dates, times and catalog labels in the interface language (Western digits). */
export function useFormat() {
  const { i18n } = useTranslation();
  const catalog = useCatalog();
  const locale = isLocale(i18n.language) ? i18n.language : "ar";
  const numLocale = gisNumberLocale(locale);
  const number = new Intl.NumberFormat(numLocale, { maximumFractionDigits: 1 });
  const dateTime = new Intl.DateTimeFormat(numLocale, { dateStyle: "medium", timeStyle: "short" });
  const list = new Intl.ListFormat(locale);
  const date = new Intl.DateTimeFormat(numLocale, { dateStyle: "medium", timeZone: "UTC" });
  return {
    list: (items: string[]) => list.format(items),
    number: (value: number) => number.format(value),
    money: (amount: number, currency: string) =>
      new Intl.NumberFormat(numLocale, {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      }).format(amount),
    dateTime: (iso: string) => dateTime.format(new Date(iso)),
    /** A YYYY-MM-DD day. */
    date: (day: string) => date.format(new Date(`${day}T00:00:00Z`)),
    /** The catalog label for a code, or the code itself when the catalog lacks it. */
    label: (list: CatalogList, code: string) => catalogLabel(catalog, list, code, locale) ?? code,
  };
}
