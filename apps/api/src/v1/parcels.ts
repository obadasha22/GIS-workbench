import type { Hono } from "hono";
import {
  bboxSchema,
  idSchema,
  ownerNamesRequestSchema,
  RATE_LIMITS,
  RIGHT_TYPES,
} from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { caller, RATE_WINDOW, readBody } from "./input";
import { edgeCache } from "./cache";
import { memberCache } from "./listings";
import { localized, publicParcel } from "./sql";

export const PARCELS_LIMIT = 500;

/** The widest and tallest parcel box, in metres; the portal asks for parcels from zoom 15. */
export const PARCEL_BBOX_MAX_M = 3000;

/** A `w,s,e,n` box no larger than about 3 km × 3 km, or null. */
export function parcelBbox(text: string | undefined) {
  const box = bboxSchema.safeParse(text?.split(",").map(Number));
  if (!box.success) return null;
  const [w, s, e, n] = box.data;
  const width = (e - w) * 111_320 * Math.cos((((s + n) / 2) * Math.PI) / 180);
  const height = (n - s) * 110_574;
  return width <= PARCEL_BBOX_MAX_M && height <= PARCEL_BBOX_MAX_M ? box.data : null;
}

const RIGHT_ORDER = `ARRAY[${RIGHT_TYPES.map((t) => `'${t}'`).join(",")}]`;

// The current rights of a published parcel (not deleted, not ended) with their parties' names.
// The view is logged in the same statement, so no name is answered without its log row. The
// limit counts different parcels over the last day: asking again for the same parcel is logged
// but not counted twice.
const OWNER_NAMES = `WITH p AS (
    SELECT id FROM realestate.parcels WHERE id = $1 AND status = 'published'
  ), o AS (
    SELECT r.id, r.party_id, pa.kind, pa.name_ar, pa.name_en, r.type, r.shares
    FROM p JOIN realestate.rights r ON r.parcel_id = p.id
    JOIN realestate.parties pa ON pa.id = r.party_id
    WHERE r.deleted_at IS NULL AND pa.deleted_at IS NULL
      AND (r.end_date IS NULL OR r.end_date >= current_date)
  ), seen AS (
    SELECT count(DISTINCT parcel_id)::int AS n, COALESCE(bool_or(parcel_id = $1), false) AS again
    FROM realestate.owner_name_views
    WHERE viewer_id = $2 AND viewed_at > now() - ${RATE_WINDOW}
  ), ok AS (
    SELECT seen.again OR seen.n < ${RATE_LIMITS.ownerNameParcels} AS allowed FROM seen
  ), logged AS (
    INSERT INTO realestate.owner_name_views (viewer_id, parcel_id, party_ids, reason)
    SELECT $2, p.id, ARRAY(SELECT DISTINCT o.party_id FROM o ORDER BY 1), $3 FROM p, ok
    WHERE ok.allowed RETURNING id
  ) SELECT ok.allowed, COALESCE((SELECT json_agg(json_build_object('partyId', o.party_id,
      'kind', o.kind, 'name', ${localized("o.name")}, 'type', o.type, 'shares', o.shares)
      ORDER BY array_position(${RIGHT_ORDER}, o.type), o.shares DESC NULLS LAST, o.id) FROM o),
    '[]'::json) AS owners
  FROM p, ok`;

export function parcelRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/parcels", access("member"), edgeCache(), async (c) => {
    const box = parcelBbox(c.req.query("bbox"));
    if (!box) return fail(c, "invalid_input", 400);
    // One more than the limit tells the portal the answer was cut.
    const [row] = await c.get("db").query<{ parcels: unknown[] }>(
      `SELECT COALESCE(json_agg(parcel ORDER BY id), '[]'::json) AS parcels FROM (
        SELECT p.id, ${publicParcel("p")} AS parcel FROM realestate.parcels p
        WHERE p.status = 'published' AND ST_Intersects(p.geometry,
          ST_MakeEnvelope($1::float8, $2::float8, $3::float8, $4::float8, 4326))
        ORDER BY p.id LIMIT ${PARCELS_LIMIT + 1}
      ) x`,
      box,
    );
    const parcels = row?.parcels ?? [];
    memberCache(c, 60);
    return c.json({
      parcels: parcels.slice(0, PARCELS_LIMIT),
      truncated: parcels.length > PARCELS_LIMIT,
    });
  });

  app.get("/parcels/:id", access("member"), edgeCache(), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ parcel: unknown }>(
      `SELECT ${publicParcel("p")} AS parcel FROM realestate.parcels p
       WHERE p.id = $1 AND p.status = 'published'`,
      [id.data],
    );
    if (!row) return fail(c, "not_found", 404);
    memberCache(c, 60);
    return c.json(row.parcel);
  });

  app.post("/parcels/:id/owners", access("verified"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, ownerNamesRequestSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{
      allowed: boolean;
      owners: unknown[];
    }>(OWNER_NAMES, [id.data, caller(c).id, input.reason]);
    if (!row) return fail(c, "not_found", 404);
    if (!row.allowed) return fail(c, "rate_limited", 429);
    return c.json({ parcelId: id.data, owners: row.owners });
  });
}
