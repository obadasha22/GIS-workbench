import {
  FULL_ACCESS,
  type Facet,
  type FacetCounts,
  type Listing,
  type ListingCard,
  type ListingPublic,
  type ListingSearchQuery,
  type ListingSearchResult,
  type NamedAreaPublic,
  type PublishedBasemapOverride,
  type PublishedLayer,
  type PublishedLayerGroup,
  type Parcel,
  PINS_LIMIT,
  SHAPES_LIMIT,
  agencySchema,
  foldName,
  listingPublicSchema,
  listingSchema,
  parcelPublicSchema,
  parcelSchema,
  userSchema,
} from "@damascus/shared";
import listingsFile from "@damascus/shared/fixtures/listings.json";
import parcelsFile from "@damascus/shared/fixtures/parcels.json";
import partiesFile from "@damascus/shared/fixtures/parties.json";
import peopleFile from "@damascus/shared/fixtures/people.json";
import type { ListingPins, ListingShapes, PortalData } from "./types";

// The public routes answered from packages/shared/fixtures, following the API's rules
// (apps/api/src/v1/search.ts on track/api) closely enough to build the pages against. The
// differences, all gone once Phase 3 calls the API: a fixed sample exchange rate, area facets
// that know only the pcode prefixes (a sub-district holds its codes; OCHA neighbourhoods
// count only for themselves), and plain substring matching for `q` (no smart search).

/** SYP per USD for the sample data; the API's test seed uses the same rate. */
export const SAMPLE_SYP_PER_USD = 13_000;
/** Approximate listings are shown on this grid (degrees), as the API does. */
const APPROXIMATE_GRID_DEG = 0.003;
/** Price facet edges in USD (rent alone gets monthly-rent edges), as in the API. */
export const PRICE_EDGES_USD = {
  sale: [0, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000],
  rent: [0, 100, 250, 500, 1_000, 2_500, 5_000],
} as const;

type Position = [number, number];
type Row = {
  listing: Listing;
  shown: Position;
  priceUsd: number | null;
  areas: string[];
  parcel: Parcel | null;
  agentVerified: boolean;
  folded: string;
};

function priceUsd(listing: Listing): number | null {
  if (listing.priceUsd !== null) return listing.priceUsd;
  const { price, rentPeriod } = listing;
  if (!price) return null;
  const usd = price.currency === "USD" ? price.amount : price.amount / SAMPLE_SYP_PER_USD;
  return Math.round(rentPeriod === "year" ? usd / 12 : usd);
}

function shownPosition(listing: Listing): Position {
  const [lon, lat] = listing.location.coordinates as Position;
  if (listing.locationPrecision !== "approximate") return [lon, lat];
  const snap = (value: number) =>
    Number((Math.round(value / APPROXIMATE_GRID_DEG) * APPROXIMATE_GRID_DEG).toFixed(6));
  return [snap(lon), snap(lat)];
}

/** The area and the areas holding it, below the governorate (SY0301 › SY030103). */
export function areaChain(pcode: string | null): string[] {
  if (!pcode) return [];
  if (/^SY\d{6}$/.test(pcode)) return [pcode.slice(0, 6), pcode];
  return [pcode];
}

export function buildRows(): Row[] {
  const parcels = new Map(
    parcelSchema
      .array()
      .parse(parcelsFile.parcels)
      .map((parcel) => [parcel.id, parcel]),
  );
  const users = new Map(
    userSchema
      .array()
      .parse(peopleFile.users)
      .map((user) => [user.id, user]),
  );
  return listingSchema
    .array()
    .parse(listingsFile.listings)
    .filter((listing) => listing.status === "active" || listing.status === "under_offer")
    .map((listing) => {
      const parcel = listing.parcelId ? (parcels.get(listing.parcelId) ?? null) : null;
      return {
        listing,
        shown: shownPosition(listing),
        priceUsd: priceUsd(listing),
        areas: areaChain(listing.adminArea),
        parcel: parcel?.status === "published" ? parcel : null,
        agentVerified: users.get(listing.authorId)?.agentVerified ?? false,
        folded: foldName(
          [listing.title.ar, listing.title.en, listing.description.ar, listing.description.en]
            .filter(Boolean)
            .join(" "),
        ),
      };
    });
}

/** Price in the query currency, as the API's `price_q`. */
function queryPrice(row: Row, query: ListingSearchQuery): number | null {
  if (row.priceUsd === null) return null;
  return query.currency === "SYP" ? Math.round(row.priceUsd * SAMPLE_SYP_PER_USD) : row.priceUsd;
}

