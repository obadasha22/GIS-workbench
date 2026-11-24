import type {
  MyAccess,
  ListingMap,
  ListingPin,
  ListingShape,
  ListingPublic,
  ListingSearchQuery,
  ListingSearchResult,
  NamedAreas,
  PublishedBasemapOverride,
  PublishedLayers,
} from "@damascus/shared";

/** The answer of `GET /listings/pins` (`listingPinsSchema`). */
export type ListingPins = { pins: ListingPin[]; truncated: boolean };

/** The answer of `GET /listings/shapes` (`listingShapesSchema`). */
export type ListingShapes = { shapes: ListingShape[]; truncated: boolean };

/** The answer of `POST /listings/:id/contact`. */
export type ListingContact = { name: string; phone: string; whatsapp: boolean };

/**
 * What the portal reads, one method per route of docs/api/realestate.md, answered from the sample
 * data in sample mode and from `/api/v1` otherwise, without changing the pages.
 */
export interface PortalData {
  /** `POST /listings/:id/contact`: every reveal is logged; null for 404. */
  revealContact(id: string): Promise<ListingContact | null>;
  /** `GET /listings/search`. */
  search(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingSearchResult>;
  /** `GET /listings/map`: the pins and outlines in one answer, once per filter change. */
  map(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingMap>;
  /** `GET /listings/pins` (sort and page are ignored). */
  pins(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingPins>;
  /**
   * `GET /listings/shapes`: the outlines of the matching listings' published parcels. The
   * portal asks for the whole region once per filter change, as for the pins.
   */
  shapes(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingShapes>;
  /** `GET /listings/:id`; null for 404. */
  listing(id: string, signal?: AbortSignal): Promise<ListingPublic | null>;
  /** `GET /named-areas`: the developments, zones and landmarks the team drew. */
  namedAreas(signal?: AbortSignal): Promise<NamedAreas>;
  /** `GET /map-layers`: the team map layers and groups shown to members. */
  publishedLayers(signal?: AbortSignal): Promise<PublishedLayers>;
  /** `GET /basemap-overrides`: published non-destructive basemap overrides (hide_building, clear_zone). */
  basemapOverrides(signal?: AbortSignal): Promise<PublishedBasemapOverride[]>;
  /** `GET /me/access`: what this client may see (migration 011). */
  myAccess(signal?: AbortSignal): Promise<MyAccess>;
}
