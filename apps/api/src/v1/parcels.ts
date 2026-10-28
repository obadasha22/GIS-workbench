import type { Hono } from "hono";
import { bboxSchema, idSchema } from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { publicCache } from "./listings";
import { publicParcel } from "./sql";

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

export function parcelRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/parcels", access("public"), async (c) => {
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
    publicCache(c, 60);
    return c.json({
      parcels: parcels.slice(0, PARCELS_LIMIT),
      truncated: parcels.length > PARCELS_LIMIT,
    });
  });

  app.get("/parcels/:id", access("public"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ parcel: unknown }>(
      `SELECT ${publicParcel("p")} AS parcel FROM realestate.parcels p
       WHERE p.id = $1 AND p.status = 'published'`,
      [id.data],
    );
    if (!row) return fail(c, "not_found", 404);
    publicCache(c, 60);
    return c.json(row.parcel);
  });
}
