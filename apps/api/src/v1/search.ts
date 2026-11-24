import {
  type AccessRules,
  foldName,
  PINS_LIMIT,
  SHAPES_LIMIT,
  SHAPES_TOLERANCE_DEG,
  type Facet,
  type FacetCounts,
  type ListingSearchQuery,
} from "@damascus/shared";
import { iso } from "../db";
import { accessWhere, pricesShown } from "./client-access";
import { foldSql, localized, money, Params, point, position, shownLocation } from "./sql";

// The listing search (docs/api/realestate.md, "Search rules") as one SQL statement, so a
// search costs one Neon round trip. `base` holds the active listings that pass the filters
// without a facet (area, map bounds, drawn area, distance, text); `c` adds one flag per facet
// filter. Results use every flag, and each facet's counts use every flag but its own.

// Price facet buckets in USD; SYP buckets are these times the latest rate, rounded to two
// significant figures. Rent alone gets monthly-rent buckets.
export const PRICE_EDGES_USD = {
  sale: [0, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000],
  rent: [0, 100, 250, 500, 1_000, 2_500, 5_000],
} as const;
export function priceEdges(query: ListingSearchQuery): readonly number[] {
  const rentOnly = query.dealType?.length === 1 && query.dealType[0] === "rent";
  return rentOnly ? PRICE_EDGES_USD.rent : PRICE_EDGES_USD.sale;
}

/**
 * Words of the free text, folded like `search_folded`. Each must appear somewhere in the
 * listing's folded text (a substring, so "مزة" finds "المزة"); one-letter words are skipped.
 */
export function textWords(q: string | undefined): string[] {
  if (!q) return [];
  return foldName(q)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 2)
    .slice(0, 10);
}

const SORTS: Record<ListingSearchQuery["sort"], string> = {
  // Relevance is newest first: the smart search turns text into filters, it does not rank.
  relevance: "published_at DESC, id",
  newest: "published_at DESC, id",
  price_asc: "price_usd ASC NULLS LAST, published_at DESC, id",
  price_desc: "price_usd DESC NULLS LAST, published_at DESC, id",
  price_m2_asc: "price_usd / area_m2 ASC NULLS LAST, published_at DESC, id",
  area_desc: "area_m2 DESC, published_at DESC, id",
  distance: "distance_m ASC, published_at DESC, id",
};

