import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { neon } from "@neondatabase/serverless";
import {
  featureInputSchema,
  layerInputSchema,
  layerSchema,
  featureSchema,
  mapIdSchema,
} from "@damascus/shared";
import { authenticate, type Identity, type MapBindings } from "./auth";

type Environment = { Bindings: MapBindings; Variables: { member: Identity } };
export const mapRoutes = new Hono<Environment>();
mapRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  return cors({
    origin: (origin) =>
      (c.env.WEB_ORIGINS ?? "")
        .split(",")
        .map((s) => s.trim())
        .includes(origin)
        ? origin
        : undefined,
    allowMethods: ["GET", "PUT", "OPTIONS"],
    allowHeaders: ["Authorization", "Content-Type"],
    maxAge: 600,
  })(c, next);
});
mapRoutes.use(
  "*",
  bodyLimit({ maxSize: 128 * 1024, onError: (c) => c.json({ error: "payload_too_large" }, 413) }),
);
mapRoutes.use("*", async (c, next) => {
  if (!c.env.DATABASE_URL || !c.env.NEON_AUTH_URL) return c.json({ error: "setup_required" }, 503);
  const member = await authenticate(c.req.header("Authorization"), c.env);
  if (!member) return c.json({ error: "access_denied" }, 403);
  if (c.req.method !== "GET" && member.role !== "editor")
    return c.json({ error: "read_only" }, 403);
  c.set("member", member);
  await next();
});
mapRoutes.onError(() => {
  // Never log database errors: they can contain queries, credentials, or private attributes.
  console.error(JSON.stringify({ event: "map_request_failed" }));
  return Response.json(
    { error: "storage_unavailable" },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
});

mapRoutes.get("/map", async (c) => {
  const sql = neon(c.env.DATABASE_URL, { fetchOptions: { signal: AbortSignal.timeout(10000) } });
  const [layers, features] = await sql.transaction(
    [
      sql`SELECT id, name, color, version, updated_at AS "updatedAt" FROM gis.layers ORDER BY id LIMIT 101`,
      sql`SELECT id, layer_id AS "layerId", ST_AsGeoJSON(geometry)::json AS geometry,
      properties, version, updated_at AS "updatedAt" FROM gis.features ORDER BY id LIMIT 1001`,
    ],
    { isolationLevel: "RepeatableRead", readOnly: true },
  );
  if (!layers || !features) throw new Error("incomplete_map_snapshot");
  if (layers.length > 100 || features.length > 1000) return c.json({ error: "map_limit" }, 413);
  return c.json({
    role: c.get("member").role,
    layers: layers.map((r) => layerSchema.parse(r)),
    features: features.map((r) => featureSchema.parse(r)),
  });
});

mapRoutes.put("/layers/:id", async (c) => {
  const id = c.req.param("id");
  if (!mapIdSchema.safeParse(id).success) return c.json({ error: "invalid_input" }, 400);
  const parsed = layerInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
  const { name, color, version } = parsed.data;
  const sql = neon(c.env.DATABASE_URL, { fetchOptions: { signal: AbortSignal.timeout(10000) } });
  const actor = c.get("member").id;
  const rows = await sql`WITH changed AS (
    INSERT INTO gis.layers (id,name,color,updated_by)
    SELECT ${id}::uuid,${name},${color},${actor} WHERE ${version} = 0
    ON CONFLICT(id) DO NOTHING RETURNING *
  ), updated AS (
    UPDATE gis.layers SET name=${name},color=${color},version=version+1,updated_at=now(),updated_by=${actor}
    WHERE id=${id}::uuid AND version=${version} AND ${version}>0 RETURNING *
  ), result AS (SELECT * FROM changed UNION ALL SELECT * FROM updated), history AS (
    INSERT INTO gis.history(entity_type,entity_id,version,snapshot,actor_id)
    SELECT 'layer',id,version,to_jsonb(result),${actor} FROM result
  ) SELECT id,name,color,version,updated_at AS "updatedAt" FROM result`;
  if (!rows[0]) return c.json({ error: "conflict" }, 409);
  return c.json(layerSchema.parse(rows[0]));
});

mapRoutes.put("/features/:id", async (c) => {
  const id = c.req.param("id");
  if (!mapIdSchema.safeParse(id).success) return c.json({ error: "invalid_input" }, 400);
  const parsed = featureInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
  const { layerId, geometry, properties, version } = parsed.data;
  const sql = neon(c.env.DATABASE_URL, { fetchOptions: { signal: AbortSignal.timeout(10000) } });
  const actor = c.get("member").id;
  const rows = await sql`WITH changed AS (
    INSERT INTO gis.features(id,layer_id,geometry,properties,updated_by)
    SELECT ${id}::uuid,${layerId}::uuid,ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}),4326),${JSON.stringify(properties)}::jsonb,${actor}
    WHERE ${version}=0 AND EXISTS(SELECT 1 FROM gis.layers WHERE id=${layerId}::uuid)
    ON CONFLICT(id) DO NOTHING RETURNING *
  ), updated AS (
    UPDATE gis.features SET layer_id=${layerId}::uuid,geometry=ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}),4326),
      properties=${JSON.stringify(properties)}::jsonb,version=version+1,updated_at=now(),updated_by=${actor}
    WHERE id=${id}::uuid AND version=${version} AND ${version}>0
      AND EXISTS(SELECT 1 FROM gis.layers WHERE id=${layerId}::uuid) RETURNING *
  ), result AS (SELECT * FROM changed UNION ALL SELECT * FROM updated), history AS (
    INSERT INTO gis.history(entity_type,entity_id,version,snapshot,actor_id)
    SELECT 'feature',id,version,to_jsonb(result),${actor} FROM result
  ) SELECT id,layer_id AS "layerId",ST_AsGeoJSON(geometry)::json AS geometry,properties,version,updated_at AS "updatedAt" FROM result`;
  if (!rows[0]) return c.json({ error: "conflict" }, 409);
  return c.json(featureSchema.parse(rows[0]));
});
