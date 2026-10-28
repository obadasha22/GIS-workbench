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

/** `search_folded`: title and description in both languages, folded like the place search. */
export function searchFolded(listing: Pick<ListingInput, "title" | "description">): string {
  const { title, description } = listing;
  return foldName([title.ar, title.en, description.ar, description.en].filter(Boolean).join(" "));
}
