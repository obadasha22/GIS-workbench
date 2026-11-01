import type { Hono } from "hono";
import {
  agentParcelInputSchema,
  bboxSchema,
  canTransition,
  hasAccess,
  idSchema,
  PARCEL_TRANSITIONS,
  parcelInputSchema,
  parcelStatusChangeSchema,
  parcelStatusSchema,
  SELECTABLE_PARCELS_LIMIT,
  transitionError,
  type ParcelStatus,
} from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { checkCodes } from "./catalog";
import { fail } from "./errors";
import { caller, readBody, readQuery } from "./input";
import {
  geometry,
  insertFromValues,
  parcelRecord,
  setFromValues,
  valuesCte,
  withHistory,
  written,
} from "./records";
import { Params } from "./sql";

// Back-office parcels (editor and up). Staff reach every parcel; its author is the user who
// created it. The triggers keep parcels inside the region and apart (outside_region,
// parcel_overlap) and derive the measured area, centroid and area code.

export const MANAGE_PARCELS_LIMIT = 1000;

const GET_PARCEL = `SELECT ${parcelRecord("p")} AS parcel FROM realestate.parcels p WHERE p.id = $1`;

// $1 id, $2 version read, $3 status read, $4 new status, $5 actor, $6 note.
const CHANGE_STATUS = `${withHistory(
  "parcel",
  [
    `w AS (UPDATE realestate.parcels SET status = $4::text,
      version = version + 1, updated_at = now(), updated_by = $5::text
    WHERE id = $1::uuid AND version = $2::int AND status = $3::text RETURNING *)`,
  ],
  parcelRecord,
  "$5::text",
)},
  ev AS (INSERT INTO realestate.status_events
      (entity_type, entity_id, from_status, to_status, actor_id, note)
    SELECT 'parcel', w.id, $3::text, w.status, $5::text, $6::text FROM w)
  SELECT (SELECT record FROM j) AS record`;

// Parcels an agent may put a listing on: published ones, and the drafts the caller drew.
// $1 caller, then the box. No rights, parties or notes.
const SELECTABLE = `SELECT COALESCE(json_agg(x.record ORDER BY x.id), '[]'::json) AS parcels FROM (
    SELECT p.id, json_build_object('id', p.id, 'geometry', ST_AsGeoJSON(p.geometry)::json,
      'areaMeasuredM2', p.area_measured_m2, 'adminArea', p.admin_area,
      'legalClass', p.legal_class, 'status', p.status, 'source', p.source,
      'approximate', p.approximate,
      'mine', p.status <> 'published' AND p.created_by = $1::text) AS record
    FROM realestate.parcels p
    WHERE (p.status = 'published'
        OR (p.created_by = $1::text AND p.source = 'agent_trace'
          AND p.status IN ('draft', 'in_review')))
      AND ST_Intersects(p.geometry, ST_MakeEnvelope($2::float8, $3::float8, $4::float8,
        $5::float8, 4326))
    ORDER BY p.id LIMIT ${SELECTABLE_PARCELS_LIMIT + 1}
  ) x`;

