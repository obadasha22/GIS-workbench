import { z } from "zod";
import { catalogCodeSchema } from "../catalog/schema";
import {
  areaGeometrySchema,
  areaM2Schema,
  currencySchema,
  dateSchema,
  dateTimeSchema,
  idSchema,
  latSchema,
  localizedText,
  lonSchema,
  moneySchema,
  orNull,
  pcodeSchema,
  pointSchema,
  positionSchema,
} from "./common";
import {
  availabilitySchema,
  DEAL_TYPES,
  dealTypeSchema,
  LOCATION_PRECISIONS,
  listingCategorySchema,
  offerMethodSchema,
  ownerKindSchema,
  RENT_PERIODS,
} from "./listing";
import { legalClassSchema, parcelNumberSchema } from "./parcel";

// The portal's listing search, after Booking.com's map view: filters with a count next to
// every option, sort, map bounds, a drawn area, distance from a point, and a free-text box
// that the API may turn into filters. Every field is optional; an empty query lists all
// active listings. The query is flat so it maps one-to-one onto URL parameters.

export const SORT_OPTIONS = [
  "relevance",
  "newest",
  "price_asc",
  "price_desc",
  "price_m2_asc",
  "area_desc",
  "distance",
] as const;
export const FACETS = [
  "category",
  "subtype",
  "dealType",
  "offerMethod",
  "ownerKind",
  "availability",
  "legalClass",
  "adminArea",
  "amenities",
  "rooms",
  "price",
] as const;
export type Facet = (typeof FACETS)[number];
/** Room counts are grouped as 0…4 and 5 or more. */
export const ROOM_BUCKETS = ["0", "1", "2", "3", "4", "5+"] as const;

const count = z.number().int().min(0);
const amount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
/** [west, south, east, north]. */
export const bboxSchema = z
  .tuple([lonSchema, latSchema, lonSchema, latSchema])
  .refine(([w, s, e, n]) => w < e && s < n, { message: "invalid_bbox" });
/** A drawn search area: one closed ring of up to 100 points. */
export const searchPolygonSchema = z
  .array(positionSchema)
  .min(4)
  .max(100)
  .refine((ring) => ring[0]!.join() === ring[ring.length - 1]!.join(), {
    message: "ring_not_closed",
  });

const set = <T extends z.ZodType>(item: T, max: number) => z.array(item).min(1).max(max);
const listingSearchFields = z
  .object({
    q: z.string().trim().min(1).max(200).optional(),
    category: set(listingCategorySchema, 30).optional(),
    subtype: set(catalogCodeSchema, 30).optional(),
    dealType: set(dealTypeSchema, DEAL_TYPES.length).optional(),
    offerMethod: set(offerMethodSchema, 3).optional(),
    ownerKind: set(ownerKindSchema, 5).optional(),
    availability: set(availabilitySchema, 3).optional(),
    // Auctions and tenders whose offers close on or before this day (and not yet closed).
    deadlineBefore: dateSchema.optional(),
    legalClass: set(legalClassSchema, 6).optional(),
    // A listing must have all of them.
    amenities: set(catalogCodeSchema, 20).optional(),
    // OCHA areas at any level; a listing matches when its area is one of them or inside one.
    adminArea: set(pcodeSchema, 20).optional(),
    // Compared in `currency`; rent is compared per month.
    priceMin: amount.optional(),
    priceMax: amount.optional(),
    currency: currencySchema.default("USD"),
    areaMin: areaM2Schema.optional(),
    areaMax: areaM2Schema.optional(),
    roomsMin: z.number().int().min(0).max(50).optional(),
    roomsMax: z.number().int().min(0).max(50).optional(),
    bbox: bboxSchema.optional(),
    polygon: searchPolygonSchema.optional(),
    // A cadastral reference typed into the search box ("المزة 9101"): the zone's words and the
    // parcel number, each folded before it is compared.
    parcelNumber: parcelNumberSchema.optional(),
    cadastralZone: z.string().trim().min(1).max(100).optional(),
    near: positionSchema.optional(),
    // Required with `near`: 100 m to 50 km.
    radiusM: z.number().int().min(100).max(50_000).optional(),
    sort: z.enum(SORT_OPTIONS).default("relevance"),
    page: z.number().int().min(1).max(50).default(1),
    pageSize: z.number().int().min(1).max(50).default(20),
  })
  .strict();
