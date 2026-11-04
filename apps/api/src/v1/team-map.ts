import type { Hono } from "hono";
import {
  layerAllowed,
  buildingFloors,
  buildingUse,
  featureInputSchema,
  hasAccess,
  layerInputSchema,
  mapIdSchema,
  type PublishedLayer,
} from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { caller, readBody } from "./input";
import { Params } from "./sql";

// The team map (shared layers plan, migration 009): layers of points, lines and shapes the team
// draws at /admin/map, the same for every member of staff. Staff read it; editors draw; showing a
// layer on the members' map, or deleting one that is shown, takes a supervisor. A deleted layer or
// shape keeps its row, marked, so undo can bring it back; every version goes to gis.history.

const MAX_LAYERS = 100;
const MAX_FEATURES = 1000;

const layerRecord = (a: string) => `json_build_object('id', ${a}.id, 'name', ${a}.name,
  'color', ${a}.color, 'kind', ${a}.kind, 'published', ${a}.published, 'version', ${a}.version,
  'updatedAt', ${iso(`${a}.updated_at`)})`;
const featureRecord = (a: string) => `json_build_object('id', ${a}.id, 'layerId', ${a}.layer_id,
  'geometry', ST_AsGeoJSON(${a}.geometry, 7)::json, 'properties', ${a}.properties,
  'published', ${a}.published, 'version', ${a}.version, 'updatedAt', ${iso(`${a}.updated_at`)})`;

/** The history row for each row a CTE wrote; a deleted one is marked in its snapshot. */
const historyRows = (entity: "layer" | "feature", cte: string, actor: string) =>
  `SELECT '${entity}', ${cte}.id, ${cte}.version,
    (${entity === "layer" ? layerRecord(cte) : featureRecord(cte)})::jsonb
      || jsonb_build_object('deleted', ${cte}.deleted_at IS NOT NULL),
    ${actor} FROM ${cte}`;

/** One write `w` with its history row, answering the written record (none: a stale version). */
function written(entity: "layer" | "feature", write: string, actor: string) {
  return `WITH w AS (${write}),
    h AS (INSERT INTO gis.history (entity_type, entity_id, version, snapshot, actor_id)
      ${historyRows(entity, "w", actor)})
    SELECT (${entity === "layer" ? layerRecord("w") : featureRecord("w")}) AS record FROM w`;
}

const LIVE_LAYER = (layer: string) =>
  `EXISTS (SELECT 1 FROM gis.layers WHERE id = ${layer} AND deleted_at IS NULL)`;

/** A version in `?version=`, for a delete. */
function versionQuery(value: string | undefined): number | null {
  const version = Number(value);
  return Number.isInteger(version) && version >= 1 ? version : null;
}