const within = (value: number | null, min?: number, max?: number) =>
  (min === undefined && max === undefined) ||
  (value !== null && (min === undefined || value >= min) && (max === undefined || value <= max));
const oneOf = <T>(value: T | null, options?: readonly T[]) =>
  !options || (value !== null && options.includes(value));

function metres([lon1, lat1]: Position, [lon2, lat2]: Position): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(a));
}

function insideRing([x, y]: Position, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Filters without a facet: area, map bounds, drawn area, distance and text. */
function inBase(row: Row, query: ListingSearchQuery): boolean {
  const { listing } = row;
  const stored = listing.location.coordinates as Position;
  if (!within(listing.areaM2, query.areaMin, query.areaMax)) return false;
  if (query.deadlineBefore) {
    // Offers still open that close by the end of that day, as the API's filter.
    const deadline = listing.offerDeadline ? Date.parse(listing.offerDeadline) : null;
    if (deadline === null || deadline < Date.now()) return false;
    if (listing.offerDeadline!.slice(0, 10) > query.deadlineBefore) return false;
  }
  if (query.bbox) {
    const [w, s, e, n] = query.bbox;
    const [lon, lat] = stored;
    if (lon < w || lon > e || lat < s || lat > n) return false;
  }
  if (query.polygon && !insideRing(stored, query.polygon as Position[])) return false;
  if (
    query.near &&
    query.radiusM !== undefined &&
    metres(stored, query.near as Position) > query.radiusM
  )
    return false;
  const words = query.q
    ? foldName(query.q)
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length >= 2)
    : [];
  return words.every((word) => row.folded.includes(word));
}

/** Facet filters; `skip` leaves one out so its own counts keep every option. */
function inFacets(row: Row, query: ListingSearchQuery, skip?: Facet): boolean {
  const { listing } = row;
  const check: Record<Facet, () => boolean> = {
    category: () => oneOf(listing.category, query.category),
    subtype: () => oneOf(listing.subtype, query.subtype),
    dealType: () => oneOf(listing.dealType, query.dealType),
    offerMethod: () => oneOf(listing.offerMethod, query.offerMethod),
    ownerKind: () => oneOf(listing.ownerKind, query.ownerKind),
    availability: () => oneOf(listing.availability, query.availability),
    legalClass: () => oneOf(row.parcel?.legalClass ?? null, query.legalClass),
    adminArea: () => !query.adminArea || row.areas.some((area) => query.adminArea!.includes(area)),
    amenities: () =>
      !query.amenities || query.amenities.every((code) => listing.amenities.includes(code)),
    rooms: () => within(listing.rooms, query.roomsMin, query.roomsMax),
    price: () => within(queryPrice(row, query), query.priceMin, query.priceMax),
  };
  return (Object.keys(check) as Facet[]).every((facet) => facet === skip || check[facet]());
}

/** Price facet edges in the query currency: USD edges times the rate, two significant figures. */
export function priceEdges(query: ListingSearchQuery): number[] {
  const rentOnly = query.dealType?.length === 1 && query.dealType[0] === "rent";
  const edges = rentOnly ? PRICE_EDGES_USD.rent : PRICE_EDGES_USD.sale;
  if (query.currency === "USD") return [...edges];
  return edges.map((edge) => {
    if (edge === 0) return 0;
    const value = edge * SAMPLE_SYP_PER_USD;
    const unit = 10 ** (Math.floor(Math.log10(value)) - 1);
    return Math.round(value / unit) * unit;
  });
}

function facetCounts(rows: Row[], query: ListingSearchQuery): FacetCounts {
  const tally = (facet: Facet, keys: (row: Row) => (string | null)[]) => {
    const counts: Record<string, number> = {};
    for (const row of rows)
      if (inFacets(row, query, facet))
        for (const key of keys(row)) if (key !== null) counts[key] = (counts[key] ?? 0) + 1;
    return counts;
  };
  const edges = priceEdges(query);
  const priced = rows
    .filter((row) => inFacets(row, query, "price"))
    .map((row) => queryPrice(row, query))
    .filter((price): price is number => price !== null);
  return {
    category: tally("category", (row) => [row.listing.category]),
    subtype: tally("subtype", (row) => [row.listing.subtype]),
    dealType: tally("dealType", (row) => [row.listing.dealType]),
    offerMethod: tally("offerMethod", (row) => [row.listing.offerMethod]),
    ownerKind: tally("ownerKind", (row) => [row.listing.ownerKind]),
    availability: tally("availability", (row) => [row.listing.availability]),
    legalClass: tally("legalClass", (row) => [row.parcel?.legalClass ?? null]),
    adminArea: tally("adminArea", (row) => row.areas),
    amenities: tally("amenities", (row) => row.listing.amenities),
    rooms: tally("rooms", ({ listing }) => [
      listing.rooms === null ? null : listing.rooms >= 5 ? "5+" : String(listing.rooms),
    ]),
    price: edges.map((min, i) => {
      const max = edges[i + 1] ?? null;
      return {
        min,
        max,
        count: priced.filter((price) => price >= min && (max === null || price < max)).length,
      };
    }),
  };
}

