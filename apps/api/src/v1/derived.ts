import { foldName, type ListingInput, type Money } from "@damascus/shared";

// Listing columns the server writes from the input, for search and sorting.

/** `price_usd`: USD for a sale, per month for rent; null on request or without an SYP rate. */
export function priceUsd(
  price: Money | null,
  rentPeriod: "month" | "year" | null,
  sypPerUsd: number | null,
): number | null {
  if (!price) return null;
  const usd = price.currency === "USD" ? price.amount : sypPerUsd ? price.amount / sypPerUsd : null;
  if (usd === null) return null;
  return Math.round(rentPeriod === "year" ? usd / 12 : usd);
}

/**
 * `priceUsd` in SQL, with the latest `fx_rates` row: used by the listing writes and by the
 * exchange-rate route, which refreshes every SYP price.
 */
export function priceUsdSql(amount: string, currency: string, rentPeriod: string): string {
  return `round(${amount}::numeric
    / CASE ${currency} WHEN 'USD' THEN 1 ELSE (SELECT r.syp_per_usd FROM realestate.fx_rates r
        ORDER BY r.day DESC LIMIT 1) END
    / CASE ${rentPeriod} WHEN 'year' THEN 12 ELSE 1 END)::bigint`;
}

/** `search_folded`: title and description in both languages, folded like the place search. */
export function searchFolded(listing: Pick<ListingInput, "title" | "description">): string {
  const { title, description } = listing;
  return foldName([title.ar, title.en, description.ar, description.en].filter(Boolean).join(" "));
}
