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

const apiPortalData = new ApiPortalData("/api/v1", () => {
  try {
    return localStorage.getItem(PORTAL_TOKEN_KEY);
  } catch {
    return null;
  }
});

function hasApiOrToken(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(localStorage.getItem(PORTAL_TOKEN_KEY) || import.meta.env.VITE_API_URL);
  } catch {
    return false;
  }
}

const samplePortalData = fixtureData();

/** The one place Phase 3 swaps the sample data for the API. */
export const portalData: PortalData = {
  search(query, signal) {
    return hasApiOrToken()
      ? apiPortalData.search(query, signal)
      : samplePortalData.search(query, signal);
  },
  pins(query, signal) {
    return hasApiOrToken()
      ? apiPortalData.pins(query, signal)
      : samplePortalData.pins(query, signal);
  },
  listing(id, signal) {
    return hasApiOrToken()
      ? apiPortalData.listing(id, signal)
      : samplePortalData.listing(id, signal);
  },
};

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