const newestFirst = (a: Row, b: Row) =>
  b.listing.publishedAt!.localeCompare(a.listing.publishedAt!) ||
  a.listing.id.localeCompare(b.listing.id);
const nullsLast = (a: number | null, b: number | null, direction: 1 | -1) =>
  a === null ? (b === null ? 0 : 1) : b === null ? -1 : (a - b) * direction;

function sortRows(rows: Row[], query: ListingSearchQuery, distance: (row: Row) => number | null) {
  const by: Record<ListingSearchQuery["sort"], (a: Row, b: Row) => number> = {
    relevance: () => 0,
    newest: () => 0,
    price_asc: (a, b) => nullsLast(a.priceUsd, b.priceUsd, 1),
    price_desc: (a, b) => nullsLast(a.priceUsd, b.priceUsd, -1),
    price_m2_asc: (a, b) =>
      nullsLast(
        a.priceUsd === null ? null : a.priceUsd / a.listing.areaM2,
        b.priceUsd === null ? null : b.priceUsd / b.listing.areaM2,
        1,
      ),
    area_desc: (a, b) => b.listing.areaM2 - a.listing.areaM2,
    distance: (a, b) => nullsLast(distance(a), distance(b), 1),
  };
  return [...rows].sort((a, b) => by[query.sort](a, b) || newestFirst(a, b));
}

function card(row: Row, distanceM: number | null): ListingCard {
  const { listing } = row;
  return {
    id: listing.id,
    category: listing.category,
    subtype: listing.subtype,
    dealType: listing.dealType,
    offerMethod: listing.offerMethod,
    offerDeadline: listing.offerDeadline,
    availability: listing.availability,
    ownerKind: listing.ownerKind,
    status: listing.status as ListingCard["status"],
    title: listing.title,
    price: listing.price,
    rentPeriod: listing.rentPeriod,
    areaM2: listing.areaM2,
    sharesOffered: listing.sharesOffered,
    rooms: listing.rooms,
    location: { type: "Point", coordinates: row.shown },
    locationPrecision: listing.locationPrecision,
    legalClass: row.parcel?.legalClass ?? null,
    adminArea: listing.adminArea,
    coverKey: null,
    agentVerified: row.agentVerified,
    publishedAt: listing.publishedAt!,
    distanceM,
  };
}

export function searchRows(rows: Row[], query: ListingSearchQuery): ListingSearchResult {
  const base = rows.filter((row) => inBase(row, query));
  const distance = (row: Row) =>
    query.near ? Math.round(metres(row.shown, query.near as Position)) : null;
  const matching = sortRows(
    base.filter((row) => inFacets(row, query)),
    query,
    distance,
  );
  const start = (query.page - 1) * query.pageSize;
  return {
    total: matching.length,
    page: query.page,
    pageSize: query.pageSize,
    items: matching.slice(start, start + query.pageSize).map((row) => card(row, distance(row))),
    facets: facetCounts(base, query),
    interpreted: null,
  };
}

export function pinRows(rows: Row[], query: ListingSearchQuery): ListingPins {
  const matching = rows
    .filter((row) => inBase(row, query) && inFacets(row, query))
    .sort(newestFirst);
  return {
    pins: matching.slice(0, PINS_LIMIT).map(({ listing, shown, parcel }) => ({
      id: listing.id,
      position: shown,
      category: listing.category,
      dealType: listing.dealType,
      offerMethod: listing.offerMethod,
      ownerKind: listing.ownerKind,
      price: listing.price,
      // The outline the map may draw: never for an approximate location.
      parcelId: listing.locationPrecision === "approximate" ? null : (parcel?.id ?? null),
    })),
    truncated: matching.length > PINS_LIMIT,
  };
}