function candidates(query: ListingSearchQuery, p: Params, access: AccessRules | null = null) {
  // A client sees only what their access allows (client-access.ts), counts included.
  const where = ["l.status IN ('active','under_offer')", accessWhere(access, p)];
  if (query.areaMin !== undefined) where.push(`l.area_m2 >= ${p.add(query.areaMin)}`);
  if (query.areaMax !== undefined) where.push(`l.area_m2 <= ${p.add(query.areaMax)}`);
  if (query.bbox) {
    const [w, s, e, n] = query.bbox.map((v) => `${p.add(v)}::float8`);
    where.push(`l.location && ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326)`);
  }
  if (query.polygon) {
    const ring = JSON.stringify({ type: "Polygon", coordinates: [query.polygon] });
    where.push(
      `ST_Intersects(l.location, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(${p.add(ring)}), 4326)))`,
    );
  }
  let distance = "NULL::float8";
  if (query.near && query.radiusM !== undefined) {
    const [lon, lat] = query.near.map((v) => `${p.add(v)}::float8`);
    const near = `ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)::geography`;
    // Matched on the stored point; the distance shown is from the point the portal shows.
    where.push(`ST_DWithin(l.location::geography, ${near}, ${p.add(query.radiusM)}::float8)`);
    distance = `ST_Distance((${shownLocation("l")})::geography, ${near})`;
  }
  // A cadastral reference, read from the text by the deterministic step in smart.ts.
  if (query.parcelNumber) where.push(`pa.parcel_number = ${p.add(query.parcelNumber)}`);
  if (query.cadastralZone)
    where.push(`${foldSql("pa.cadastral_zone")} = ${p.add(foldName(query.cadastralZone))}`);
  for (const word of textWords(query.q)) where.push(`l.search_folded LIKE ${p.add(`%${word}%`)}`);
  if (query.deadlineBefore !== undefined)
    where.push(`l.offer_deadline >= now()
      AND (l.offer_deadline AT TIME ZONE 'UTC')::date <= ${p.add(query.deadlineBefore)}::date`);

  const currency = p.add(query.currency);
  const list = (values: readonly string[] | undefined, test: (param: string) => string) =>
    values ? test(`${p.add(values)}::text[]`) : "true";
  const range = (column: string, min?: number, max?: number) => {
    const tests = [];
    if (min !== undefined) tests.push(`${column} >= ${p.add(min)}`);
    if (max !== undefined) tests.push(`${column} <= ${p.add(max)}`);
    return tests.length ? tests.join(" AND ") : "true";
  };
  const flags: Record<Facet, string> = {
    category: list(query.category, (v) => `category = ANY(${v})`),
    subtype: list(query.subtype, (v) => `subtype = ANY(${v})`),
    dealType: list(query.dealType, (v) => `deal_type = ANY(${v})`),
    offerMethod: list(query.offerMethod, (v) => `offer_method = ANY(${v})`),
    ownerKind: list(query.ownerKind, (v) => `owner_kind = ANY(${v})`),
    availability: list(query.availability, (v) => `availability = ANY(${v})`),
    legalClass: list(query.legalClass, (v) => `legal_class = ANY(${v})`),
    adminArea: list(query.adminArea, (v) => `areas && ${v}`),
    amenities: list(query.amenities, (v) => `amenities @> ${v}`),
    rooms: range("rooms", query.roomsMin, query.roomsMax),
    price: range("price_q", query.priceMin, query.priceMax),
  };

  const sql = `WITH RECURSIVE up(pcode, ancestor) AS (
      SELECT pcode, pcode FROM realestate.admin_areas
      UNION ALL
      SELECT up.pcode, a.parent_pcode FROM up
      JOIN realestate.admin_areas a ON a.pcode = up.ancestor WHERE a.parent_pcode IS NOT NULL
    ), fx AS (
      SELECT syp_per_usd::float8 AS rate FROM realestate.fx_rates ORDER BY day DESC LIMIT 1
    ), base AS (
      SELECT l.id, l.status, l.author_id, l.category, l.subtype, l.deal_type,
        l.title_ar, l.title_en, l.price_amount, l.price_currency, l.price_usd, l.shares_offered,
        l.rent_period,
        l.area_m2, l.rooms, l.amenities, l.location_precision, l.admin_area, l.published_at,
        ${shownLocation("l")} AS shown, ${distance} AS distance_m, pa.legal_class,
        l.offer_method, l.offer_deadline, l.availability, l.owner_kind,
        -- The outline the map may draw: never for an approximate location.
        CASE WHEN l.location_precision = 'approximate' THEN NULL ELSE pa.id END AS shape_id,
        -- The listing's area and every area holding it.
        ARRAY(SELECT up.ancestor FROM up WHERE up.pcode = l.admin_area) AS areas,
        CASE WHEN ${currency}::text = 'SYP' THEN round(l.price_usd * (SELECT rate FROM fx))
          ELSE l.price_usd END AS price_q
      FROM realestate.listings l
      LEFT JOIN realestate.building_units u ON u.id = l.unit_id AND u.deleted_at IS NULL
      LEFT JOIN realestate.parcels pa
        ON pa.id = COALESCE(l.parcel_id, u.parcel_id) AND pa.status = 'published'
      WHERE ${where.join(" AND ")}
    ), c AS (
      SELECT base.*, ${Object.entries(flags)
        .map(([facet, test]) => `(${test}) IS TRUE AS f_${facet}`)
        .join(", ")}
      FROM base
    )`;
  const matching = (except?: Facet) =>
    Object.keys(flags)
      .filter((facet) => facet !== except)
      .map((facet) => `f_${facet}`)
      .join(" AND ");
  return { sql, matching, currency };
}