export function manageParcelRoutes(app: Hono<V1Env>, access: Access) {
  // Before "/manage/parcels/:id", which would read "selectable" as an id.
  app.get("/manage/parcels/selectable", access("agent"), async (c) => {
    const query = readQuery(c, ["bbox"]);
    const box =
      query?.bbox === undefined ? null : bboxSchema.safeParse(query.bbox.split(",").map(Number));
    if (!box?.success) return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ parcels: unknown[] }>(SELECTABLE, [caller(c).id, ...box.data]);
    const parcels = row?.parcels ?? [];
    return c.json({
      parcels: parcels.slice(0, SELECTABLE_PARCELS_LIMIT),
      truncated: parcels.length > SELECTABLE_PARCELS_LIMIT,
    });
  });

  // An agent's drawn outline: always approximate, low confidence, a draft for review.
  app.post("/manage/parcels", access("agent"), async (c) => {
    const user = caller(c);
    const input = await readBody(c, agentParcelInputSchema);
    if (!input) return fail(c, "invalid_input", 400);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const values = {
      geometry: geometry(p, input.geometry),
      approximate: "true",
      source: "'agent_trace'",
      confidence: "'low'",
      notes: `${p.add(input.notes)}::text`,
    };
    const v = valuesCte({ id: `${p.add(input.id)}::uuid`, ...values });
    const sql = `${withHistory(
      "parcel",
      [
        v,
        `w AS (INSERT INTO realestate.parcels ${insertFromValues(values, {
          id: "v.id",
          created_by: actor,
          updated_by: actor,
        })}
        ON CONFLICT (id) DO NOTHING RETURNING *)`,
      ],
      parcelRecord,
      actor,
    )} SELECT (SELECT record FROM j) AS record`;
    const [row] = await c.get("db").query<{ record: unknown }>(sql, p.values);
    if (!row?.record) return fail(c, "conflict", 409);
    return c.json(row.record, 201);
  });

  app.get("/manage/parcels", access("staff_read"), async (c) => {
    const query = readQuery(c, ["bbox", "status"]);
    const box =
      query?.bbox === undefined ? null : bboxSchema.safeParse(query.bbox.split(",").map(Number));
    const status = query?.status === undefined ? null : parcelStatusSchema.safeParse(query.status);
    if (!query || box?.success === false || status?.success === false)
      return fail(c, "invalid_input", 400);
    const p = new Params();
    const where = ["true"];
    if (box)
      where.push(
        `ST_Intersects(p.geometry, ST_MakeEnvelope(${box.data
          .map((n) => `${p.add(n)}::float8`)
          .join(", ")}, 4326))`,
      );
    if (status) where.push(`p.status = ${p.add(status.data)}::text`);
    // One more than the limit tells the back office the answer was cut.
    const [row] = await c.get("db").query<{ parcels: unknown[] }>(
      `SELECT COALESCE(json_agg(x.record ORDER BY x.id), '[]'::json) AS parcels FROM (
        SELECT p.id, ${parcelRecord("p")} AS record FROM realestate.parcels p
        WHERE ${where.join(" AND ")} ORDER BY p.id LIMIT ${MANAGE_PARCELS_LIMIT + 1}
      ) x`,
      p.values,
    );
    const parcels = row?.parcels ?? [];
    return c.json({
      parcels: parcels.slice(0, MANAGE_PARCELS_LIMIT),
      truncated: parcels.length > MANAGE_PARCELS_LIMIT,
    });
  });

  app.get("/manage/parcels/:id", access("staff_read"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ parcel: unknown }>(GET_PARCEL, [id.data]);
    return row ? c.json(row.parcel) : fail(c, "not_found", 404);
  });

  app.put("/manage/parcels/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, parcelInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const codes = await checkCodes(
      c,
      [
        ["land_use", input.landUse],
        ["zoning", input.zoning],
      ],
      { table: "parcels", id: id.data, columns: { land_use: "land_use", zoning: "zoning" } },
    );
    if (codes) return fail(c, codes, 422);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const values = {
      geometry: geometry(p, input.geometry),
      cadastral_zone: `${p.add(input.cadastralZone)}::text`,
      parcel_number: `${p.add(input.parcelNumber)}::text`,
      area_declared_m2: `${p.add(input.areaDeclaredM2)}::float8`,
      approximate: `${p.add(input.approximate)}::boolean`,
      source: `${p.add(input.source)}::text`,
      confidence: `${p.add(input.confidence)}::text`,
      source_note: `${p.add(input.sourceNote)}::text`,
      legal_class: `${p.add(input.legalClass)}::text`,
      land_use: `${p.add(input.landUse)}::text`,
      zoning: `${p.add(input.zoning)}::text`,
      inside_master_plan: `${p.add(input.insideMasterPlan)}::boolean`,
      max_floors: `${p.add(input.maxFloors)}::smallint`,
      notes: `${p.add(input.notes)}::text`,
    };
    const v = valuesCte({ id: `${p.add(id.data)}::uuid`, ...values });

    if (input.version === 0) {
      const sql = `${withHistory(
        "parcel",
        [
          v,
          `w AS (INSERT INTO realestate.parcels ${insertFromValues(values, {
            id: "v.id",
            created_by: actor,
            updated_by: actor,
          })}
          ON CONFLICT (id) DO NOTHING RETURNING *)`,
        ],
        parcelRecord,
        actor,
      )} SELECT (SELECT record FROM j) AS record`;
      const [row] = await c.get("db").query<{ record: unknown }>(sql, p.values);
      return written(c, row);
    }

    // An edit by a role below supervisor sends a published parcel back to review.
    const back = `${p.add(!hasAccess(user, "supervisor"))}::boolean`;
    const sql = `${withHistory(
      "parcel",
      [
        v,
        `cur AS (SELECT pa.id, pa.status FROM realestate.parcels pa, v WHERE pa.id = v.id)`,
        `w AS (UPDATE realestate.parcels pa SET ${setFromValues(values)},
          status = CASE WHEN ${back} AND pa.status = 'published' THEN 'in_review'
            ELSE pa.status END,
          version = pa.version + 1, updated_at = now(), updated_by = ${actor}
          FROM v, cur
          WHERE pa.id = cur.id AND pa.version = ${p.add(input.version)}::int
            AND pa.status <> 'retired'
          RETURNING pa.*)`,
      ],
      parcelRecord,
      actor,
    )},
      ev AS (INSERT INTO realestate.status_events
          (entity_type, entity_id, from_status, to_status, actor_id)
        SELECT 'parcel', w.id, cur.status, w.status, ${actor} FROM w, cur
        WHERE w.status <> cur.status)
      SELECT (SELECT record FROM j) AS record, cur.id IS NOT NULL AS found, cur.status
      FROM (SELECT 1) one LEFT JOIN cur ON true`;
    const [row] = await c
      .get("db")
      .query<{ record: unknown; found: boolean; status: ParcelStatus | null }>(sql, p.values);
    // A retired parcel stays as it was retired.
    if (!row?.record && row?.status === "retired") return fail(c, "invalid_transition", 409);
    return written(c, row);
  });

  app.post("/manage/parcels/:id/status", access("editor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, parcelStatusChangeSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [cur] = await db.query<{ status: ParcelStatus; created_by: string; version: number }>(
      "SELECT status, created_by, version FROM realestate.parcels WHERE id = $1",
      [id.data],
    );
    if (!cur) return fail(c, "not_found", 404);
    if (cur.version !== input.version) return fail(c, "conflict", 409);
    const isAuthor = cur.created_by === user.id;
    const actor = { role: user.role, isAuthor };
    if (!canTransition(PARCEL_TRANSITIONS, cur.status, input.to, actor)) {
      const error = transitionError(PARCEL_TRANSITIONS, cur.status, input.to, actor);
      return fail(c, error, error === "self_review" ? 403 : 409);
    }
    // Whoever sends back someone else's parcel says why; the note is kept with the event.
    if (cur.status === "in_review" && input.to === "draft" && !isAuthor && !input.note)
      return fail(c, "invalid_input", 400);
    const [row] = await db.query<{ record: unknown }>(CHANGE_STATUS, [
      id.data,
      input.version,
      cur.status,
      input.to,
      user.id,
      input.note,
    ]);
    return written(c, row);
  });
}
