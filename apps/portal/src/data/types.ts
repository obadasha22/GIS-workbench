import type {
  ListingPin,
  ListingPublic,
  ListingSearchQuery,
  ListingSearchResult,
} from "@damascus/shared";

/** The answer of `GET /listings/pins` (`listingPinsSchema`). */
export type ListingPins = { pins: ListingPin[]; truncated: boolean };

/**
 * What the portal reads, one method per public route of docs/api/realestate.md. Today it is
 * answered from the sample data; in Phase 3 an implementation that calls `/api/v1` replaces
 * it without changing the pages.
 */
export interface PortalData {
  /** `GET /listings/search`. */
  search(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingSearchResult>;
  /** `GET /listings/pins` (sort and page are ignored). */
  pins(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingPins>;
  /** `GET /listings/:id`; null for 404. */
  listing(id: string, signal?: AbortSignal): Promise<ListingPublic | null>;
}