export function shapeRows(rows: Row[], query: ListingSearchQuery): ListingShapes {
  const matching = rows
    .filter(
      (row) =>
        row.parcel !== null &&
        row.listing.locationPrecision !== "approximate" &&
        inBase(row, query) &&
        inFacets(row, query),
    )
    .sort(newestFirst);
  return {
    shapes: matching.slice(0, SHAPES_LIMIT).map(({ listing, parcel }) => ({
      listingId: listing.id,
      parcelId: parcel!.id,
      ownerKind: listing.ownerKind,
      dealType: listing.dealType,
      geometry: parcel!.geometry,
    })),
    truncated: matching.length > SHAPES_LIMIT,
  };
}

/** Keeps only the keys a strict public schema allows. */
function pick<T extends object>(record: T, keys: readonly string[]): Partial<T> {
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => keys.includes(key)),
  ) as Partial<T>;
}

export function publicListing(rows: Row[], id: string): ListingPublic | null {
  const row = rows.find((item) => item.listing.id === id);
  if (!row) return null;
  const { listing } = row;
  const agency = peopleFile.agencies.find((item) => item.id === listing.agencyId);
  const parcel =
    row.parcel && listing.locationPrecision === "exact"
      ? parcelPublicSchema.parse(pick(row.parcel, Object.keys(parcelPublicSchema.shape)))
      : null;
  return listingPublicSchema.parse({
    ...pick(listing, Object.keys(listingPublicSchema.shape)),
    location: { type: "Point", coordinates: row.shown },
    contactName: listing.contact.name,
    contactWhatsapp: listing.contact.whatsapp,
    agency: agency
      ? (({ id: agencyId, name, verified }) => ({ id: agencyId, name, verified }))(
          agencySchema.parse(agency),
        )
      : null,
    agentVerified: row.agentVerified,
    media: [],
    parcel,
    owner: {
      kind: listing.ownerKind,
      // A private owner is never named.
      name:
        listing.ownerKind === "private"
          ? null
          : (partiesFile.parties.find((party) => party.id === listing.ownerPartyId)?.name ?? null),
    },
  });
}

/**
 * One made-up named area for sample mode, around two sample listings in western Damascus. Real
 * areas (developments such as Marota City) are drawn by the team in the back office.
 */
export const SAMPLE_NAMED_AREAS: NamedAreaPublic[] = [
  {
    id: "30000000-0000-4000-8000-000000000001",
    name: { ar: "منطقة مسماة تجريبية", en: "Sample named area" },
    kind: "development",
    style: null,
    geometry: {
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [36.244, 33.4975],
            [36.25, 33.4975],
            [36.25, 33.5025],
            [36.244, 33.5025],
            [36.244, 33.4975],
          ],
        ],
      ],
    },
    label: [36.247, 33.5],
    bbox: [36.244, 33.4975, 36.25, 33.5025],
    area: 308_000,
  },
];

/** Sample project folder grouping the demo published layers. */
export const SAMPLE_LAYER_GROUPS: PublishedLayerGroup[] = [
  {
    id: "30000000-0000-4000-8000-000000000100",
    name: "Sample Master Plan",
    projectId: null,
    zIndex: 0,
  },
];

