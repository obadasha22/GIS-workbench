import type { Hono } from "hono";
import {
  hasAccess,
  idSchema,
  namedAreaCreateSchema,
  namedAreaUpdateSchema,
  type NamedAreaCreate,
} from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { edgeCache } from "./cache";
import { fail } from "./errors";
import { caller, readBody } from "./input";
import { geometry, withHistory } from "./records";
import { Params } from "./sql";

// Named areas (migration 007, map plan UX-20): developments, zones and landmarks the team
// draws. Members read the visible ones, simplified for the map; editors draw and edit them;
// hiding or showing one takes a supervisor. Every version goes to the shared history.

/** How long members' browsers and the edge keep `GET /named-areas`. */
export const NAMED_AREAS_TTL_SECONDS = 300;

/** `namedAreaSchema`, as the manage routes answer and the history stores it. */
export function namedAreaRecord(a: string): string {
  return `json_build_object('id', ${a}.id,
    'name', json_build_object('ar', ${a}.name_ar, 'en', ${a}.name_en), 'kind', ${a}.kind,
    'style', ${a}.style,
    'geometry', ST_AsGeoJSON(${a}.geometry)::json, 'hidden', ${a}.hidden_at IS NOT NULL,
    'version', ${a}.version, 'createdAt', ${iso(`${a}.created_at`)},
    'updatedAt', ${iso(`${a}.updated_at`)}, 'createdBy', ${a}.created_by,
    'updatedBy', ${a}.updated_by)`;
}

// About 2 m at Damascus: enough for an outline drawn over a development, far lighter to send.
const PUBLIC_AREAS = `SELECT COALESCE(json_agg(json_build_object('id', a.id,
    'name', json_build_object('ar', a.name_ar, 'en', a.name_en), 'kind', a.kind,
    'style', a.style,
    'geometry', ST_AsGeoJSON(ST_Multi(ST_SimplifyPreserveTopology(a.geometry, 0.00002)), 6)::json,
    'label', json_build_array(round(ST_X(a.label_point)::numeric, 6),
      round(ST_Y(a.label_point)::numeric, 6)),
    'area', round(ST_Area(a.geometry::geography)),
    'bbox', json_build_array(ST_XMin(a.geometry), ST_YMin(a.geometry), ST_XMax(a.geometry),
      ST_YMax(a.geometry))) ORDER BY a.name_ar, a.id), '[]'::json) AS areas
  FROM realestate.named_areas a WHERE a.hidden_at IS NULL`;

const MANAGE_AREAS = `SELECT COALESCE(json_agg((${namedAreaRecord("a")})
    ORDER BY a.updated_at DESC, a.id), '[]'::json) AS areas
  FROM realestate.named_areas a`;

function fieldValues(p: Params, input: Omit<NamedAreaCreate, "id">) {
  const values: Record<string, string> = {
    name_ar: `${p.add(input.name.ar)}::text`,
    name_en: `${p.add(input.name.en)}::text`,
    kind: `${p.add(input.kind)}::text`,
    geometry: `ST_Multi(${geometry(p, input.geometry)})`,
  };
  // Left out, an update keeps the stored style; null goes back to the kind's.
  if (input.style !== undefined)
    values.style = input.style ? `${p.add(JSON.stringify(input.style))}::jsonb` : "NULL::jsonb";
  return values;
}

export function namedAreaRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/named-areas", access("member"), edgeCache(), async (c) => {
    const [row] = await c.get("db").query<{ areas: unknown[] }>(PUBLIC_AREAS);
    c.header("Cache-Control", `private, max-age=${NAMED_AREAS_TTL_SECONDS}`);
    return c.json({ areas: row?.areas ?? [] });
  });

  app.get("/manage/named-areas", access("staff_read"), async (c) => {
    const [row] = await c.get("db").query<{ areas: unknown[] }>(MANAGE_AREAS);
    return c.json({ areas: row?.areas ?? [] });
  });

  app.post("/manage/named-areas", access("editor"), async (c) => {
    const input = await readBody(c, namedAreaCreateSchema);
    if (!input) return fail(c, "invalid_input", 400);
    const p = new Params();
    const values = fieldValues(p, input);
    const actor = `${p.add(caller(c).id)}::text`;
    const sql = `${withHistory(
      "named_area",
      [
        `w AS (INSERT INTO realestate.named_areas
          (id, ${Object.keys(values).join(", ")}, created_by, updated_by)
          VALUES (${p.add(input.id)}::uuid, ${Object.values(values).join(", ")}, ${actor}, ${actor})
          ON CONFLICT (id) DO NOTHING RETURNING *)`,
      ],
      namedAreaRecord,
      actor,
    )} SELECT (SELECT record FROM j) AS record`;
    const [row] = await c.get("db").query<{ record: unknown }>(sql, p.values);
    if (!row?.record) return fail(c, "conflict", 409);
    return c.json(row.record, 201);
  });

  app.put("/manage/named-areas/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, namedAreaUpdateSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{ hidden: boolean }>(
      `SELECT hidden_at IS NOT NULL AS hidden FROM realestate.named_areas WHERE id = $1`,
      [id.data],
    );
    if (!current) return fail(c, "not_found", 404);
    // Hiding takes the area off every member's map, so it is a supervisor's call. A change
    // made in between moves the version, so the version check below still catches it.
    if (input.hidden !== current.hidden && !hasAccess(user, "supervisor"))
      return fail(c, "access_denied", 403);
    const p = new Params();
    const values = fieldValues(p, input);
    const actor = `${p.add(user.id)}::text`;
    const sql = `${withHistory(
      "named_area",
      [
        `w AS (UPDATE realestate.named_areas SET ${Object.entries(values)
          .map(([column, value]) => `${column} = ${value}`)
          .join(", ")},
          hidden_at = CASE WHEN ${p.add(input.hidden)}::boolean
            THEN COALESCE(hidden_at, now()) ELSE NULL END,
          version = version + 1, updated_at = now(), updated_by = ${actor}
          WHERE id = ${p.add(id.data)}::uuid AND version = ${p.add(input.version)}::int
          RETURNING *)`,
      ],
      namedAreaRecord,
      actor,
    )} SELECT (SELECT record FROM j) AS record`;
    const [row] = await db.query<{ record: unknown }>(sql, p.values);
    if (!row?.record) return fail(c, "conflict", 409);
    return c.json(row.record);
  });
}