export function teamMapRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/manage/map", access("staff_read"), async (c) => {
    const user = caller(c);
    const [row] = await c.get("db").query<{ layers: unknown[]; features: unknown[] }>(
      `SELECT
        (SELECT coalesce(json_agg(${layerRecord("l")} ORDER BY l.id), '[]')
          FROM (SELECT * FROM gis.layers WHERE deleted_at IS NULL ORDER BY id
            LIMIT ${MAX_LAYERS + 1}) l) AS layers,
        (SELECT coalesce(json_agg(${featureRecord("f")} ORDER BY f.id), '[]')
          FROM (SELECT * FROM gis.features WHERE deleted_at IS NULL AND ${LIVE_LAYER("layer_id")}
            ORDER BY id LIMIT ${MAX_FEATURES + 1}) f) AS features`,
    );
    const layers = row?.layers ?? [];
    const features = row?.features ?? [];
    if (layers.length > MAX_LAYERS || features.length > MAX_FEATURES)
      return fail(c, "payload_too_large", 413);
    return c.json({
      role: hasAccess(user, "editor") ? "editor" : "viewer",
      canPublish: hasAccess(user, "supervisor"),
      layers,
      features,
    });
  });

  app.put("/manage/map/layers/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, layerInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{ published: boolean; deleted: boolean }>(
      `SELECT published, deleted_at IS NOT NULL AS deleted FROM gis.layers WHERE id = $1`,
      [id.data],
    );
    // A live layer shown to members stays a supervisor's call; a new or deleted one is not shown.
    const shown = current && !current.deleted ? current.published : false;
    if (input.published !== shown && !hasAccess(user, "supervisor"))
      return fail(c, "access_denied", 403);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const fields = {
      name: `${p.add(input.name)}::text`,
      color: `${p.add(input.color)}::text`,
      kind: `${p.add(input.kind)}::text`,
      published: `${p.add(input.published)}::boolean`,
    };
    const key = `${p.add(id.data)}::uuid`;
    const set = Object.entries(fields)
      .map(([column, value]) => `${column} = ${value}`)
      .join(", ");
    // Version 0 makes the layer, or brings a deleted one back; any other must match a live one.
    const write = !current
      ? `INSERT INTO gis.layers (id, ${Object.keys(fields).join(", ")}, updated_by)
          SELECT ${key}, ${Object.values(fields).join(", ")}, ${actor}
          WHERE ${p.add(input.version)}::int = 0
          ON CONFLICT (id) DO NOTHING RETURNING *`
      : `UPDATE gis.layers SET ${set}, deleted_at = NULL, version = version + 1,
          updated_at = now(), updated_by = ${actor}
          WHERE id = ${key} AND ${
            current.deleted
              ? `deleted_at IS NOT NULL AND ${p.add(input.version)}::int = 0`
              : `deleted_at IS NULL AND version = ${p.add(input.version)}::int`
          } RETURNING *`;
    const [row] = await db.query<{ record: unknown }>(written("layer", write, actor), p.values);
    if (!row?.record) return fail(c, "conflict", 409);
    return c.json(row.record);
  });

  app.put("/manage/map/features/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, featureInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{ published: boolean; deleted: boolean }>(
      `SELECT published, deleted_at IS NOT NULL AS deleted FROM gis.features WHERE id = $1`,
      [id.data],
    );
    // Like a layer: showing a shape to members, or hiding it, is a supervisor's call. Left out,
    // a live shape keeps its state.
    const shown = current && !current.deleted ? current.published : false;
    const published = input.published ?? shown;
    if (published !== shown && !hasAccess(user, "supervisor")) return fail(c, "access_denied", 403);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const layer = `${p.add(input.layerId)}::uuid`;
    const fields = {
      layer_id: layer,
      geometry: `ST_SetSRID(ST_GeomFromGeoJSON(${p.add(JSON.stringify(input.geometry))}::text), 4326)`,
      properties: `${p.add(JSON.stringify(input.properties))}::jsonb`,
      published: `${p.add(published)}::boolean`,
    };
    const key = `${p.add(id.data)}::uuid`;
    const write = !current
      ? `INSERT INTO gis.features (id, ${Object.keys(fields).join(", ")}, updated_by)
          SELECT ${key}, ${Object.values(fields).join(", ")}, ${actor}
          WHERE ${p.add(input.version)}::int = 0 AND ${LIVE_LAYER(layer)}
          ON CONFLICT (id) DO NOTHING RETURNING *`
      : `UPDATE gis.features SET ${Object.entries(fields)
          .map(([column, value]) => `${column} = ${value}`)
          .join(", ")}, deleted_at = NULL, version = version + 1,
          updated_at = now(), updated_by = ${actor}
          WHERE id = ${key} AND ${LIVE_LAYER(layer)} AND ${
            current.deleted
              ? `deleted_at IS NOT NULL AND ${p.add(input.version)}::int = 0`
              : `deleted_at IS NULL AND version = ${p.add(input.version)}::int`
          } RETURNING *`;
    const [row] = await db.query<{ record: unknown }>(written("feature", write, actor), p.values);
    if (!row?.record) return fail(c, "conflict", 409);
    return c.json(row.record);
  });

  app.delete("/manage/map/features/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const version = versionQuery(c.req.query("version"));
    if (!id.success || version === null) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{ published: boolean }>(
      `SELECT published FROM gis.features WHERE id = $1 AND deleted_at IS NULL`,
      [id.data],
    );
    if (current?.published && !hasAccess(user, "supervisor")) return fail(c, "access_denied", 403);
    const [row] = await db.query<{ record: unknown }>(
      written(
        "feature",
        `UPDATE gis.features SET deleted_at = now(), version = version + 1, updated_at = now(),
          updated_by = $1 WHERE id = $2 AND version = $3 AND deleted_at IS NULL RETURNING *`,
        "$1::text",
      ),
      [user.id, id.data, version],
    );
    if (!row?.record) return fail(c, "conflict", 409);
    return c.body(null, 204);
  });

  // A layer goes with its shapes; each gets its own history row.
  app.delete("/manage/map/layers/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const version = versionQuery(c.req.query("version"));
    if (!id.success || version === null) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    // A layer shown to members, or holding a shape shown on its own, takes a supervisor.
    const [current] = await db.query<{ shown: boolean }>(
      `SELECT l.published OR EXISTS (SELECT 1 FROM gis.features f WHERE f.layer_id = l.id
          AND f.published AND f.deleted_at IS NULL) AS shown
        FROM gis.layers l WHERE l.id = $1 AND l.deleted_at IS NULL`,
      [id.data],
    );
    if (current?.shown && !hasAccess(user, "supervisor")) return fail(c, "access_denied", 403);
    const [row] = await db.query<{ deleted: number }>(
      `WITH w AS (UPDATE gis.layers SET deleted_at = now(), version = version + 1,
          updated_at = now(), updated_by = $1
          WHERE id = $2 AND version = $3 AND deleted_at IS NULL RETURNING *),
        f AS (UPDATE gis.features SET deleted_at = now(), version = version + 1,
          updated_at = now(), updated_by = $1
          WHERE layer_id IN (SELECT id FROM w) AND deleted_at IS NULL RETURNING *),
        h AS (INSERT INTO gis.history (entity_type, entity_id, version, snapshot, actor_id)
          ${historyRows("layer", "w", "$1::text")}
          UNION ALL ${historyRows("feature", "f", "$1::text")})
      SELECT count(*)::int AS deleted FROM w`,
      [user.id, id.data, version],
    );
    if (!row?.deleted) return fail(c, "conflict", 409);
    return c.body(null, 204);
  });

  // Members' map: shown layers with their shapes' names, floors and use, nothing else.
  app.get("/map-layers", access("member"), async (c) => {
    const [row] = await c.get("db").query<{ layers: RawLayer[] }>(
      `SELECT coalesce(json_agg(json_build_object('id', l.id, 'name', l.name, 'color', l.color,
          'kind', l.kind, 'features', (
            SELECT coalesce(json_agg(json_build_object('id', f.id,
              'geometry', ST_AsGeoJSON(f.geometry, 7)::json,
              'area', CASE WHEN GeometryType(f.geometry) = 'POLYGON'
                THEN round(ST_Area(f.geometry::geography)) END,
              'properties', jsonb_build_object('name', f.properties->'name',
                'floors', f.properties->'floors', 'use', f.properties->'use')) ORDER BY f.id), '[]')
            FROM gis.features f WHERE f.layer_id = l.id AND f.deleted_at IS NULL
              AND (l.published OR f.published)))
        ORDER BY l.name, l.id), '[]') AS layers
      FROM gis.layers l WHERE l.deleted_at IS NULL AND (l.published OR EXISTS (
        SELECT 1 FROM gis.features f WHERE f.layer_id = l.id AND f.published
          AND f.deleted_at IS NULL))`,
    );
    // A client sees only the shown layers their access names (client-access.ts).
    const rules = c.get("clientAccess");
    const allowed = (row?.layers ?? []).filter((layer) => !rules || layerAllowed(rules, layer.id));
    const layers: PublishedLayer[] = allowed.map((layer) => ({
      ...layer,
      features: layer.features.map(({ id, geometry, area, properties }) => ({
        id,
        geometry,
        area,
        name: typeof properties.name === "string" ? properties.name : "",
        floors: layer.kind === "buildings" ? buildingFloors(properties) : null,
        use: layer.kind === "buildings" ? buildingUse(properties) : null,
      })),
    }));
    // An editor's change must show on the next map read.
    c.header("Cache-Control", "private, no-store");
    return c.json({ layers });
  });
}

type RawLayer = Omit<PublishedLayer, "features"> & {
  features: {
    id: string;
    geometry: PublishedLayer["features"][number]["geometry"];
    area: number | null;
    properties: Record<string, unknown>;
  }[];
};