/** Sample published GIS layers (zoning with thematic hatch & hole, routes corridor, buildings). */
export const SAMPLE_LAYERS: PublishedLayer[] = [
  {
    id: "30000000-0000-4000-8000-000000000110",
    name: "Sample zoning",
    color: "#0f766e",
    kind: "zoning",
    groupId: "30000000-0000-4000-8000-000000000100",
    zIndex: 10,
    minZoom: 12,
    style: {
      color: "#0f766e",
      fillOpacity: 0.28,
      outlineColor: "#115e59",
      outlineWidth: 1.5,
      outlineStyle: "dashed",
      hatch: "diagonal",
      colorBy: "zone_code",
      rules: [
        {
          value: "R1",
          label: "Residential R1",
          color: "#2563eb",
          fillOpacity: 0.25,
          hatch: "diagonal",
        },
        {
          value: "C1",
          label: "Commercial C1",
          color: "#d97706",
          fillOpacity: 0.28,
          hatch: "crosshatch",
        },
      ],
    },
    fieldSchema: [
      {
        key: "zone_code",
        labelAr: "رمز التنظيم",
        labelEn: "Zoning code",
        type: "select",
        options: ["R1", "C1"],
        showToClients: true,
      },
      {
        key: "far",
        labelAr: "عامل الاستثمار",
        labelEn: "Floor area ratio",
        type: "number",
        showToClients: true,
      },
    ],
    features: [
      {
        id: "30000000-0000-4000-8000-000000000111",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [36.2448, 33.4986],
              [36.2485, 33.4986],
              [36.2485, 33.5012],
              [36.2448, 33.5012],
              [36.2448, 33.4986],
            ],
            [
              [36.2463, 33.4995],
              [36.2469, 33.4995],
              [36.2469, 33.5001],
              [36.2463, 33.5001],
              [36.2463, 33.4995],
            ],
          ],
        },
        name: "Sector R1-01",
        floors: null,
        use: null,
        area: 96_000,
        extraProperties: { zone_code: "R1", far: 2.4 },
      },
    ],
  },
  {
    id: "30000000-0000-4000-8000-000000000120",
    name: "Sample corridors",
    color: "#475569",
    kind: "routes",
    groupId: "30000000-0000-4000-8000-000000000100",
    zIndex: 15,
    minZoom: 12,
    style: {
      color: "#475569",
      fillOpacity: 0.45,
      outlineColor: "#1e293b",
      outlineWidth: 1.5,
      roadWidthMeters: 16,
      direction: "twoway",
    },
    features: [
      {
        id: "30000000-0000-4000-8000-000000000121",
        geometry: {
          type: "LineString",
          coordinates: [
            [36.2446, 33.499],
            [36.2488, 33.499],
          ],
        },
        name: "Boulevard 16m",
        floors: null,
        use: null,
        area: null,
      },
    ],
  },
  {
    id: "30000000-0000-4000-8000-000000000101",
    name: "Sample buildings",
    color: "#b45309",
    kind: "buildings",
    groupId: "30000000-0000-4000-8000-000000000100",
    zIndex: 20,
    minZoom: 14,
    style: {
      useCustomBuildingColor: true,
      color: "#b45309",
      outlineColor: "#78350f",
    },
    fieldSchema: [
      {
        key: "building_code",
        labelAr: "رمز المقسم",
        labelEn: "Plot code",
        type: "text",
        showToClients: true,
      },
    ],
    features: [
      {
        id: "30000000-0000-4000-8000-000000000102",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [36.2455, 33.4995],
              [36.2462, 33.4995],
              [36.2462, 33.5],
              [36.2455, 33.5],
              [36.2455, 33.4995],
            ],
          ],
        },
        name: "Sample tower A",
        floors: 12,
        use: "residential",
        area: 4300,
        extraProperties: { building_code: "T-01" },
      },
      {
        id: "30000000-0000-4000-8000-000000000103",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [36.2468, 33.4992],
              [36.2478, 33.4992],
              [36.2478, 33.4998],
              [36.2468, 33.4998],
              [36.2468, 33.4992],
            ],
          ],
        },
        name: "Sample block B",
        floors: 4,
        use: "commercial",
        area: 6200,
        extraProperties: { building_code: "B-02" },
      },
    ],
  },
];

/** Sample published basemap overrides for demo mode (never contains internal reason). */
export const SAMPLE_BASEMAP_OVERRIDES: PublishedBasemapOverride[] = [
  {
    id: "30000000-0000-4000-8000-000000000201",
    kind: "hide_building",
    sourceId: "osm-sample-9001",
    targetLayer: "building",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [36.2456, 33.4996],
          [36.246, 33.4996],
          [36.246, 33.4999],
          [36.2456, 33.4999],
          [36.2456, 33.4996],
        ],
      ],
    },
  },
  {
    id: "30000000-0000-4000-8000-000000000202",
    kind: "clear_zone",
    sourceId: null,
    targetLayer: "building",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [36.2452, 33.4991],
          [36.2481, 33.4991],
          [36.2481, 33.5003],
          [36.2452, 33.5003],
          [36.2452, 33.4991],
        ],
      ],
    },
  },
];

export function fixtureData(): PortalData {
  let rows: Row[] | undefined;
  const all = () => (rows ??= buildRows());
  return {
    search: async (query) => searchRows(all(), query),
    map: async (query) => ({
      pins: pinRows(all(), query).pins,
      shapes: shapeRows(all(), query).shapes,
    }),
    pins: async (query) => pinRows(all(), query),
    shapes: async (query) => shapeRows(all(), query),
    listing: async (id) => publicListing(all(), id),
    namedAreas: async () => ({ areas: structuredClone(SAMPLE_NAMED_AREAS) }),
    publishedLayers: async () => ({
      groups: structuredClone(SAMPLE_LAYER_GROUPS),
      layers: structuredClone(SAMPLE_LAYERS),
    }),
    basemapOverrides: async () => structuredClone(SAMPLE_BASEMAP_OVERRIDES),
    // Sample clients see everything, as under the seeded default package.
    myAccess: async () => ({ restricted: false, rules: FULL_ACCESS, until: null }),
    revealContact: async (id) =>
      all().find((row) => row.listing.id === id)?.listing.contact ?? null,
  };
}
