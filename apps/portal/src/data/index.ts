import {
  type ListingSearchQuery,
  type ListingSearchQueryInput,
  listingQueryFromParams,
  listingQueryToParams,
  listingSearchQuerySchema,
} from "@damascus/shared";
import { fixtureData } from "./fixtures";
import type { PortalData } from "./types";

import { ApiPortalData } from "./api";
import { PORTAL_TOKEN_KEY } from "./session";

export type { ListingPins, PortalData } from "./types";

/** The one place Phase 3 swaps the sample data for the API. */
export const portalData: PortalData = new ApiPortalData("/api/v1", () => {
  try {
    return localStorage.getItem(PORTAL_TOKEN_KEY);
  } catch {
    return null;
  }
});

/** The search in the page URL, in the contract's canonical form; an invalid one is dropped. */
export function queryFromSearch(search: string): ListingSearchQuery {
  const parsed = listingSearchQuerySchema.safeParse(
    listingQueryFromParams(new URLSearchParams(search)),
  );
  return parsed.success ? parsed.data : listingSearchQuerySchema.parse({});
}

export function searchFromQuery(query: ListingSearchQueryInput): string {
  const params = listingQueryToParams(query).toString();
  return params ? `?${params}` : "";
}

/** The filters only: pins are asked for again only when this key changes. */
export function filterKey(query: ListingSearchQuery): string {
  const { sort: _sort, page: _page, pageSize: _pageSize, ...filters } = query;
  return listingQueryToParams(filters).toString();
}
