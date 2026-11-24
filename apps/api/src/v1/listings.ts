import type { Context, Hono } from "hono";
import {
  idSchema,
  listingQueryFromParams,
  listingQueryToParams,
  listingSearchQuerySchema,
  PINS_LIMIT,
  PUBLIC_LISTING_STATUSES,
  REGION_BBOX,
  SHAPES_LIMIT,
  type ListingSearchQuery,
} from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { edgeCache } from "./cache";
import { accessWhere, contactShown, pricesShown, withoutPrices } from "./client-access";
import { fail } from "./errors";
import { offerFields } from "./records";
import { pinsSql, priceBuckets, searchSql, shapesSql, type SearchRow } from "./search";
import { smartQuery } from "./smart";
import {
  day,
  localized,
  money,
  Params,
  point,
  publicMedia,
  publicParcel,
  shownLocation,
} from "./sql";

const PUBLIC_STATUSES = PUBLIC_LISTING_STATUSES.map((s) => `'${s}'`).join(",");

/** Member answers: private cache with max-age. */
export function memberCache(c: Context, seconds: number) {
  c.header("Cache-Control", `private, max-age=${seconds}`);
}
export const publicCache = memberCache;

/** The edge-cache key of a search: its canonical URL form, or null when the query is invalid. */
const canonicalSearch = edgeCache((url) => {
  const query = listingSearchQuerySchema.safeParse(listingQueryFromParams(url.searchParams));
  return query.success ? `${url.origin}${url.pathname}?${listingQueryToParams(query.data)}` : null;
});

/** The search as asked, less the price filter and sort for a client without price access. */
function searchQuery(c: Context<V1Env>) {
  const parsed = listingSearchQuerySchema.safeParse(
    listingQueryFromParams(new URL(c.req.url).searchParams),
  );
  if (!parsed.success || pricesShown(c.get("clientAccess"))) return parsed;
  return { ...parsed, data: withoutPrices(parsed.data) };
}

/** The smart search's reading of `q`; prices read from the text are dropped without price access. */
async function smartSearch(c: Context<V1Env>, asked: ListingSearchQuery) {
  const found = await smartQuery(c.env.AI, c.get("db"), asked);
  if (pricesShown(c.get("clientAccess"))) return found;
  const {
    priceMin: _min,
    priceMax: _max,
    currency: _currency,
    ...interpreted
  } = found.interpreted ?? {};
  return {
    query: withoutPrices(found.query),
    interpreted: found.interpreted && Object.keys(interpreted).length ? interpreted : null,
  };
}