export const listingSearchQuerySchema = listingSearchFields.superRefine((query, ctx) => {
  const ordered = (min?: number, max?: number) =>
    min === undefined || max === undefined || min <= max;
  if (!ordered(query.priceMin, query.priceMax))
    ctx.addIssue({ code: "custom", path: ["priceMax"], message: "range_order" });
  if (!ordered(query.areaMin, query.areaMax))
    ctx.addIssue({ code: "custom", path: ["areaMax"], message: "range_order" });
  if (!ordered(query.roomsMin, query.roomsMax))
    ctx.addIssue({ code: "custom", path: ["roomsMax"], message: "range_order" });
  if ((query.near === undefined) !== (query.radiusM === undefined))
    ctx.addIssue({ code: "custom", path: ["radiusM"], message: "near_needs_radius" });
  if (query.sort === "distance" && !query.near)
    ctx.addIssue({ code: "custom", path: ["sort"], message: "distance_needs_near" });
});
export type ListingSearchQuery = z.infer<typeof listingSearchQuerySchema>;
export type ListingSearchQueryInput = z.input<typeof listingSearchQuerySchema>;

/** A result in the list and the pin's mini card. */
export const listingCardSchema = z
  .object({
    id: idSchema,
    category: listingCategorySchema,
    subtype: catalogCodeSchema,
    dealType: dealTypeSchema,
    status: z.enum(["active", "under_offer"]),
    offerMethod: offerMethodSchema,
    offerDeadline: orNull(dateTimeSchema),
    availability: availabilitySchema,
    ownerKind: ownerKindSchema,
    title: localizedText(160),
    price: moneySchema.nullable(),
    rentPeriod: orNull(z.enum(RENT_PERIODS)),
    areaM2: areaM2Schema,
    // Shown next to the price, so a share is not mistaken for the whole property.
    sharesOffered: orNull(z.number().int().min(1)),
    rooms: orNull(z.number().int().min(0)),
    // Rounded to about 300 m when the precision is approximate.
    location: pointSchema,
    locationPrecision: z.enum(LOCATION_PRECISIONS),
    legalClass: orNull(legalClassSchema),
    adminArea: orNull(pcodeSchema),
    coverKey: orNull(z.string()),
    agentVerified: z.boolean(),
    publishedAt: dateTimeSchema,
    // Only with `near`.
    distanceM: orNull(z.number().min(0)),
  })
  .strict();
export type ListingCard = z.infer<typeof listingCardSchema>;

// Each facet counts active listings matching every filter except its own, so picking one
// option never hides the others (Booking does the same).
const counts = z.record(z.string(), count);
export const facetCountsSchema = z
  .object({
    category: counts,
    subtype: counts,
    dealType: counts,
    offerMethod: counts,
    ownerKind: counts,
    availability: counts,
    legalClass: counts,
    adminArea: counts,
    amenities: counts,
    rooms: counts,
    // Price buckets in the query currency.
    price: z.array(z.object({ min: amount, max: amount.nullable(), count }).strict()).max(20),
  })
  .strict();
export type FacetCounts = z.infer<typeof facetCountsSchema>;

export const listingSearchResultSchema = z
  .object({
    total: count,
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    items: z.array(listingCardSchema).max(50),
    facets: facetCountsSchema,
    // Filters the API read from `q`, so the portal can show them as removable chips. No
    // defaults: parsing adds nothing that was not read (`currency` comes with a price).
    interpreted: listingSearchFields
      .omit({ q: true, sort: true, page: true, pageSize: true })
      .extend({ currency: currencySchema.optional() })
      .nullable(),
  })
  .strict();
export type ListingSearchResult = z.infer<typeof listingSearchResultSchema>;

/** Light pins for the map; the portal clusters them. */
export const PINS_LIMIT = 5000;
export const listingPinSchema = z
  .object({
    id: idSchema,
    position: positionSchema,
    category: listingCategorySchema,
    dealType: dealTypeSchema,
    offerMethod: offerMethodSchema,
    // Colours the pin and its outline on the map.
    ownerKind: ownerKindSchema,
    price: moneySchema.nullable(),
    // The published parcel whose outline `/listings/shapes` returns; null when there is none
    // or the location is approximate.
    parcelId: orNull(idSchema),
  })
  .strict();
export const listingPinsSchema = z
  .object({ pins: z.array(listingPinSchema).max(PINS_LIMIT), truncated: z.boolean() })
  .strict();
export type ListingPin = z.infer<typeof listingPinSchema>;

/** Most outlines in one `/listings/shapes` answer. */
export const SHAPES_LIMIT = 500;
/** Outlines are simplified to about this many degrees (about 5 m) before they are sent. */
export const SHAPES_TOLERANCE_DEG = 0.00005;
/** The outline of an active listing's published parcel, for the map. No owner names. */
export const listingShapeSchema = z
  .object({
    listingId: idSchema,
    parcelId: idSchema,
    ownerKind: ownerKindSchema,
    dealType: dealTypeSchema,
    geometry: areaGeometrySchema,
  })
  .strict();