/**
 * A saved search's new matches for its daily alert: how many listings matching `query` were
 * first published inside (`since`, `until`], and the newest of them.
 */
export function newMatchesSql(query: ListingSearchQuery, p: Params, since: string, until: string) {
  const { sql, matching } = candidates(query, p);
  return `${sql} SELECT count(*)::int AS n,
      (array_agg(id ORDER BY published_at DESC, id))[1] AS newest
    FROM c WHERE ${matching()} AND published_at > ${since} AND published_at <= ${until}`;
}

/** A result card (`listingCardSchema`) from a row of `c`; no price without price access. */
const card = (
  prices: boolean,
) => `json_build_object('id', id, 'category', category, 'subtype', subtype,
  'dealType', deal_type, 'status', status, 'offerMethod', offer_method,
  'offerDeadline', ${iso("offer_deadline")}, 'availability', availability,
  'ownerKind', owner_kind, 'title', ${localized("title")},
  'price', ${prices ? money("price_amount", "price_currency") : "NULL"},
  'sharesOffered', shares_offered, 'rentPeriod', rent_period,
  'areaM2', area_m2, 'rooms', rooms, 'location', ${point("shown")},
  'locationPrecision', location_precision, 'legalClass', legal_class, 'adminArea', admin_area,
  'coverKey', (SELECT m.key FROM realestate.media m WHERE m.owner_type = 'listing'
    AND m.owner_id = c.id AND m.kind = 'photo' AND m.visibility = 'public'
    AND m.deleted_at IS NULL ORDER BY m.position, m.id LIMIT 1),
  'agentVerified', COALESCE((SELECT u.agent_verified FROM realestate.users u
    WHERE u.id = c.author_id), false),
  'publishedAt', ${iso("published_at")}, 'distanceM', distance_m)`;

/** What each facet counts by, and where its rows come from. */
const FACET_KEYS: Record<Exclude<Facet, "price">, { from: string; key: string; where?: string }> = {
  category: { from: "c", key: "category" },
  subtype: { from: "c", key: "subtype" },
  dealType: { from: "c", key: "deal_type" },
  offerMethod: { from: "c", key: "offer_method" },
  ownerKind: { from: "c", key: "owner_kind" },
  availability: { from: "c", key: "availability" },
  legalClass: { from: "c", key: "legal_class", where: "legal_class IS NOT NULL" },
  adminArea: { from: "c, unnest(c.areas) AS t(area)", key: "t.area" },
  amenities: { from: "c, unnest(c.amenities) AS t(code)", key: "t.code" },
  rooms: {
    from: "c",
    key: "CASE WHEN rooms >= 5 THEN '5+' ELSE rooms::text END",
    where: "rooms IS NOT NULL",
  },
};

export function searchSql(query: ListingSearchQuery, access: AccessRules | null = null) {
  const p = new Params();
  const { sql, matching, currency } = candidates(query, p, access);
  const offset = (query.page - 1) * query.pageSize;
  const facets = Object.entries(FACET_KEYS).map(([facet, f]) => {
    const where = [matching(facet as Facet), ...(f.where ? [f.where] : [])].join(" AND ");
    return `(SELECT COALESCE(json_object_agg(k, n), '{}'::json) FROM (
        SELECT ${f.key} AS k, count(*)::int AS n FROM ${f.from} WHERE ${where} GROUP BY 1
      ) x) AS "${facet}"`;
  });
  const edges = p.add(priceEdges(query));
  const text = `${sql}, price_edges AS (
      SELECT CASE WHEN ${currency}::text = 'USD' THEN ${edges}::float8[] ELSE (
        SELECT array_agg(CASE WHEN e = 0 THEN 0
          ELSE round((e * rate / 10 ^ (floor(log(e * rate)) - 1))::numeric)::float8
            * 10 ^ (floor(log(e * rate)) - 1)
          END ORDER BY o)
        FROM fx, unnest(${edges}::float8[]) WITH ORDINALITY AS t(e, o)
      ) END AS edges
    )
    SELECT (SELECT count(*)::int FROM c WHERE ${matching()}) AS total,
      COALESCE((SELECT json_agg(card ORDER BY ord) FROM (
        SELECT ${card(pricesShown(access))} AS card, row_number() OVER (ORDER BY ${SORTS[query.sort]}) AS ord
        FROM c WHERE ${matching()} ORDER BY ${SORTS[query.sort]}
        LIMIT ${p.add(query.pageSize)} OFFSET ${p.add(offset)}
      ) i), '[]'::json) AS items,
      ${facets.join(",\n      ")},
      to_json((SELECT edges FROM price_edges)) AS "priceEdges",
      (SELECT COALESCE(json_object_agg(b, n), '{}'::json) FROM (
        SELECT width_bucket(price_q, (SELECT edges FROM price_edges)) AS b, count(*)::int AS n
        FROM c WHERE ${matching("price")} AND price_q IS NOT NULL GROUP BY 1
      ) x) AS "priceCounts"`;
  return { text, params: p.values };
}