// The listing page. Approximate listings keep their rounded point and leave out the parcel and
// unit, whose shapes and positions would show the exact place. A client sees only a listing
// their access allows, without its price or contact when those are off.
const listingPage = (
  prices: boolean,
  contact: boolean,
  allowed: string,
) => `SELECT json_build_object('id', l.id, 'status', l.status,
    'category', l.category, 'subtype', l.subtype, 'dealType', l.deal_type,
    'title', ${localized("l.title")}, 'description', ${localized("l.description")},
    'price', ${prices ? money("l.price_amount", "l.price_currency") : "NULL"},
    'sharesOffered', l.shares_offered,
    'rentPeriod', l.rent_period,
    'negotiable', l.negotiable, 'areaM2', l.area_m2, 'rooms', l.rooms,
    'bathrooms', l.bathrooms, 'floor', l.floor, 'buildYear', l.build_year,
    'titleDocument', l.title_document, 'amenities', to_json(l.amenities),
    'parcelId', CASE WHEN a.approx THEN NULL ELSE l.parcel_id END,
    'unitId', CASE WHEN a.approx THEN NULL ELSE l.unit_id END,
    'projectId', l.project_id,
    'location', ${point(shownLocation("l"))}, 'locationPrecision', l.location_precision,
    'validFrom', ${day("l.valid_from")}, 'validUntil', ${day("l.valid_until")},
    'publishedAt', ${iso("l.published_at")}, 'updatedAt', ${iso("l.updated_at")},
    'adminArea', l.admin_area, 'contactName', ${contact ? "l.contact_name" : "''"},
    'contactWhatsapp', ${contact ? "l.contact_whatsapp" : "false"},
    'agency', CASE WHEN ag.id IS NULL THEN NULL ELSE json_build_object('id', ag.id,
      'name', ${localized("ag.name")}, 'verified', ag.verified) END,
    'agentVerified', COALESCE(author.agent_verified, false),
    'media', ${publicMedia("listing", "l.id")},
    'parcel', CASE WHEN a.approx OR pa.id IS NULL THEN NULL ELSE ${publicParcel("pa")} END,
    ${offerFields("l")},
    -- A public owner is named; a private owner never is, whatever party is linked.
    'owner', json_build_object('kind', l.owner_kind,
      'name', CASE WHEN l.owner_kind = 'private' THEN NULL ELSE ${localized("op.name")} END)
  ) AS listing
  FROM realestate.listings l
  CROSS JOIN LATERAL (SELECT l.location_precision = 'approximate' AS approx) a
  LEFT JOIN realestate.agencies ag ON ag.id = l.agency_id
  LEFT JOIN realestate.users author ON author.id = l.author_id
  LEFT JOIN realestate.building_units u ON u.id = l.unit_id AND u.deleted_at IS NULL
  LEFT JOIN realestate.parcels pa
    ON pa.id = COALESCE(l.parcel_id, u.parcel_id) AND pa.status = 'published'
  LEFT JOIN realestate.parties op ON op.id = l.owner_party_id AND op.deleted_at IS NULL
  WHERE l.id = $1 AND l.status IN (${PUBLIC_STATUSES}) AND ${allowed}`;

// A project is public while a project listing for it is (one the client's access allows).
const projectPage = (
  prices: boolean,
  allowed: string,
) => `SELECT json_build_object('id', pr.id, 'name', ${localized("pr.name")},
    'description', ${localized("pr.description")},
    'developerName', ${localized("pr.developer_name")}, 'stage', pr.stage,
    'location', ${point("pr.location")}, 'footprint', ST_AsGeoJSON(pr.footprint)::json,
    'parcelIds', COALESCE((SELECT json_agg(pp.parcel_id ORDER BY pp.parcel_id)
      FROM realestate.project_parcels pp JOIN realestate.parcels pa ON pa.id = pp.parcel_id
      WHERE pp.project_id = pr.id AND pa.status = 'published'), '[]'::json),
    'deliveryDate', ${day("pr.delivery_date")}, 'unitsTotal', pr.units_total,
    'paymentPlan', ${localized("pr.payment_plan")},
    'units', COALESCE((SELECT json_agg(json_build_object('id', pu.id,
        'projectId', pu.project_id, 'label', pu.label, 'subtype', pu.subtype,
        'floor', pu.floor, 'areaM2', pu.area_m2, 'rooms', pu.rooms,
        'price', ${prices ? money("pu.price_amount", "pu.price_currency") : "NULL"},
        'availability', pu.availability, 'buildingSourceId', pu.building_source_id)
        ORDER BY pu.label)
      FROM realestate.project_units pu
      WHERE pu.project_id = pr.id AND pu.deleted_at IS NULL), '[]'::json),
    'media', ${publicMedia("project", "pr.id")}, 'updatedAt', ${iso("pr.updated_at")}
  ) AS project
  FROM realestate.projects pr
  WHERE pr.id = $1 AND EXISTS (SELECT 1 FROM realestate.listings l WHERE l.project_id = pr.id
    AND l.deal_type = 'project' AND l.status IN (${PUBLIC_STATUSES}) AND ${allowed})`;