export const listingShapesSchema = z
  .object({ shapes: z.array(listingShapeSchema).max(SHAPES_LIMIT), truncated: z.boolean() })
  .strict();
export type ListingShape = z.infer<typeof listingShapeSchema>;

/**
 * A pin as `/listings/map` sends it: a row, not an object, so field names are not repeated for
 * every pin and the whole-region answer is about half the size (less database transfer and
 * Worker CPU). Positions keep five decimals (about 1 m).
 * `[id, lon, lat, category, dealType, offerMethod, ownerKind, priceAmount, priceCurrency, parcelId]`
 */
export const listingPinRowSchema = z.tuple([
  idSchema,
  lonSchema,
  latSchema,
  listingCategorySchema,
  dealTypeSchema,
  offerMethodSchema,
  ownerKindSchema,
  moneySchema.shape.amount.nullable(),
  currencySchema.nullable(),
  idSchema.nullable(),
]);
export type ListingPinRow = z.infer<typeof listingPinRowSchema>;

export function pinFromRow(row: ListingPinRow): ListingPin {
  const [id, lon, lat, category, dealType, offerMethod, ownerKind, amount, currency, parcelId] =
    row;
  return {
    id,
    position: [lon, lat],
    category,
    dealType,
    offerMethod,
    ownerKind,
    price: amount !== null && currency !== null ? { amount, currency } : null,
    parcelId,
  };
}

/**
 * Pins and outlines in one answer: `/listings/map` saves a request per filter change. Pins come
 * as rows and parse into objects; objects are still read, as an answer cached before rows.
 */
export const listingMapSchema = z
  .object({
    pins: z
      .array(z.union([listingPinRowSchema, listingPinSchema]))
      .max(PINS_LIMIT)
      .transform((pins) => pins.map((pin) => (Array.isArray(pin) ? pinFromRow(pin) : pin))),
    shapes: z.array(listingShapeSchema).max(SHAPES_LIMIT),
  })
  .strict();
export type ListingMap = z.output<typeof listingMapSchema>;

// URL form, used for share links, saved searches and edge-cache keys. Lists are
// comma-separated, positions "lon,lat", the drawn ring "lon,lat;lon,lat;…". Keys and list
// items are written in a fixed order so equal queries make equal URLs.
const LIST_KEYS = [
  "category",
  "subtype",
  "dealType",
  "offerMethod",
  "ownerKind",
  "availability",
  "legalClass",
  "amenities",
  "adminArea",
] as const;
const NUMBER_KEYS = [
  "priceMin",
  "priceMax",
  "areaMin",
  "areaMax",
  "roomsMin",
  "roomsMax",
  "radiusM",
  "page",
  "pageSize",
] as const;
const DEFAULTS = { currency: "USD", sort: "relevance", page: 1, pageSize: 20 } as const;

export function listingQueryToParams(query: ListingSearchQueryInput): URLSearchParams {
  const entries: [string, string][] = [];
  const add = (key: string, value: unknown) => {
    if (value === undefined || DEFAULTS[key as keyof typeof DEFAULTS] === value) return;
    entries.push([key, String(value)]);
  };
  add("q", query.q?.trim());
  for (const key of LIST_KEYS) add(key, query[key] && [...query[key]].sort().join(","));
  for (const key of NUMBER_KEYS) add(key, query[key]);
  add("deadlineBefore", query.deadlineBefore);
  add("currency", query.currency);
  add("sort", query.sort);
  add("bbox", query.bbox?.join(","));
  add("parcelNumber", query.parcelNumber);
  add("cadastralZone", query.cadastralZone);
  add("near", query.near?.join(","));
  add("polygon", query.polygon?.map((p) => p.join(",")).join(";"));
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return new URLSearchParams(entries);
}

/** Reads URL parameters into an object for `listingSearchQuerySchema` to validate. */
export function listingQueryFromParams(params: URLSearchParams): unknown {
  const query: Record<string, unknown> = {};
  const numbers = (text: string) => text.split(",").map(Number);
  for (const [key, value] of params) {
    if ((LIST_KEYS as readonly string[]).includes(key)) query[key] = value.split(",");
    else if ((NUMBER_KEYS as readonly string[]).includes(key)) query[key] = Number(value);
    else if (key === "bbox" || key === "near") query[key] = numbers(value);
    else if (key === "polygon") query[key] = value.split(";").map(numbers);
    else query[key] = value;
  }
  return query;
}
