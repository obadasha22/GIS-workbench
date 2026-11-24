import type { Hono } from "hono";
import {
  GIS_HISTORY_ENTITY_TYPES,
  basemapOverrideInputSchema,
  batchFeatureMutationSchema,
  batchImportInputSchema,
  bboxSchema,
  buildingFloors,
  buildingUse,
  duplicateLayerInputSchema,
  featureInputSchema,
  fieldSchemaListSchema,
  hasAccess,
  layerAllowed,
  layerInputSchema,
  layerGroupInputSchema,
  mapIdSchema,
  validatePropertiesAgainstFieldSchema,
  type FieldSchemaItem,
  type GisHistoryEntityType,
  type LayerMetadata,
  type PublishedBasemapOverride,
  type PublishedFeature,
  type PublishedLayer,
  type PublishedLayerGroup,
} from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { caller, readBody, readQuery } from "./input";
import { Params } from "./sql";

// Scaled & governed shared team map (migrations 009, 010, 013; GP-03 + Admin Foundation).
// Staff read it; editors draw and organize drafts; supervisors govern publishing, locks,
// client-visible fields, and review approvals. Every mutation records a snapshot in gis.history.

const MAX_GROUPS = 200;
const MAX_LAYERS = 500;
const MAX_FEATURES = 25000;
const MAX_FEATURES_PAGE = 2000;
const MAX_OVERRIDES = 5000;
const MAX_IMPORT_BATCH = 500;

const groupRecord = (a: string) => `json_build_object(
  'id', ${a}.id, 'name', ${a}.name, 'projectId', ${a}.project_id,
  'zIndex', ${a}.z_index, 'published', ${a}.published,
  'version', ${a}.version, 'updatedAt', ${iso(`${a}.updated_at`)})`;

const layerRecord = (a: string) => `json_build_object(
  'id', ${a}.id, 'name', ${a}.name, 'color', ${a}.color, 'kind', ${a}.kind,
  'published', ${a}.published, 'groupId', ${a}.group_id, 'zIndex', ${a}.z_index,
  'style', ${a}.style, 'crsSource', ${a}.crs_source,
  'description', ${a}.description, 'fieldSchema', ${a}.field_schema,
  'metadata', ${a}.metadata, 'locked', ${a}.locked, 'strictSchema', ${a}.strict_schema,
  'minZoom', ${a}.min_zoom, 'maxZoom', ${a}.max_zoom,
  'reviewStatus', ${a}.review_status, 'reviewNote', ${a}.review_note,
  'version', ${a}.version, 'updatedAt', ${iso(`${a}.updated_at`)})`;

const featureRecord = (a: string) => `json_build_object(
  'id', ${a}.id, 'layerId', ${a}.layer_id,
  'geometry', ST_AsGeoJSON(${a}.geometry, 7)::json, 'properties', ${a}.properties,
  'published', ${a}.published, 'style', ${a}.style,
  'basemapSourceId', ${a}.basemap_source_id, 'linkedParcelId', ${a}.linked_parcel_id,
  'version', ${a}.version, 'updatedAt', ${iso(`${a}.updated_at`)})`;

const overrideRecord = (a: string) => `json_build_object(
  'id', ${a}.id, 'kind', ${a}.kind, 'sourceId', ${a}.source_id,
  'targetLayer', ${a}.target_layer, 'geometry', ST_AsGeoJSON(${a}.geometry, 7)::json,
  'replacedByFeatureId', ${a}.replaced_by_feature_id, 'published', ${a}.published,
  'reason', ${a}.reason, 'version', ${a}.version, 'updatedAt', ${iso(`${a}.updated_at`)})`;

function recordFor(entity: GisHistoryEntityType, alias: string): string {
  switch (entity) {
    case "layer_group":
      return groupRecord(alias);
    case "layer":
      return layerRecord(alias);
    case "feature":
      return featureRecord(alias);
    case "basemap_override":
      return overrideRecord(alias);
  }
}

/** The history row for each row a CTE wrote; a deleted one is marked in its snapshot. */
const historyRows = (entity: GisHistoryEntityType, cte: string, actor: string) =>
  `SELECT '${entity}', ${cte}.id, ${cte}.version,
    (${recordFor(entity, cte)})::jsonb || jsonb_build_object('deleted', ${cte}.deleted_at IS NOT NULL),
    ${actor} FROM ${cte}`;

/** One write `w` with its history row, answering the written record (none: a stale version). */
function written(entity: GisHistoryEntityType, write: string, actor: string) {
  return `WITH w AS (${write}),
    h AS (INSERT INTO gis.history (entity_type, entity_id, version, snapshot, actor_id)
      ${historyRows(entity, "w", actor)})
    SELECT (${recordFor(entity, "w")}) AS record FROM w`;
}

const LIVE_LAYER = (layer: string) =>
  `EXISTS (SELECT 1 FROM gis.layers WHERE id = ${layer} AND deleted_at IS NULL)`;

/** A version in `?version=`, for a delete. */
function versionQuery(value: string | undefined): number | null {
  const version = Number(value);
  return Number.isInteger(version) && version >= 1 ? version : null;
}

/** Parses `west,south,east,north` into a validated bbox tuple, or null. */
function parseBbox(text: string): [number, number, number, number] | null {
  const parts = text.split(",");
  if (parts.length !== 4) return null;
  const nums = parts.map((s) => Number(s.trim()));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const parsed = bboxSchema.safeParse(nums);
  return parsed.success ? parsed.data : null;
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function parseFieldSchema(raw: unknown): FieldSchemaItem[] {
  const parsed = fieldSchemaListSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
}

function hasNewClientVisibleField(
  nextFields: readonly FieldSchemaItem[],
  currentFields: readonly FieldSchemaItem[],
): boolean {
  const alreadyVisible = new Set(
    currentFields.filter((f) => f.showToClients).map((f) => f.key),
  );
  return nextFields.some((f) => f.showToClients && !alreadyVisible.has(f.key));
}

function changesClientVisibleFields(
  nextFields: readonly FieldSchemaItem[],
  currentFields: readonly FieldSchemaItem[],
): boolean {
  if (hasNewClientVisibleField(nextFields, currentFields)) return true;
  const nextByKey = new Map(nextFields.map((f) => [f.key, f]));
  for (const cur of currentFields) {
    if (!cur.showToClients) continue;
    const next = nextByKey.get(cur.key);
    if (!next || !next.showToClients || JSON.stringify(next) !== JSON.stringify(cur)) return true;
  }
  return false;
}

function parseMetadata(raw: unknown): LayerMetadata {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as LayerMetadata) : {};
}

function geometryAllowedByLayer(geometryType: string, metadata: LayerMetadata): boolean {
  return !metadata.allowedGeometries || metadata.allowedGeometries.includes(geometryType as never);
}