export function listingRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/listings/search", access("member"), canonicalSearch, async (c) => {
    const parsed = searchQuery(c);
    if (!parsed.success) return fail(c, "invalid_input", 400);
    const { query, interpreted } = await smartSearch(c, parsed.data);
    const rules = c.get("clientAccess");
    const { text, params } = searchSql(query, rules);
    const [row] = await c.get("db").query<SearchRow>(text, params);
    if (!row) throw new Error("search_failed");
    const { total, items, priceEdges, priceCounts, ...facets } = row;
    memberCache(c, 60);
    return c.json({
      total,
      page: query.page,
      pageSize: query.pageSize,
      items,
      facets: { ...facets, price: pricesShown(rules) ? priceBuckets(priceEdges, priceCounts) : [] },
      interpreted,
    });
  });

  app.get("/listings/pins", access("member"), canonicalSearch, async (c) => {
    const parsed = searchQuery(c);
    if (!parsed.success) return fail(c, "invalid_input", 400);
    // The same reading of `q` as the list, so the map shows the same listings.
    const { query } = await smartSearch(c, parsed.data);
    const { text, params } = pinsSql(query, c.get("clientAccess"));
    const [row] = await c.get("db").query<{ pins: unknown[] }>(text, params);
    const pins = row?.pins ?? [];
    memberCache(c, 60);
    return c.json({ pins: pins.slice(0, PINS_LIMIT), truncated: pins.length > PINS_LIMIT });
  });

  // Pins and outlines in one answer; the two routes above stay until V4-9.
  app.get("/listings/map", access("member"), canonicalSearch, async (c) => {
    const parsed = searchQuery(c);
    if (!parsed.success) return fail(c, "invalid_input", 400);
    const { query } = await smartSearch(c, parsed.data);
    // Outlines always take a box; without one in the query they cover the whole region, as
    // the client's own shapes call does. Pins keep the query's box when it has one, and come
    // as compact rows (`listingPinRowSchema`).
    const rules = c.get("clientAccess");
    const pinsParams = pinsSql(query, rules, { rows: true });
    const shapesParams = shapesSql({ ...query, bbox: query.bbox ?? [...REGION_BBOX] }, rules);
    const db = c.get("db");
    const [[pinRow], [shapeRow]] = await Promise.all([
      db.query<{ pins: unknown[] }>(pinsParams.text, pinsParams.params),
      db.query<{ shapes: unknown[] }>(shapesParams.text, shapesParams.params),
    ]);
    memberCache(c, 60);
    return c.json({
      pins: (pinRow?.pins ?? []).slice(0, PINS_LIMIT),
      shapes: (shapeRow?.shapes ?? []).slice(0, SHAPES_LIMIT),
    });
  });

  // Outlines for the map: the same filters as the list, inside a required box.
  app.get("/listings/shapes", access("member"), canonicalSearch, async (c) => {
    const parsed = searchQuery(c);
    if (!parsed.success || !parsed.data.bbox) return fail(c, "invalid_input", 400);
    const { query } = await smartSearch(c, parsed.data);
    const { text, params } = shapesSql(query, c.get("clientAccess"));
    const [row] = await c.get("db").query<{ shapes: unknown[] }>(text, params);
    const shapes = row?.shapes ?? [];
    memberCache(c, 60);
    return c.json({
      shapes: shapes.slice(0, SHAPES_LIMIT),
      truncated: shapes.length > SHAPES_LIMIT,
    });
  });

  app.get("/listings/:id", access("member"), edgeCache(), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const rules = c.get("clientAccess");
    const p = new Params();
    p.add(id.data);
    const text = listingPage(pricesShown(rules), contactShown(rules), accessWhere(rules, p));
    const [row] = await c.get("db").query<{ listing: unknown }>(text, p.values);
    if (!row) return fail(c, "not_found", 404);
    memberCache(c, 300);
    return c.json(row.listing);
  });

  app.get("/projects/:id", access("member"), edgeCache(), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const rules = c.get("clientAccess");
    const p = new Params();
    p.add(id.data);
    const text = projectPage(pricesShown(rules), accessWhere(rules, p));
    const [row] = await c.get("db").query<{ project: unknown }>(text, p.values);
    if (!row) return fail(c, "not_found", 404);
    memberCache(c, 300);
    return c.json(row.project);
  });
}
