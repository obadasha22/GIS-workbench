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
import { API_BASE, API_MODE, authToken } from "../lib/auth";

export type { ListingPins, ListingShapes, PortalData } from "./types";

/** Sample data without an API (`VITE_API_URL` empty), the API with one. */
export const portalData: PortalData = API_MODE
  ? new ApiPortalData(API_BASE, authToken)
  : fixtureData();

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