export function teamMapRoutes(app: Hono<V1Env>, access: Access) {
  // 1. Backward-compatible workspace loader with optional `?metaOnly=1`.
  app.get("/manage/map", access("staff_read"), async (c) => {
    const query = readQuery(c, ["metaOnly"]);
    if (!query) return fail(c, "invalid_input", 400);
    const metaOnly = query.metaOnly === "1" || query.metaOnly === "true";
    const user = caller(c);
    const db = c.get("db");
    const [row] = await db.query<{
      groups: unknown[];
      layers: unknown[];
      overrides: unknown[];
      features: unknown[];
      featureCounts: Record<string, number>;
      totalFeatures: number;
    }>(
      `SELECT
        (SELECT coalesce(json_agg(${groupRecord("g")} ORDER BY g.z_index, g.id), '[]')
          FROM (SELECT * FROM gis.layer_groups WHERE deleted_at IS NULL
            ORDER BY z_index, id LIMIT ${MAX_GROUPS + 1}) g) AS groups,
        (SELECT coalesce(json_agg(${layerRecord("l")} ORDER BY l.z_index, l.id), '[]')
          FROM (SELECT * FROM gis.layers WHERE deleted_at IS NULL
            ORDER BY z_index, id LIMIT ${MAX_LAYERS + 1}) l) AS layers,
        (SELECT coalesce(json_agg(${overrideRecord("o")} ORDER BY o.updated_at DESC, o.id), '[]')
          FROM (SELECT * FROM gis.basemap_overrides WHERE deleted_at IS NULL
            ORDER BY updated_at DESC, id LIMIT ${MAX_OVERRIDES + 1}) o) AS overrides,
        ${
          metaOnly
            ? `'[]'::json AS features,`
            : `(SELECT coalesce(json_agg(${featureRecord("f")} ORDER BY f.id), '[]')
                FROM (SELECT * FROM gis.features WHERE deleted_at IS NULL AND ${LIVE_LAYER("layer_id")}
                  ORDER BY id LIMIT ${MAX_FEATURES_PAGE + 1}) f) AS features,`
        }
        (SELECT coalesce(json_object_agg(layer_id::text, cnt), '{}'::json)
          FROM (SELECT layer_id, count(*)::int AS cnt FROM gis.features
            WHERE deleted_at IS NULL AND ${LIVE_LAYER("layer_id")}
            GROUP BY layer_id) c) AS "featureCounts",
        (SELECT count(*)::int FROM gis.features
          WHERE deleted_at IS NULL AND ${LIVE_LAYER("layer_id")}) AS "totalFeatures"`,
    );
    const groups = row?.groups ?? [];
    const layers = row?.layers ?? [];
    const overrides = row?.overrides ?? [];
    if (
      groups.length > MAX_GROUPS ||
      layers.length > MAX_LAYERS ||
      overrides.length > MAX_OVERRIDES
    )
      return fail(c, "payload_too_large", 413);
    const rawFeatures = row?.features ?? [];
    const truncated = !metaOnly && rawFeatures.length > MAX_FEATURES_PAGE;
    const features = truncated ? rawFeatures.slice(0, MAX_FEATURES_PAGE) : rawFeatures;
    return c.json({
      role: hasAccess(user, "editor") ? "editor" : "viewer",
      canPublish: hasAccess(user, "supervisor"),
      groups,
      layers,
      features,
      overrides,
      featureCounts: row?.featureCounts ?? {},
      totalFeatures: row?.totalFeatures ?? 0,
      ...(metaOnly ? {} : { truncated }),
    });
  });

  // 2. Lightweight Admin Dashboard Layer Catalog (zero geometries).
  app.get("/manage/map/layers", access("staff_read"), async (c) => {
    const user = caller(c);
    const [row] = await c.get("db").query<{ groups: unknown[]; layers: unknown[] }>(
      `SELECT
        (SELECT coalesce(json_agg(${groupRecord("g")} ORDER BY g.z_index, g.id), '[]')
          FROM (SELECT * FROM gis.layer_groups WHERE deleted_at IS NULL
            ORDER BY z_index, id LIMIT ${MAX_GROUPS}) g) AS groups,
        (SELECT coalesce(json_agg(
          (${layerRecord("l")})::jsonb || jsonb_build_object(
            'updatedBy', l.updated_by,
            'featureCount', (SELECT count(*)::int FROM gis.features f
              WHERE f.layer_id = l.id AND f.deleted_at IS NULL),
            'accessPackageIds', coalesce((
              SELECT jsonb_agg(ap.id ORDER BY ap.is_default DESC, ap.name_ar, ap.id)
              FROM realestate.access_packages ap
              WHERE ap.rules->'teamLayers' = '"all"'::jsonb
                 OR (jsonb_typeof(ap.rules->'teamLayers') = 'array'
                     AND (ap.rules->'teamLayers') ? l.id::text)
            ), '[]'::jsonb)
          ) ORDER BY l.z_index, l.id), '[]')
          FROM (SELECT * FROM gis.layers WHERE deleted_at IS NULL
            ORDER BY z_index, id LIMIT ${MAX_LAYERS}) l) AS layers`,
    );
    return c.json({
      role: hasAccess(user, "editor") ? "editor" : "viewer",
      canPublish: hasAccess(user, "supervisor"),
      groups: row?.groups ?? [],
      layers: row?.layers ?? [],
    });
  });

  // 3. Scaled & filterable feature reader with bbox, layer/group, text search, sort, and cursor.
  app.get("/manage/map/features", access("staff_read"), async (c) => {
    const query = readQuery(c, ["layerId", "groupId", "bbox", "q", "sort", "dir", "limit", "cursor"]);
    if (!query) return fail(c, "invalid_input", 400);
    const p = new Params();
    const where: string[] = ["f.deleted_at IS NULL", "l.deleted_at IS NULL"];

    if (query.layerId !== undefined) {
      const id = mapIdSchema.safeParse(query.layerId);
      if (!id.success) return fail(c, "invalid_input", 400);
      where.push(`f.layer_id = ${p.add(id.data)}::uuid`);
    }
    if (query.groupId !== undefined) {
      const id = mapIdSchema.safeParse(query.groupId);
      if (!id.success) return fail(c, "invalid_input", 400);
      where.push(`l.group_id = ${p.add(id.data)}::uuid`);
    }
    if (query.bbox !== undefined) {
      const bbox = parseBbox(query.bbox);
      if (!bbox) return fail(c, "invalid_input", 400);
      where.push(
        `ST_Intersects(f.geometry, ST_MakeEnvelope(${p.add(bbox[0])}::double precision, ${p.add(bbox[1])}::double precision, ${p.add(bbox[2])}::double precision, ${p.add(bbox[3])}::double precision, 4326))`,
      );
    }
    if (query.q !== undefined && query.q.trim().length > 0) {
      if (query.q.length > 200) return fail(c, "invalid_input", 400);
      const pattern = `%${escapeLike(query.q.trim())}%`;
      const patParam = p.add(pattern);
      where.push(
        `(coalesce(f.properties->>'name', '') ILIKE ${patParam} ESCAPE '\\' OR f.properties::text ILIKE ${patParam} ESCAPE '\\')`,
      );
    }

    const sort = query.sort ?? "id";
    if (sort !== "id" && sort !== "updated_at" && sort !== "name")
      return fail(c, "invalid_input", 400);
    const dir = query.dir ?? (sort === "updated_at" ? "desc" : "asc");
    if (dir !== "asc" && dir !== "desc") return fail(c, "invalid_input", 400);

    const limitNum = query.limit === undefined ? 500 : Number(query.limit);
    if (!Number.isInteger(limitNum) || limitNum < 1 || limitNum > MAX_FEATURES_PAGE)
      return fail(c, "invalid_input", 400);

    const baseWhere = where.join(" AND ");
    const pageWhere = [...where];
    const cmp = dir === "asc" ? ">" : "<";
    let orderBy: string;

    if (sort === "id") {
      orderBy = `f.id ${dir.toUpperCase()}`;
      if (query.cursor !== undefined) {
        const cur = mapIdSchema.safeParse(query.cursor);
        if (!cur.success) return fail(c, "invalid_input", 400);
        pageWhere.push(`f.id ${cmp} ${p.add(cur.data)}::uuid`);
      }
    } else if (sort === "updated_at") {
      orderBy = `f.updated_at ${dir.toUpperCase()}, f.id ${dir.toUpperCase()}`;
      if (query.cursor !== undefined) {
        const sep = query.cursor.lastIndexOf("|");
        if (sep <= 0) return fail(c, "invalid_input", 400);
        const ts = query.cursor.slice(0, sep);
        const curId = mapIdSchema.safeParse(query.cursor.slice(sep + 1));
        if (!curId.success || Number.isNaN(Date.parse(ts))) return fail(c, "invalid_input", 400);
        pageWhere.push(
          `(f.updated_at, f.id) ${cmp} (${p.add(ts)}::timestamptz, ${p.add(curId.data)}::uuid)`,
        );
      }
    } else {
      orderBy = `lower(coalesce(f.properties->>'name', '')) ${dir.toUpperCase()}, f.id ${dir.toUpperCase()}`;
      if (query.cursor !== undefined) {
        const sep = query.cursor.lastIndexOf("|");
        if (sep < 0) return fail(c, "invalid_input", 400);
        let nameKey: string;
        try {
          nameKey = decodeURIComponent(query.cursor.slice(0, sep));
        } catch {
          return fail(c, "invalid_input", 400);
        }
        const curId = mapIdSchema.safeParse(query.cursor.slice(sep + 1));
        if (!curId.success) return fail(c, "invalid_input", 400);
        pageWhere.push(
          `(lower(coalesce(f.properties->>'name', '')), f.id) ${cmp} (${p.add(nameKey)}::text, ${p.add(curId.data)}::uuid)`,
        );
      }
    }

    const limitParam = p.add(limitNum + 1);
    const [row] = await c.get("db").query<{
      total: number;
      features: Array<{ id: string; updatedAt: string; properties: Record<string, unknown> }>;
    }>(
      `SELECT
        (SELECT count(*)::int FROM gis.features f JOIN gis.layers l ON l.id = f.layer_id
          WHERE ${baseWhere}) AS total,
        (SELECT coalesce(json_agg(${featureRecord("q")} ORDER BY q._ord), '[]')
          FROM (SELECT f.*, row_number() OVER (ORDER BY ${orderBy}) AS _ord
            FROM gis.features f JOIN gis.layers l ON l.id = f.layer_id
            WHERE ${pageWhere.join(" AND ")}
            ORDER BY ${orderBy}
            LIMIT ${limitParam}::int) q) AS features`,
      p.values,
    );

    const raw = row?.features ?? [];
    const truncated = raw.length > limitNum;
    const features = truncated ? raw.slice(0, limitNum) : raw;
    let nextCursor: string | null = null;
    if (truncated && features.length > 0) {
      const last = features[features.length - 1]!;
      if (sort === "id") nextCursor = last.id;
      else if (sort === "updated_at") nextCursor = `${last.updatedAt}|${last.id}`;
      else {
        const nameLower = String(last.properties?.name ?? "").toLowerCase();
        nextCursor = `${encodeURIComponent(nameLower)}|${last.id}`;
      }
    }
    return c.json({
      features,
      total: row?.total ?? 0,
      nextCursor,
      truncated,
    });
  });

  // 4. Layer Group (Project Folder) CRUD.
  app.put("/manage/map/groups/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, layerGroupInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{ published: boolean; deleted: boolean }>(
      `SELECT published, deleted_at IS NOT NULL AS deleted FROM gis.layer_groups WHERE id = $1`,
      [id.data],
    );
    const shown = current && !current.deleted ? current.published : false;
    if (input.published !== shown && !hasAccess(user, "supervisor"))
      return fail(c, "access_denied", 403);
    if (!current || current.deleted) {
      const [cnt] = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM gis.layer_groups WHERE deleted_at IS NULL`,
      );
      if ((cnt?.count ?? 0) >= MAX_GROUPS) return fail(c, "payload_too_large", 413);
    }
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const fields = {
      name: `${p.add(input.name)}::text`,
      project_id: `${p.add(input.projectId ?? null)}::uuid`,
      z_index: `${p.add(input.zIndex)}::int`,
      published: `${p.add(input.published)}::boolean`,
    };
    const key = `${p.add(id.data)}::uuid`;
    const set = Object.entries(fields)
      .map(([col, val]) => `${col} = ${val}`)
      .join(", ");
    const write = !current
      ? `INSERT INTO gis.layer_groups (id, ${Object.keys(fields).join(", ")}, updated_by)
          SELECT ${key}, ${Object.values(fields).join(", ")}, ${actor}
          WHERE ${p.add(input.version)}::int = 0
          ON CONFLICT (id) DO NOTHING RETURNING *`
      : `UPDATE gis.layer_groups SET ${set}, deleted_at = NULL, version = version + 1,
          updated_at = now(), updated_by = ${actor}
          WHERE id = ${key} AND ${
            current.deleted
              ? `deleted_at IS NOT NULL AND ${p.add(input.version)}::int = 0`
              : `deleted_at IS NULL AND version = ${p.add(input.version)}::int`
          } RETURNING *`;
    const [row] = await db.query<{ record: unknown }>(
      written("layer_group", write, actor),
      p.values,
    );
    if (!row?.record) return fail(c, "conflict", 409);
    return c.json(row.record);
  });

  app.delete("/manage/map/groups/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const query = readQuery(c, ["version", "cascade"]);
    if (!id.success || !query) return fail(c, "invalid_input", 400);
    const version = versionQuery(query.version);
    if (version === null) return fail(c, "invalid_input", 400);
    const cascade = query.cascade === "1" || query.cascade === "true";
    const db = c.get("db");
    const [current] = await db.query<{ restricted: boolean }>(
      `SELECT (
          g.published
          OR EXISTS (SELECT 1 FROM gis.layers l WHERE l.group_id = g.id AND l.deleted_at IS NULL
            AND (l.published ${cascade ? "OR l.locked" : ""}))
          ${
            cascade
              ? `OR EXISTS (SELECT 1 FROM gis.features f JOIN gis.layers l ON l.id = f.layer_id
                  WHERE l.group_id = g.id AND l.deleted_at IS NULL AND f.deleted_at IS NULL AND f.published)`
              : ""
          }
        ) AS restricted
        FROM gis.layer_groups g WHERE g.id = $1 AND g.deleted_at IS NULL`,
      [id.data],
    );
    if (current?.restricted && !hasAccess(user, "supervisor"))
      return fail(c, "access_denied", 403);

    const sql = cascade
      ? `WITH g AS (UPDATE gis.layer_groups SET deleted_at = now(), version = version + 1,
            updated_at = now(), updated_by = $1
            WHERE id = $2 AND version = $3 AND deleted_at IS NULL RETURNING *),
          l AS (UPDATE gis.layers SET deleted_at = now(), version = version + 1,
            updated_at = now(), updated_by = $1
            WHERE group_id IN (SELECT id FROM g) AND deleted_at IS NULL RETURNING *),
          f AS (UPDATE gis.features SET deleted_at = now(), version = version + 1,
            updated_at = now(), updated_by = $1
            WHERE layer_id IN (SELECT id FROM l) AND deleted_at IS NULL RETURNING *),
          h AS (INSERT INTO gis.history (entity_type, entity_id, version, snapshot, actor_id)
            ${historyRows("layer_group", "g", "$1::text")}
            UNION ALL ${historyRows("layer", "l", "$1::text")}
            UNION ALL ${historyRows("feature", "f", "$1::text")})
        SELECT count(*)::int AS deleted FROM g`
      : `WITH g AS (UPDATE gis.layer_groups SET deleted_at = now(), version = version + 1,
            updated_at = now(), updated_by = $1
            WHERE id = $2 AND version = $3 AND deleted_at IS NULL RETURNING *),
          u AS (UPDATE gis.layers SET group_id = NULL, version = version + 1,
            updated_at = now(), updated_by = $1
            WHERE group_id IN (SELECT id FROM g) AND deleted_at IS NULL RETURNING *),
          h AS (INSERT INTO gis.history (entity_type, entity_id, version, snapshot, actor_id)
            ${historyRows("layer_group", "g", "$1::text")}
            UNION ALL ${historyRows("layer", "u", "$1::text")})
        SELECT count(*)::int AS deleted FROM g`;
    const [row] = await db.query<{ deleted: number }>(sql, [user.id, id.data, version]);
    if (!row?.deleted) return fail(c, "conflict", 409);
    return c.body(null, 204);
  });

  // 5. Layer CRUD (with governance: supervisor required for publish, lock, review decision, showToClients).
  app.put("/manage/map/layers/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, layerInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{
      published: boolean;
      locked: boolean;
      review_status: string;
      field_schema: unknown;
      deleted: boolean;
    }>(
      `SELECT published, locked, review_status, field_schema, deleted_at IS NOT NULL AS deleted
       FROM gis.layers WHERE id = $1`,
      [id.data],
    );
    const isSupervisor = hasAccess(user, "supervisor");
    const live = Boolean(current && !current.deleted);
    const currentPublished = live ? current!.published : false;
    const currentLocked = live ? current!.locked : false;
    const currentReview = live ? current!.review_status : "draft";
    const currentSchema = live ? parseFieldSchema(current!.field_schema) : [];

    if (!isSupervisor) {
      if (currentLocked) return fail(c, "access_denied", 403);
      if (input.published !== currentPublished) return fail(c, "access_denied", 403);
      if (input.locked !== currentLocked) return fail(c, "access_denied", 403);
      if (
        input.reviewStatus !== currentReview &&
        (input.reviewStatus === "approved" || input.reviewStatus === "changes_requested")
      )
        return fail(c, "access_denied", 403);
      if (hasNewClientVisibleField(input.fieldSchema, currentSchema))
        return fail(c, "access_denied", 403);
    }

    if (!live) {
      const [cnt] = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM gis.layers WHERE deleted_at IS NULL`,
      );
      if ((cnt?.count ?? 0) >= MAX_LAYERS) return fail(c, "payload_too_large", 413);
    }

    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const fields = {
      name: `${p.add(input.name)}::text`,
      color: `${p.add(input.color)}::text`,
      kind: `${p.add(input.kind)}::text`,
      published: `${p.add(input.published)}::boolean`,
      group_id: `${p.add(input.groupId ?? null)}::uuid`,
      z_index: `${p.add(input.zIndex)}::int`,
      style: `${p.add(JSON.stringify(input.style))}::jsonb`,
      crs_source: `${p.add(input.crsSource ?? null)}::text`,
      description: `${p.add(input.description ?? null)}::text`,
      field_schema: `${p.add(JSON.stringify(input.fieldSchema))}::jsonb`,
      metadata: `${p.add(JSON.stringify(input.metadata))}::jsonb`,
      locked: `${p.add(input.locked)}::boolean`,
      strict_schema: `${p.add(input.strictSchema)}::boolean`,
      min_zoom: `${p.add(input.minZoom ?? null)}::smallint`,
      max_zoom: `${p.add(input.maxZoom ?? null)}::smallint`,
      review_status: `${p.add(input.reviewStatus)}::text`,
      review_note: `${p.add(input.reviewNote ?? null)}::text`,
    };
    const key = `${p.add(id.data)}::uuid`;
    const set = Object.entries(fields)
      .map(([column, value]) => `${column} = ${value}`)
      .join(", ");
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

  // 6. Layer Duplication (clones style, field_schema, metadata; resets published/locked/review).
  app.post("/manage/map/layers/:id/duplicate", access("editor"), async (c) => {
    const user = caller(c);
    const srcId = mapIdSchema.safeParse(c.req.param("id"));
    if (!srcId.success) return fail(c, "invalid_input", 400);
    const rawText = await c.req.text();
    let parsedBody: unknown = {};
    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        return fail(c, "invalid_input", 400);
      }
    }
    const input = duplicateLayerInputSchema.safeParse(parsedBody);
    if (!input.success) return fail(c, "invalid_input", 400);

    const db = c.get("db");
    const [src] = await db.query<{
      name: string;
      feature_count: number;
      total_layers: number;
      total_features: number;
    }>(
      `SELECT l.name,
        (SELECT count(*)::int FROM gis.features f WHERE f.layer_id = l.id AND f.deleted_at IS NULL) AS feature_count,
        (SELECT count(*)::int FROM gis.layers WHERE deleted_at IS NULL) AS total_layers,
        (SELECT count(*)::int FROM gis.features WHERE deleted_at IS NULL AND ${LIVE_LAYER("layer_id")}) AS total_features
       FROM gis.layers l WHERE l.id = $1 AND l.deleted_at IS NULL`,
      [srcId.data],
    );
    if (!src) return fail(c, "not_found", 404);
    if (src.total_layers >= MAX_LAYERS) return fail(c, "payload_too_large", 413);
    if (input.data.copyFeatures && src.total_features + src.feature_count > MAX_FEATURES)
      return fail(c, "payload_too_large", 413);

    const newId = input.data.id ?? crypto.randomUUID();
    const copyName =
      input.data.name ?? `${src.name.slice(0, Math.max(1, 100 - 7))} (copy)`.slice(0, 100);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const newIdParam = `${p.add(newId)}::uuid`;
    const srcIdParam = `${p.add(srcId.data)}::uuid`;
    const nameParam = `${p.add(copyName)}::text`;

    const sql = input.data.copyFeatures
      ? `WITH l AS (
          INSERT INTO gis.layers (id, name, color, kind, published, group_id, z_index, style,
            crs_source, description, field_schema, metadata, locked, strict_schema, min_zoom,
            max_zoom, review_status, review_note, updated_by)
          SELECT ${newIdParam}, ${nameParam}, s.color, s.kind, false, s.group_id, s.z_index,
            s.style, s.crs_source, s.description, s.field_schema, s.metadata, false,
            s.strict_schema, s.min_zoom, s.max_zoom, 'draft', NULL, ${actor}
          FROM gis.layers s WHERE s.id = ${srcIdParam} AND s.deleted_at IS NULL
          ON CONFLICT (id) DO NOTHING RETURNING *
        ),
        f AS (
          INSERT INTO gis.features (id, layer_id, geometry, properties, published, style,
            basemap_source_id, linked_parcel_id, updated_by)
          SELECT gen_random_uuid(), l.id, src.geometry, src.properties, false, src.style,
            src.basemap_source_id, src.linked_parcel_id, ${actor}
          FROM l JOIN gis.features src ON src.layer_id = ${srcIdParam} AND src.deleted_at IS NULL
          RETURNING *
        ),
        h AS (
          INSERT INTO gis.history (entity_type, entity_id, version, snapshot, actor_id)
          ${historyRows("layer", "l", actor)}
          UNION ALL ${historyRows("feature", "f", actor)}
        )
        SELECT (${layerRecord("l")}) AS layer, (SELECT count(*)::int FROM f) AS "featuresCopied" FROM l`
      : `WITH l AS (
          INSERT INTO gis.layers (id, name, color, kind, published, group_id, z_index, style,
            crs_source, description, field_schema, metadata, locked, strict_schema, min_zoom,
            max_zoom, review_status, review_note, updated_by)
          SELECT ${newIdParam}, ${nameParam}, s.color, s.kind, false, s.group_id, s.z_index,
            s.style, s.crs_source, s.description, s.field_schema, s.metadata, false,
            s.strict_schema, s.min_zoom, s.max_zoom, 'draft', NULL, ${actor}
          FROM gis.layers s WHERE s.id = ${srcIdParam} AND s.deleted_at IS NULL
          ON CONFLICT (id) DO NOTHING RETURNING *
        ),
        h AS (
          INSERT INTO gis.history (entity_type, entity_id, version, snapshot, actor_id)
          ${historyRows("layer", "l", actor)}
        )
        SELECT (${layerRecord("l")}) AS layer, 0::int AS "featuresCopied" FROM l`;

    const [row] = await db.query<{ layer: unknown; featuresCopied: number }>(sql, p.values);
    if (!row?.layer) return fail(c, "conflict", 409);
    return c.json({ layer: row.layer, featuresCopied: row.featuresCopied }, 201);
  });

  // 7. Feature CRUD (enforces locked layer, strict_schema, allowedGeometries, published RBAC).
  app.put("/manage/map/features/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, featureInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const isSupervisor = hasAccess(user, "supervisor");

    const [targetLayer] = await db.query<{
      locked: boolean;
      strict_schema: boolean;
      field_schema: unknown;
      metadata: unknown;
    }>(
      `SELECT locked, strict_schema, field_schema, metadata FROM gis.layers
       WHERE id = $1 AND deleted_at IS NULL`,
      [input.layerId],
    );
    if (!targetLayer) return fail(c, "conflict", 409);
    if (targetLayer.locked && !isSupervisor) return fail(c, "access_denied", 403);
    if (!geometryAllowedByLayer(input.geometry.type, parseMetadata(targetLayer.metadata)))
      return fail(c, "invalid_input", 400);
    if (targetLayer.strict_schema) {
      const schema = parseFieldSchema(targetLayer.field_schema);
      if (validatePropertiesAgainstFieldSchema(input.properties, schema).length > 0)
        return fail(c, "invalid_input", 400);
    }

    const [current] = await db.query<{
      published: boolean;
      layer_id: string;
      source_locked: boolean;
      deleted: boolean;
    }>(
      `SELECT f.published, f.layer_id, coalesce(l.locked, false) AS source_locked,
        f.deleted_at IS NOT NULL AS deleted
       FROM gis.features f LEFT JOIN gis.layers l ON l.id = f.layer_id
       WHERE f.id = $1`,
      [id.data],
    );
    const live = Boolean(current && !current.deleted);
    if (live && current!.source_locked && !isSupervisor) return fail(c, "access_denied", 403);
    const shown = live ? current!.published : false;
    const published = input.published ?? shown;
    if (published !== shown && !isSupervisor) return fail(c, "access_denied", 403);

    if (!live) {
      const [cnt] = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM gis.features
         WHERE deleted_at IS NULL AND ${LIVE_LAYER("layer_id")}`,
      );
      if ((cnt?.count ?? 0) >= MAX_FEATURES) return fail(c, "payload_too_large", 413);
    }

    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const layer = `${p.add(input.layerId)}::uuid`;
    const fields = {
      layer_id: layer,
      geometry: `ST_SetSRID(ST_GeomFromGeoJSON(${p.add(JSON.stringify(input.geometry))}::text), 4326)`,
      properties: `${p.add(JSON.stringify(input.properties))}::jsonb`,
      published: `${p.add(published)}::boolean`,
      style: `${p.add(input.style ? JSON.stringify(input.style) : null)}::jsonb`,
      basemap_source_id: `${p.add(input.basemapSourceId ?? null)}::text`,
      linked_parcel_id: `${p.add(input.linkedParcelId ?? null)}::uuid`,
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
    const [current] = await db.query<{ published: boolean; locked: boolean }>(
      `SELECT f.published, coalesce(l.locked, false) AS locked
       FROM gis.features f LEFT JOIN gis.layers l ON l.id = f.layer_id
       WHERE f.id = $1 AND f.deleted_at IS NULL`,
      [id.data],
    );
    if ((current?.published || current?.locked) && !hasAccess(user, "supervisor"))
      return fail(c, "access_denied", 403);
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
    const [current] = await db.query<{ restricted: boolean }>(
      `SELECT l.published OR l.locked OR EXISTS (SELECT 1 FROM gis.features f WHERE f.layer_id = l.id
          AND f.published AND f.deleted_at IS NULL) AS restricted
        FROM gis.layers l WHERE l.id = $1 AND l.deleted_at IS NULL`,
      [id.data],
    );
    if (current?.restricted && !hasAccess(user, "supervisor"))
      return fail(c, "access_denied", 403);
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

  // 8. Atomic Batch Feature Mutation (`PATCH /manage/map/features/batch`).
  app.patch("/manage/map/features/batch", access("editor"), async (c) => {
    const user = caller(c);
    const input = await readBody(c, batchFeatureMutationSchema);
    if (!input) return fail(c, "invalid_input", 400);
    const isSupervisor = hasAccess(user, "supervisor");
    if (input.action === "set_published" && !isSupervisor) return fail(c, "access_denied", 403);

    const db = c.get("db");
    const rows = await db.query<{
      id: string;
      published: boolean;
      geom_type: string;
      properties: Record<string, unknown>;
      layer_locked: boolean;
      layer_strict: boolean;
      layer_schema: unknown;
    }>(
      `SELECT f.id, f.published, GeometryType(f.geometry) AS geom_type, f.properties,
        l.locked AS layer_locked, l.strict_schema AS layer_strict, l.field_schema AS layer_schema
       FROM gis.features f JOIN gis.layers l ON l.id = f.layer_id
       WHERE f.id = ANY($1::uuid[]) AND f.deleted_at IS NULL AND l.deleted_at IS NULL`,
      [input.ids],
    );
    if (rows.length === 0) return c.json({ updated: 0, ids: [] });

    if (!isSupervisor) {
      if (rows.some((r) => r.layer_locked)) return fail(c, "access_denied", 403);
      if (input.action === "delete" && rows.some((r) => r.published))
        return fail(c, "access_denied", 403);
    }

    const pgGeomToGeoJson = (t: string): string => {
      switch (t) {
        case "POINT":
          return "Point";
        case "LINESTRING":
          return "LineString";
        case "POLYGON":
          return "Polygon";
        case "MULTILINESTRING":
          return "MultiLineString";
        case "MULTIPOLYGON":
          return "MultiPolygon";
        default:
          return t;
      }
    };

    if (input.action === "move_layer") {
      const [target] = await db.query<{
        locked: boolean;
        strict_schema: boolean;
        field_schema: unknown;
        metadata: unknown;
      }>(
        `SELECT locked, strict_schema, field_schema, metadata FROM gis.layers
         WHERE id = $1 AND deleted_at IS NULL`,
        [input.layerId],
      );
      if (!target) return fail(c, "not_found", 404);
      if (target.locked && !isSupervisor) return fail(c, "access_denied", 403);
      const targetMeta = parseMetadata(target.metadata);
      const targetSchema = parseFieldSchema(target.field_schema);
      for (const r of rows) {
        if (!geometryAllowedByLayer(pgGeomToGeoJson(r.geom_type), targetMeta))
          return fail(c, "invalid_input", 400);
        if (
          target.strict_schema &&
          validatePropertiesAgainstFieldSchema(r.properties, targetSchema).length > 0
        )
          return fail(c, "invalid_input", 400);
      }
    }

    if (input.action === "update_properties") {
      for (const r of rows) {
        const merged: Record<string, unknown> = { ...r.properties };
        if (input.unset) {
          for (const k of input.unset) delete merged[k];
        }
        if (input.set) {
          Object.assign(merged, input.set);
        }
        if (Object.keys(merged).length > 100) return fail(c, "invalid_input", 400);
        if (r.layer_strict) {
          const schema = parseFieldSchema(r.layer_schema);
          if (validatePropertiesAgainstFieldSchema(merged, schema).length > 0)
            return fail(c, "invalid_input", 400);
        }
      }
    }

    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const idsParam = `${p.add(rows.map((r) => r.id))}::uuid[]`;
    let updateClause: string;
    if (input.action === "move_layer") {
      updateClause = `layer_id = ${p.add(input.layerId)}::uuid`;
    } else if (input.action === "set_published") {
      updateClause = `published = ${p.add(input.published)}::boolean`;
    } else if (input.action === "delete") {
      updateClause = `deleted_at = now()`;
    } else {
      let expr = "properties";
      if (input.unset && input.unset.length > 0) {
        expr = `(${expr} - ${p.add(input.unset)}::text[])`;
      }
      if (input.set && Object.keys(input.set).length > 0) {
        expr = `(${expr} || ${p.add(JSON.stringify(input.set))}::jsonb)`;
      }
      updateClause = `properties = ${expr}`;
    }

    const updated = await db.query<{ id: string }>(
      `WITH w AS (
        UPDATE gis.features
        SET ${updateClause}, version = version + 1, updated_at = now(), updated_by = ${actor}
        WHERE id = ANY(${idsParam}) AND deleted_at IS NULL
        RETURNING *
      ),
      h AS (
        INSERT INTO gis.history (entity_type, entity_id, version, snapshot, actor_id)
        ${historyRows("feature", "w", actor)}
      )
      SELECT id FROM w ORDER BY id`,
      p.values,
    );
    return c.json({ updated: updated.length, ids: updated.map((r) => r.id) });
  });

  // 9. Chunked Batch Import (`POST /manage/map/import`, max 2 MiB body, 500 features/call).
  app.post("/manage/map/import", access("editor"), async (c) => {
    const user = caller(c);
    const input = await readBody(c, batchImportInputSchema);
    if (!input) return fail(c, "invalid_input", 400);
    if (input.features.length > MAX_IMPORT_BATCH) return fail(c, "payload_too_large", 413);

    const isSupervisor = hasAccess(user, "supervisor");
    if (!isSupervisor) {
      if (input.group?.published) return fail(c, "access_denied", 403);
      for (const l of input.layers) {
        if (
          l.published ||
          l.locked ||
          l.reviewStatus === "approved" ||
          l.reviewStatus === "changes_requested" ||
          l.fieldSchema.some((f) => f.showToClients)
        )
          return fail(c, "access_denied", 403);
      }
      if (input.features.some((f) => f.published)) return fail(c, "access_denied", 403);
    }

    const db = c.get("db");
    // Block ON CONFLICT (id) DO UPDATE RBAC bypasses against existing live protected rows.
    if (!isSupervisor) {
      if (input.group) {
        const [existingGroup] = await db.query<{ published: boolean }>(
          `SELECT published FROM gis.layer_groups WHERE id = $1 AND deleted_at IS NULL`,
          [input.group.id],
        );
        if (existingGroup?.published) return fail(c, "access_denied", 403);
      }
      if (input.layers.length > 0) {
        const existingLayers = await db.query<{
          id: string;
          published: boolean;
          locked: boolean;
          review_status: string;
          field_schema: unknown;
        }>(
          `SELECT id, published, locked, review_status, field_schema
           FROM gis.layers
           WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
          [input.layers.map((l) => l.id)],
        );
        const incomingById = new Map(input.layers.map((l) => [l.id, l]));
        for (const existing of existingLayers) {
          if (
            existing.published ||
            existing.locked ||
            existing.review_status === "approved" ||
            existing.review_status === "changes_requested"
          )
            return fail(c, "access_denied", 403);
          const incoming = incomingById.get(existing.id);
          if (
            incoming &&
            changesClientVisibleFields(incoming.fieldSchema, parseFieldSchema(existing.field_schema))
          )
            return fail(c, "access_denied", 403);
        }
      }
      if (input.features.length > 0) {
        const existingFeatures = await db.query<{ published: boolean; layer_locked: boolean }>(
          `SELECT f.published, l.locked AS layer_locked
           FROM gis.features f
           JOIN gis.layers l ON l.id = f.layer_id
           WHERE f.id = ANY($1::uuid[]) AND f.deleted_at IS NULL`,
          [input.features.map((f) => f.id)],
        );
        if (existingFeatures.some((f) => f.published || f.layer_locked))
          return fail(c, "access_denied", 403);
      }
    }

    // Check workspace caps and existing locked/strict layers referenced by features.
    const [counts] = await db.query<{ groups: number; layers: number; features: number }>(
      `SELECT
        (SELECT count(*)::int FROM gis.layer_groups WHERE deleted_at IS NULL) AS groups,
        (SELECT count(*)::int FROM gis.layers WHERE deleted_at IS NULL) AS layers,
        (SELECT count(*)::int FROM gis.features WHERE deleted_at IS NULL AND ${LIVE_LAYER("layer_id")}) AS features`,
    );
    const incomingLayerIds = new Set(input.layers.map((l) => l.id));
    if (counts) {
      if (input.group && counts.groups + 1 > MAX_GROUPS) return fail(c, "payload_too_large", 413);
      if (counts.layers + input.layers.length > MAX_LAYERS)
        return fail(c, "payload_too_large", 413);
      if (counts.features + input.features.length > MAX_FEATURES)
        return fail(c, "payload_too_large", 413);
    }

    const referencedExternalLayerIds = [
      ...new Set(input.features.map((f) => f.layerId).filter((lid) => !incomingLayerIds.has(lid))),
    ];
    const externalLayers = new Map<
      string,
      { locked: boolean; strict_schema: boolean; field_schema: FieldSchemaItem[]; metadata: LayerMetadata }
    >();
    if (referencedExternalLayerIds.length > 0) {
      const existing = await db.query<{
        id: string;
        locked: boolean;
        strict_schema: boolean;
        field_schema: unknown;
        metadata: unknown;
      }>(
        `SELECT id, locked, strict_schema, field_schema, metadata FROM gis.layers
         WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
        [referencedExternalLayerIds],
      );
      for (const row of existing) {
        externalLayers.set(row.id, {
          locked: row.locked,
          strict_schema: row.strict_schema,
          field_schema: parseFieldSchema(row.field_schema),
          metadata: parseMetadata(row.metadata),
        });
      }
      if (existing.length !== referencedExternalLayerIds.length)
        return fail(c, "invalid_input", 400);
    }

    const incomingLayerMap = new Map(input.layers.map((l) => [l.id, l]));
    for (const f of input.features) {
      const inc = incomingLayerMap.get(f.layerId);
      if (inc) {
        if (!geometryAllowedByLayer(f.geometry.type, inc.metadata))
          return fail(c, "invalid_input", 400);
        if (
          inc.strictSchema &&
          validatePropertiesAgainstFieldSchema(f.properties, inc.fieldSchema).length > 0
        )
          return fail(c, "invalid_input", 400);
      } else {
        const ext = externalLayers.get(f.layerId);
        if (!ext) return fail(c, "invalid_input", 400);
        if (ext.locked && !isSupervisor) return fail(c, "access_denied", 403);
        if (!geometryAllowedByLayer(f.geometry.type, ext.metadata))
          return fail(c, "invalid_input", 400);
        if (
          ext.strict_schema &&
          validatePropertiesAgainstFieldSchema(f.properties, ext.field_schema).length > 0
        )
          return fail(c, "invalid_input", 400);
      }
    }

    // Single atomic CTE inserting/upserting group, layers, features, and history rows.
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const groupPayload = input.group
      ? JSON.stringify([
          {
            id: input.group.id,
            name: input.group.name,
            project_id: input.group.projectId ?? null,
            z_index: input.group.zIndex,
            published: input.group.published,
          },
        ])
      : "[]";
    const layersPayload = JSON.stringify(
      input.layers.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color,
        kind: l.kind,
        published: l.published,
        group_id: l.groupId ?? input.group?.id ?? null,
        z_index: l.zIndex,
        style: l.style,
        crs_source: l.crsSource ?? null,
        description: l.description ?? null,
        field_schema: l.fieldSchema,
        metadata: l.metadata,
        locked: l.locked,
        strict_schema: l.strictSchema,
        min_zoom: l.minZoom ?? null,
        max_zoom: l.maxZoom ?? null,
        review_status: l.reviewStatus,
        review_note: l.reviewNote ?? null,
      })),
    );
    const featuresPayload = JSON.stringify(
      input.features.map((f) => ({
        id: f.id,
        layer_id: f.layerId,
        geojson: JSON.stringify(f.geometry),
        properties: f.properties,
        published: f.published ?? false,
        style: f.style ?? null,
        basemap_source_id: f.basemapSourceId ?? null,
        linked_parcel_id: f.linkedParcelId ?? null,
      })),
    );

    const groupParam = `${p.add(groupPayload)}::jsonb`;
    const layersParam = `${p.add(layersPayload)}::jsonb`;
    const featuresParam = `${p.add(featuresPayload)}::jsonb`;

    const [res] = await db.query<{
      group: unknown | null;
      layersCreated: number;
      featuresCreated: number;
      totalWorkspaceFeatures: number;
    }>(
      `WITH g AS (
        INSERT INTO gis.layer_groups (id, name, project_id, z_index, published, updated_by)
        SELECT x.id, x.name, x.project_id, x.z_index, x.published, ${actor}
        FROM jsonb_to_recordset(${groupParam}) AS x(
          id uuid, name text, project_id uuid, z_index int, published boolean
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name, project_id = EXCLUDED.project_id, z_index = EXCLUDED.z_index,
          published = EXCLUDED.published, deleted_at = NULL,
          version = gis.layer_groups.version + 1, updated_at = now(), updated_by = ${actor}
        RETURNING *
      ),
      l AS (
        INSERT INTO gis.layers (id, name, color, kind, published, group_id, z_index, style,
          crs_source, description, field_schema, metadata, locked, strict_schema, min_zoom,
          max_zoom, review_status, review_note, updated_by)
        SELECT x.id, x.name, x.color, x.kind, x.published, x.group_id, x.z_index, x.style,
          x.crs_source, x.description, x.field_schema, x.metadata, x.locked, x.strict_schema,
          x.min_zoom, x.max_zoom, x.review_status, x.review_note, ${actor}
        FROM jsonb_to_recordset(${layersParam}) AS x(
          id uuid, name text, color text, kind text, published boolean, group_id uuid,
          z_index int, style jsonb, crs_source text, description text, field_schema jsonb,
          metadata jsonb, locked boolean, strict_schema boolean, min_zoom smallint,
          max_zoom smallint, review_status text, review_note text
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name, color = EXCLUDED.color, kind = EXCLUDED.kind,
          published = EXCLUDED.published, group_id = EXCLUDED.group_id, z_index = EXCLUDED.z_index,
          style = EXCLUDED.style, crs_source = EXCLUDED.crs_source,
          description = EXCLUDED.description, field_schema = EXCLUDED.field_schema,
          metadata = EXCLUDED.metadata, locked = EXCLUDED.locked,
          strict_schema = EXCLUDED.strict_schema, min_zoom = EXCLUDED.min_zoom,
          max_zoom = EXCLUDED.max_zoom, review_status = EXCLUDED.review_status,
          review_note = EXCLUDED.review_note, deleted_at = NULL,
          version = gis.layers.version + 1, updated_at = now(), updated_by = ${actor}
        RETURNING *
      ),
      f AS (
        INSERT INTO gis.features (id, layer_id, geometry, properties, published, style,
          basemap_source_id, linked_parcel_id, updated_by)
        SELECT x.id, x.layer_id, ST_SetSRID(ST_GeomFromGeoJSON(x.geojson), 4326),
          x.properties, x.published, x.style, x.basemap_source_id, x.linked_parcel_id, ${actor}
        FROM jsonb_to_recordset(${featuresParam}) AS x(
          id uuid, layer_id uuid, geojson text, properties jsonb, published boolean,
          style jsonb, basemap_source_id text, linked_parcel_id uuid
        )
        ON CONFLICT (id) DO UPDATE SET
          layer_id = EXCLUDED.layer_id, geometry = EXCLUDED.geometry,
          properties = EXCLUDED.properties, published = EXCLUDED.published,
          style = EXCLUDED.style, basemap_source_id = EXCLUDED.basemap_source_id,
          linked_parcel_id = EXCLUDED.linked_parcel_id, deleted_at = NULL,
          version = gis.features.version + 1, updated_at = now(), updated_by = ${actor}
        RETURNING *
      ),
      h AS (
        INSERT INTO gis.history (entity_type, entity_id, version, snapshot, actor_id)
        ${historyRows("layer_group", "g", actor)}
        UNION ALL ${historyRows("layer", "l", actor)}
        UNION ALL ${historyRows("feature", "f", actor)}
      )
      SELECT
        (SELECT ${groupRecord("g")} FROM g LIMIT 1) AS "group",
        (SELECT count(*)::int FROM l) AS "layersCreated",
        (SELECT count(*)::int FROM f) AS "featuresCreated",
        ((SELECT count(*)::int FROM gis.features
           WHERE deleted_at IS NULL AND ${LIVE_LAYER("layer_id")}
             AND id NOT IN (SELECT id FROM f))
         + (SELECT count(*)::int FROM f)) AS "totalWorkspaceFeatures"`,
      p.values,
    );

    return c.json({
      ...(res?.group ? { group: res.group } : {}),
      layersCreated: res?.layersCreated ?? 0,
      featuresCreated: res?.featuresCreated ?? 0,
      totalWorkspaceFeatures: res?.totalWorkspaceFeatures ?? 0,
    });
  });

  // 10. Basemap Overrides CRUD.
  app.put("/manage/map/overrides/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, basemapOverrideInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{ published: boolean; deleted: boolean }>(
      `SELECT published, deleted_at IS NOT NULL AS deleted FROM gis.basemap_overrides WHERE id = $1`,
      [id.data],
    );
    const shown = current && !current.deleted ? current.published : false;
    if (input.published !== shown && !hasAccess(user, "supervisor"))
      return fail(c, "access_denied", 403);
    if (!current || current.deleted) {
      const [cnt] = await db.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM gis.basemap_overrides WHERE deleted_at IS NULL`,
      );
      if ((cnt?.count ?? 0) >= MAX_OVERRIDES) return fail(c, "payload_too_large", 413);
    }

    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const fields = {
      kind: `${p.add(input.kind)}::text`,
      source_id: `${p.add(input.sourceId ?? null)}::text`,
      target_layer: `${p.add(input.targetLayer)}::text`,
      geometry: `ST_SetSRID(ST_GeomFromGeoJSON(${p.add(JSON.stringify(input.geometry))}::text), 4326)`,
      replaced_by_feature_id: `${p.add(input.replacedByFeatureId ?? null)}::uuid`,
      published: `${p.add(input.published)}::boolean`,
      reason: `${p.add(input.reason ?? null)}::text`,
    };
    const key = `${p.add(id.data)}::uuid`;
    const set = Object.entries(fields)
      .map(([col, val]) => `${col} = ${val}`)
      .join(", ");
    const write = !current
      ? `INSERT INTO gis.basemap_overrides (id, ${Object.keys(fields).join(", ")}, updated_by)
          SELECT ${key}, ${Object.values(fields).join(", ")}, ${actor}
          WHERE ${p.add(input.version)}::int = 0
          ON CONFLICT (id) DO NOTHING RETURNING *`
      : `UPDATE gis.basemap_overrides SET ${set}, deleted_at = NULL, version = version + 1,
          updated_at = now(), updated_by = ${actor}
          WHERE id = ${key} AND ${
            current.deleted
              ? `deleted_at IS NOT NULL AND ${p.add(input.version)}::int = 0`
              : `deleted_at IS NULL AND version = ${p.add(input.version)}::int`
          } RETURNING *`;
    const [row] = await db.query<{ record: unknown }>(
      written("basemap_override", write, actor),
      p.values,
    );
    if (!row?.record) return fail(c, "conflict", 409);
    return c.json(row.record);
  });

  app.delete("/manage/map/overrides/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = mapIdSchema.safeParse(c.req.param("id"));
    const version = versionQuery(c.req.query("version"));
    if (!id.success || version === null) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{ published: boolean }>(
      `SELECT published FROM gis.basemap_overrides WHERE id = $1 AND deleted_at IS NULL`,
      [id.data],
    );
    if (current?.published && !hasAccess(user, "supervisor")) return fail(c, "access_denied", 403);
    const [row] = await db.query<{ record: unknown }>(
      written(
        "basemap_override",
        `UPDATE gis.basemap_overrides SET deleted_at = now(), version = version + 1,
          updated_at = now(), updated_by = $1
          WHERE id = $2 AND version = $3 AND deleted_at IS NULL RETURNING *`,
        "$1::text",
      ),
      [user.id, id.data, version],
    );
    if (!row?.record) return fail(c, "conflict", 409);
    return c.body(null, 204);
  });

  // 11. Audit History Timeline & 1-Click Rollback.
  app.get("/manage/map/history", access("staff_read"), async (c) => {
    const query = readQuery(c, ["entityType", "entityId", "limit"]);
    if (!query) return fail(c, "invalid_input", 400);
    const p = new Params();
    const where: string[] = [];
    if (query.entityType !== undefined) {
      if (!(GIS_HISTORY_ENTITY_TYPES as readonly string[]).includes(query.entityType))
        return fail(c, "invalid_input", 400);
      where.push(`entity_type = ${p.add(query.entityType)}::text`);
    }
    if (query.entityId !== undefined) {
      const eid = mapIdSchema.safeParse(query.entityId);
      if (!eid.success) return fail(c, "invalid_input", 400);
      where.push(`entity_id = ${p.add(eid.data)}::uuid`);
    }
    const limit = query.limit === undefined ? 50 : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200)
      return fail(c, "invalid_input", 400);
    const limitParam = p.add(limit);
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const entries = await c.get("db").query<{
      id: number;
      entityType: GisHistoryEntityType;
      entityId: string;
      version: number;
      snapshot: Record<string, unknown>;
      actorId: string;
      createdAt: string;
    }>(
      `SELECT id::int AS id, entity_type AS "entityType", entity_id AS "entityId", version,
        snapshot, actor_id AS "actorId", ${iso("created_at")} AS "createdAt"
       FROM gis.history ${clause}
       ORDER BY created_at DESC, id DESC
       LIMIT ${limitParam}::int`,
      p.values,
    );
    return c.json({ entries });
  });

  app.post("/manage/map/history/:id/restore", access("editor"), async (c) => {
    const user = caller(c);
    const rawId = c.req.param("id");
    const histId = /^[1-9]\d{0,12}$/.test(rawId) ? Number(rawId) : null;
    if (histId === null || !Number.isSafeInteger(histId)) return fail(c, "invalid_input", 400);
    const isSupervisor = hasAccess(user, "supervisor");
    const db = c.get("db");

    const [entry] = await db.query<{
      entity_type: GisHistoryEntityType;
      entity_id: string;
      snapshot: Record<string, unknown>;
    }>(`SELECT entity_type, entity_id, snapshot FROM gis.history WHERE id = $1`, [histId]);
    if (!entry) return fail(c, "not_found", 404);
    const snap = entry.snapshot;
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const key = `${p.add(entry.entity_id)}::uuid`;

    if (entry.entity_type === "layer") {
      const [cur] = await db.query<{
        published: boolean;
        locked: boolean;
        review_status: string;
        field_schema: unknown;
        deleted: boolean;
      }>(
        `SELECT published, locked, review_status, field_schema, deleted_at IS NOT NULL AS deleted
         FROM gis.layers WHERE id = $1`,
        [entry.entity_id],
      );
      if (!cur) return fail(c, "not_found", 404);
      const snapPublished = Boolean(snap.published);
      const snapLocked = Boolean(snap.locked);
      const snapReviewStatus = String(snap.reviewStatus ?? "draft");
      const snapFieldSchema = parseFieldSchema(snap.fieldSchema);
      const liveFieldSchema = cur.deleted ? [] : parseFieldSchema(cur.field_schema);
      if (
        !isSupervisor &&
        (cur.published ||
          cur.locked ||
          snapPublished ||
          snapLocked ||
          cur.review_status === "approved" ||
          cur.review_status === "changes_requested" ||
          snapReviewStatus === "approved" ||
          snapReviewStatus === "changes_requested" ||
          hasNewClientVisibleField(snapFieldSchema, liveFieldSchema))
      )
        return fail(c, "access_denied", 403);
      const write = `UPDATE gis.layers SET
        name = ${p.add(String(snap.name ?? ""))}::text,
        color = ${p.add(String(snap.color ?? "#27645a"))}::text,
        kind = ${p.add(String(snap.kind ?? "general"))}::text,
        published = ${p.add(snapPublished)}::boolean,
        group_id = ${p.add((snap.groupId as string | null | undefined) ?? null)}::uuid,
        z_index = ${p.add(Number(snap.zIndex ?? 0))}::int,
        style = ${p.add(JSON.stringify(snap.style ?? {}))}::jsonb,
        crs_source = ${p.add((snap.crsSource as string | null | undefined) ?? null)}::text,
        description = ${p.add((snap.description as string | null | undefined) ?? null)}::text,
        field_schema = ${p.add(JSON.stringify(snap.fieldSchema ?? []))}::jsonb,
        metadata = ${p.add(JSON.stringify(snap.metadata ?? {}))}::jsonb,
        locked = ${p.add(snapLocked)}::boolean,
        strict_schema = ${p.add(Boolean(snap.strictSchema))}::boolean,
        min_zoom = ${p.add((snap.minZoom as number | null | undefined) ?? null)}::smallint,
        max_zoom = ${p.add((snap.maxZoom as number | null | undefined) ?? null)}::smallint,
        review_status = ${p.add(snapReviewStatus)}::text,
        review_note = ${p.add((snap.reviewNote as string | null | undefined) ?? null)}::text,
        deleted_at = NULL, version = version + 1, updated_at = now(), updated_by = ${actor}
        WHERE id = ${key} RETURNING *`;
      const [row] = await db.query<{ record: unknown }>(written("layer", write, actor), p.values);
      if (!row?.record) return fail(c, "conflict", 409);
      return c.json({ entityType: "layer", record: row.record });
    }

    if (entry.entity_type === "feature") {
      const targetLayerIdParsed = mapIdSchema.safeParse(snap.layerId);
      if (!targetLayerIdParsed.success) return fail(c, "conflict", 409);
      const targetLayerId = targetLayerIdParsed.data;
      const [cur] = await db.query<{
        published: boolean;
        cur_locked: boolean;
        target_locked: boolean | null;
      }>(
        `SELECT f.published, coalesce(cl.locked, false) AS cur_locked,
          (SELECT tl.locked FROM gis.layers tl WHERE tl.id = $2::uuid AND tl.deleted_at IS NULL) AS target_locked
         FROM gis.features f LEFT JOIN gis.layers cl ON cl.id = f.layer_id
         WHERE f.id = $1`,
        [entry.entity_id, targetLayerId],
      );
      if (!cur) return fail(c, "not_found", 404);
      if (cur.target_locked === null) return fail(c, "conflict", 409);
      const snapPublished = Boolean(snap.published);
      if ((cur.published || cur.cur_locked || cur.target_locked || snapPublished) && !isSupervisor)
        return fail(c, "access_denied", 403);
      const write = `UPDATE gis.features SET
        layer_id = ${p.add(targetLayerId)}::uuid,
        geometry = ST_SetSRID(ST_GeomFromGeoJSON(${p.add(JSON.stringify(snap.geometry))}::text), 4326),
        properties = ${p.add(JSON.stringify(snap.properties ?? {}))}::jsonb,
        published = ${p.add(snapPublished)}::boolean,
        style = ${p.add(snap.style ? JSON.stringify(snap.style) : null)}::jsonb,
        basemap_source_id = ${p.add((snap.basemapSourceId as string | null | undefined) ?? null)}::text,
        linked_parcel_id = ${p.add((snap.linkedParcelId as string | null | undefined) ?? null)}::uuid,
        deleted_at = NULL, version = version + 1, updated_at = now(), updated_by = ${actor}
        WHERE id = ${key} AND ${LIVE_LAYER(`${p.add(targetLayerId)}::uuid`)} RETURNING *`;
      const [row] = await db.query<{ record: unknown }>(written("feature", write, actor), p.values);
      if (!row?.record) return fail(c, "conflict", 409);
      return c.json({ entityType: "feature", record: row.record });
    }

    if (entry.entity_type === "layer_group") {
      const [cur] = await db.query<{ published: boolean }>(
        `SELECT published FROM gis.layer_groups WHERE id = $1`,
        [entry.entity_id],
      );
      if (!cur) return fail(c, "not_found", 404);
      const snapPublished = Boolean(snap.published);
      if ((cur.published || snapPublished) && !isSupervisor) return fail(c, "access_denied", 403);
      const write = `UPDATE gis.layer_groups SET
        name = ${p.add(String(snap.name ?? ""))}::text,
        project_id = ${p.add((snap.projectId as string | null | undefined) ?? null)}::uuid,
        z_index = ${p.add(Number(snap.zIndex ?? 0))}::int,
        published = ${p.add(snapPublished)}::boolean,
        deleted_at = NULL, version = version + 1, updated_at = now(), updated_by = ${actor}
        WHERE id = ${key} RETURNING *`;
      const [row] = await db.query<{ record: unknown }>(
        written("layer_group", write, actor),
        p.values,
      );
      if (!row?.record) return fail(c, "conflict", 409);
      return c.json({ entityType: "layer_group", record: row.record });
    }

    // basemap_override
    const [cur] = await db.query<{ published: boolean }>(
      `SELECT published FROM gis.basemap_overrides WHERE id = $1`,
      [entry.entity_id],
    );
    if (!cur) return fail(c, "not_found", 404);
    const snapPublished = Boolean(snap.published);
    if ((cur.published || snapPublished) && !isSupervisor) return fail(c, "access_denied", 403);
    const write = `UPDATE gis.basemap_overrides SET
      kind = ${p.add(String(snap.kind ?? "hide_building"))}::text,
      source_id = ${p.add((snap.sourceId as string | null | undefined) ?? null)}::text,
      target_layer = ${p.add(String(snap.targetLayer ?? "building"))}::text,
      geometry = ST_SetSRID(ST_GeomFromGeoJSON(${p.add(JSON.stringify(snap.geometry))}::text), 4326),
      replaced_by_feature_id = ${p.add((snap.replacedByFeatureId as string | null | undefined) ?? null)}::uuid,
      published = ${p.add(snapPublished)}::boolean,
      reason = ${p.add((snap.reason as string | null | undefined) ?? null)}::text,
      deleted_at = NULL, version = version + 1, updated_at = now(), updated_by = ${actor}
      WHERE id = ${key} RETURNING *`;
    const [row] = await db.query<{ record: unknown }>(
      written("basemap_override", write, actor),
      p.values,
    );
    if (!row?.record) return fail(c, "conflict", 409);
    return c.json({ entityType: "basemap_override", record: row.record });
  });

  // 12. Members' map: shown layers & groups + opted-in showToClients fields (never internal notes).
  app.get("/map-layers", access("member"), async (c) => {
    const [row] = await c.get("db").query<{
      groups: PublishedLayerGroup[];
      layers: RawLayer[];
    }>(
      `SELECT
        (SELECT coalesce(json_agg(json_build_object(
            'id', g.id, 'name', g.name, 'projectId', g.project_id, 'zIndex', g.z_index
          ) ORDER BY g.z_index, g.name, g.id), '[]')
          FROM gis.layer_groups g
          WHERE g.deleted_at IS NULL AND (
            g.published OR EXISTS (
              SELECT 1 FROM gis.layers l WHERE l.group_id = g.id AND l.deleted_at IS NULL
                AND (l.published OR EXISTS (
                  SELECT 1 FROM gis.features f WHERE f.layer_id = l.id AND f.published AND f.deleted_at IS NULL
                ))
            )
          )) AS groups,
        (SELECT coalesce(json_agg(json_build_object(
            'id', l.id, 'name', l.name, 'color', l.color, 'kind', l.kind,
            'groupId', l.group_id, 'zIndex', l.z_index, 'style', l.style,
            'minZoom', l.min_zoom, 'maxZoom', l.max_zoom, 'fieldSchema', l.field_schema,
            'features', (
              SELECT coalesce(json_agg(json_build_object(
                'id', f.id,
                'geometry', ST_AsGeoJSON(f.geometry, 7)::json,
                'area', CASE WHEN GeometryType(f.geometry) IN ('POLYGON', 'MULTIPOLYGON')
                  THEN round(ST_Area(f.geometry::geography)) END,
                'style', f.style,
                'properties', f.properties) ORDER BY f.id), '[]')
              FROM gis.features f WHERE f.layer_id = l.id AND f.deleted_at IS NULL
                AND (l.published OR f.published)))
          ORDER BY l.z_index, l.name, l.id), '[]')
        FROM gis.layers l WHERE l.deleted_at IS NULL AND (l.published OR EXISTS (
          SELECT 1 FROM gis.features f WHERE f.layer_id = l.id AND f.published
            AND f.deleted_at IS NULL))) AS layers`,
    );

    const rules = c.get("clientAccess");
    const allowed = (row?.layers ?? []).filter((layer) => !rules || layerAllowed(rules, layer.id));
    const visibleGroupIds = new Set(
      allowed.map((l) => l.groupId).filter((gid): gid is string => Boolean(gid)),
    );
    const groups = (row?.groups ?? []).filter((g) => !rules || visibleGroupIds.has(g.id));

    const layers: PublishedLayer[] = allowed.map((layer) => {
      const clientFields = parseFieldSchema(layer.fieldSchema).filter(
        (f) => f.showToClients && f.key !== "notes",
      );
      const clientKeys = clientFields.map((f) => f.key);
      return {
        id: layer.id,
        name: layer.name,
        color: layer.color,
        kind: layer.kind,
        ...(layer.groupId !== null && layer.groupId !== undefined && { groupId: layer.groupId }),
        zIndex: layer.zIndex ?? 0,
        style: layer.style ?? {},
        ...(layer.minZoom !== null && layer.minZoom !== undefined && { minZoom: layer.minZoom }),
        ...(layer.maxZoom !== null && layer.maxZoom !== undefined && { maxZoom: layer.maxZoom }),
        ...(clientFields.length > 0 && { fieldSchema: clientFields }),
        features: layer.features.map(({ id, geometry, area, style, properties }) => {
          const extra: Record<string, string | number | boolean | null> = {};
          for (const key of clientKeys) {
            const val = properties[key];
            if (
              typeof val === "string" ||
              typeof val === "number" ||
              typeof val === "boolean" ||
              val === null
            ) {
              extra[key] = val;
            }
          }
          const feature: PublishedFeature = {
            id,
            geometry,
            area,
            name: typeof properties.name === "string" ? properties.name : "",
            floors: layer.kind === "buildings" ? buildingFloors(properties) : null,
            use: layer.kind === "buildings" ? buildingUse(properties) : null,
            ...(style ? { style } : {}),
            ...(Object.keys(extra).length > 0 ? { extraProperties: extra } : {}),
          };
          return feature;
        }),
      };
    });

    c.header("Cache-Control", "private, no-store");
    return c.json({ groups, layers });
  });

  // 13. Published basemap overrides for the members' map (never exposes internal `reason`).
  app.get("/basemap-overrides", access("member"), async (c) => {
    const overrides = await c.get("db").query<PublishedBasemapOverride>(
      `SELECT id, kind, source_id AS "sourceId", target_layer AS "targetLayer",
        ST_AsGeoJSON(geometry, 7)::json AS geometry
       FROM gis.basemap_overrides
       WHERE deleted_at IS NULL AND published = true
       ORDER BY updated_at DESC, id`,
    );
    c.header("Cache-Control", "private, no-store");
    return c.json({ overrides });
  });
}

type RawLayer = Omit<PublishedLayer, "features" | "fieldSchema"> & {
  fieldSchema: unknown;
  features: {
    id: string;
    geometry: PublishedLayer["features"][number]["geometry"];
    area: number | null;
    style: PublishedFeature["style"];
    properties: Record<string, unknown>;
  }[];
};