export type SearchRow = Omit<FacetCounts, "price"> & {
  total: number;
  items: unknown[];
  priceEdges: number[] | null;
  priceCounts: Record<string, number>;
};

/** Price buckets from the edges in the query currency and the counts per bucket number. */
export function priceBuckets(edges: number[] | null, counts: Record<string, number>) {
  if (!edges) return [];
  return edges.map((edge, i) => {
    const next = edges[i + 1];
    return {
      min: Math.round(edge),
      max: next === undefined ? null : Math.round(next),
      count: counts[String(i + 1)] ?? 0,
    };
  });
}

/** The pins of a search; `rows` gives the compact rows of `listingPinRowSchema`. */
export function pinsSql(
  query: ListingSearchQuery,
  access: AccessRules | null = null,
  { rows = false } = {},
) {
  const p = new Params();
  const { sql, matching } = candidates(query, p, access);
  const shown = pricesShown(access);
  const price = shown ? money("price_amount", "price_currency") : "NULL";
  const pin = rows
    ? `json_build_array(id, round(ST_X(shown)::numeric, 5), round(ST_Y(shown)::numeric, 5),
      category, deal_type, offer_method, owner_kind, ${shown ? "price_amount" : "NULL"},
      ${shown ? "price_currency" : "NULL"}, shape_id)`
    : `json_build_object('id', id, 'position', ${position("shown")},
      'category', category, 'dealType', deal_type, 'offerMethod', offer_method,
      'ownerKind', owner_kind, 'price', ${price}, 'parcelId', shape_id)`;
  // One more than the limit tells the portal the answer was cut.
  const text = `${sql}
    SELECT COALESCE(json_agg(${pin} ORDER BY published_at DESC, id), '[]'::json) AS pins
    FROM (SELECT * FROM c WHERE ${matching()} ORDER BY published_at DESC, id
      LIMIT ${p.add(PINS_LIMIT + 1)}) x`;
  return { text, params: p.values };
}

/** Outlines of the matching listings' published parcels (`listingShapesSchema`). */
export function shapesSql(query: ListingSearchQuery, access: AccessRules | null = null) {
  const p = new Params();
  const { sql, matching } = candidates(query, p, access);
  const tolerance = p.add(SHAPES_TOLERANCE_DEG);
  const text = `${sql}
    SELECT COALESCE(json_agg(json_build_object('listingId', x.id, 'parcelId', x.shape_id,
      'ownerKind', x.owner_kind, 'dealType', x.deal_type,
      'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(pa.geometry, ${tolerance}::float8), 6)::json)
      ORDER BY x.published_at DESC, x.id), '[]'::json) AS shapes
    FROM (SELECT * FROM c WHERE ${matching()} AND shape_id IS NOT NULL
      ORDER BY published_at DESC, id LIMIT ${p.add(SHAPES_LIMIT + 1)}) x
    JOIN realestate.parcels pa ON pa.id = x.shape_id`;
  return { text, params: p.values };
}
