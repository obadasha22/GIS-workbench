import type { Hono } from "hono";
import {
  buildingSourceIdSchema,
  buildingUnitInputSchema,
  idSchema,
  projectInputSchema,
  projectUnitInputSchema,
} from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { checkCodes } from "./catalog";
import { fail } from "./errors";
import { caller, ownOnly, readBody, readQuery } from "./input";
import {
  deleted,
  geometry,
  insertFromValues,
  projectRecord,
  projectUnitRecord,
  unitRecord,
  upsert,
  valuesCte,
  withHistory,
  written,
} from "./records";
import { Params } from "./sql";

// Back-office building units and projects (agent and up). Agents edit only what they created;
// they read every unit of a building, so a flat is not entered twice.

const PAGE_SIZE = 20;
const PARCEL_IDS_EXPR =
  "COALESCE((SELECT array_agg(pp.parcel_id ORDER BY pp.parcel_id) FROM realestate.project_parcels pp WHERE pp.project_id = pr.id), '{}'::uuid[])";
const LIST_PROJECTS = `WITH f AS (
    SELECT * FROM realestate.projects pr
    WHERE ($1::text IS NULL OR pr.created_by = $1::text)
  ) SELECT (SELECT count(*)::int FROM f) AS total,
    COALESCE((SELECT json_agg(x.record ORDER BY x.updated_at DESC, x.id) FROM (
      SELECT pr.id, pr.updated_at, ${projectRecord("pr", "COALESCE((SELECT array_agg(pp.parcel_id ORDER BY pp.parcel_id) FROM realestate.project_parcels pp WHERE pp.project_id = pr.id), '{}'::uuid[])")} AS record FROM f pr
      ORDER BY pr.updated_at DESC, pr.id LIMIT ${PAGE_SIZE} OFFSET $2::int
    ) x), '[]'::json) AS items`;

const GET_PROJECT = `SELECT ${projectRecord("pr", PARCEL_IDS_EXPR)}::jsonb
    || jsonb_build_object('units', COALESCE((SELECT json_agg(${projectUnitRecord("pu")} ORDER BY pu.label)
        FROM realestate.project_units pu WHERE pu.project_id = pr.id AND pu.deleted_at IS NULL), '[]'::json)) AS project
  FROM realestate.projects pr
  WHERE pr.id = $1 AND ($2::text IS NULL OR pr.created_by = $2::text)`;

const BUILDING_UNITS = `SELECT COALESCE(json_agg(${unitRecord("u")}
    ORDER BY u.floor NULLS FIRST, u.unit_number NULLS FIRST, u.id), '[]'::json) AS units
  FROM realestate.building_units u WHERE u.building_source_id = $1 AND u.deleted_at IS NULL`;

export function manageProjectRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/manage/projects", access("back_office_read"), async (c) => {
    const user = caller(c);
    const page = Math.max(1, Number(c.req.query("page")) || 1);
    const [row] = await c
      .get("db")
      .query<{ total: number; items: unknown[] }>(LIST_PROJECTS, [
        ownOnly(user),
        (page - 1) * PAGE_SIZE,
      ]);
    return c.json({ items: row?.items ?? [], total: row?.total ?? 0, page, pageSize: PAGE_SIZE });
  });

  app.get("/manage/projects/:id", access("back_office_read"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ project: unknown }>(GET_PROJECT, [id.data, ownOnly(user)]);
    if (!row) return fail(c, "not_found", 404);
    return c.json(row.project);
  });

  app.get("/manage/units", access("back_office_read"), async (c) => {
    const query = readQuery(c, ["buildingSourceId"]);
    const source = buildingSourceIdSchema.safeParse(query?.buildingSourceId);
    if (!source.success) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ units: unknown[] }>(BUILDING_UNITS, [source.data]);
    return c.json({ units: row?.units ?? [] });
  });

  app.put("/manage/units/:id", access("agent"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, buildingUnitInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const codes = await checkCodes(c, [["listing_subtype", input.subtype]], {
      table: "building_units",
      id: id.data,
      columns: { subtype: "listing_subtype" },
    });
    if (codes) return fail(c, codes, 422);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const values = {
      parcel_id: `${p.add(input.parcelId)}::uuid`,
      building_source_id: `${p.add(input.buildingSourceId)}::text`,
      location: geometry(p, input.location),
      subtype: `${p.add(input.subtype)}::text`,
      floor: `${p.add(input.floor)}::smallint`,
      unit_number: `${p.add(input.unitNumber)}::text`,
      area_m2: `${p.add(input.areaM2)}::float8`,
      rooms: `${p.add(input.rooms)}::smallint`,
      bathrooms: `${p.add(input.bathrooms)}::smallint`,
    };
    const ctes = [valuesCte({ id: `${p.add(id.data)}::uuid`, ...values })];
    if (input.version > 0) {
      const own = `${p.add(ownOnly(user))}::text`;
      ctes.push(`cur AS (SELECT u.id FROM realestate.building_units u, v WHERE u.id = v.id
        AND u.deleted_at IS NULL AND (${own} IS NULL OR u.created_by = ${own}))`);
    }
    const version = input.version > 0 ? `${p.add(input.version)}::int` : null;
    ctes.push(upsert("building_units", values, version, actor));
    const sql = `${withHistory("building_unit", ctes, unitRecord, actor)}
      SELECT (SELECT record FROM j) AS record
        ${version ? ", EXISTS (SELECT 1 FROM cur) AS found" : ""}`;
    const [row] = await c.get("db").query<{ record: unknown; found?: boolean }>(sql, p.values);
    return written(c, row);
  });

  app.put("/manage/projects/:id", access("agent"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, projectInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    // Stored as rows of project_parcels; answered in id order, without repeats.
    const parcelIds = `${p.add([...new Set(input.parcelIds)].sort())}::uuid[]`;
    const values = {
      name_ar: `${p.add(input.name.ar)}::text`,
      name_en: `${p.add(input.name.en ?? null)}::text`,
      description_ar: `${p.add(input.description.ar)}::text`,
      description_en: `${p.add(input.description.en ?? null)}::text`,
      developer_name_ar: `${p.add(input.developerName?.ar ?? null)}::text`,
      developer_name_en: `${p.add(input.developerName?.en ?? null)}::text`,
      stage: `${p.add(input.stage)}::text`,
      location: geometry(p, input.location),
      footprint: geometry(p, input.footprint),
      delivery_date: `${p.add(input.deliveryDate)}::date`,
      units_total: `${p.add(input.unitsTotal)}::int`,
      payment_plan_ar: `${p.add(input.paymentPlan?.ar ?? null)}::text`,
      payment_plan_en: `${p.add(input.paymentPlan?.en ?? null)}::text`,
    };
    const ctes = [valuesCte({ id: `${p.add(id.data)}::uuid`, ...values })];
    if (input.version > 0) {
      const own = `${p.add(ownOnly(user))}::text`;
      ctes.push(`cur AS (SELECT pr.id FROM realestate.projects pr, v WHERE pr.id = v.id
        AND (${own} IS NULL OR pr.created_by = ${own}))`);
    }
    const version = input.version > 0 ? `${p.add(input.version)}::int` : null;
    ctes.push(upsert("projects", values, version, actor));
    // Removed and added parcels touch different rows, so both run in this one statement.
    const sql = `${withHistory("project", ctes, (row) => projectRecord(row, parcelIds), actor)},
      gone AS (DELETE FROM realestate.project_parcels pp USING w
        WHERE pp.project_id = w.id AND pp.parcel_id <> ALL (${parcelIds})),
      added AS (INSERT INTO realestate.project_parcels (project_id, parcel_id)
        SELECT w.id, unnest(${parcelIds}) FROM w ON CONFLICT DO NOTHING)
      SELECT (SELECT record FROM j) AS record
        ${version ? ", EXISTS (SELECT 1 FROM cur) AS found" : ""}`;
    const [row] = await c.get("db").query<{ record: unknown; found?: boolean }>(sql, p.values);
    return written(c, row);
  });

  app.put("/manage/projects/:id/units/:unitId", access("agent"), async (c) => {
    const user = caller(c);
    const projectId = idSchema.safeParse(c.req.param("id"));
    const id = idSchema.safeParse(c.req.param("unitId"));
    const input = await readBody(c, projectUnitInputSchema);
    if (!projectId.success || !id.success || !input || input.projectId !== projectId.data)
      return fail(c, "invalid_input", 400);
    const codes = await checkCodes(c, [["listing_subtype", input.subtype]], {
      table: "project_units",
      id: id.data,
      columns: { subtype: "listing_subtype" },
    });
    if (codes) return fail(c, codes, 422);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const values = {
      project_id: `${p.add(input.projectId)}::uuid`,
      label: `${p.add(input.label)}::text`,
      subtype: `${p.add(input.subtype)}::text`,
      floor: `${p.add(input.floor)}::smallint`,
      area_m2: `${p.add(input.areaM2)}::float8`,
      rooms: `${p.add(input.rooms)}::smallint`,
      price_amount: `${p.add(input.price?.amount ?? null)}::bigint`,
      price_currency: `${p.add(input.price?.currency ?? null)}::text`,
      availability: `${p.add(input.availability)}::text`,
      building_source_id: `${p.add(input.buildingSourceId)}::text`,
    };
    const own = `${p.add(ownOnly(user))}::text`;
    const ctes = [
      valuesCte({ id: `${p.add(id.data)}::uuid`, ...values }),
      `pr AS (SELECT pr.id FROM realestate.projects pr, v WHERE pr.id = v.project_id
        AND (${own} IS NULL OR pr.created_by = ${own}))`,
    ];
    if (input.version === 0)
      ctes.push(
        `w AS (INSERT INTO realestate.project_units ${insertFromValues(values, {
          id: "v.id",
          created_by: actor,
          updated_by: actor,
        })}, pr ON CONFLICT (id) DO NOTHING RETURNING *)`,
      );
    else
      ctes.push(
        `cur AS (SELECT pu.id FROM realestate.project_units pu, v, pr
          WHERE pu.id = v.id AND pu.project_id = pr.id AND pu.deleted_at IS NULL)`,
        upsert("project_units", values, `${p.add(input.version)}::int`, actor),
      );
    const found = input.version === 0 ? "pr" : "cur";
    const sql = `${withHistory("project_unit", ctes, projectUnitRecord, actor)}
      SELECT (SELECT record FROM j) AS record, EXISTS (SELECT 1 FROM ${found}) AS found`;
    const [row] = await c.get("db").query<{ record: unknown; found: boolean }>(sql, p.values);
    return written(c, row);
  });

  app.delete("/manage/projects/:id/units/:unitId", access("agent"), async (c) => {
    const user = caller(c);
    const projectId = idSchema.safeParse(c.req.param("id"));
    const id = idSchema.safeParse(c.req.param("unitId"));
    if (!projectId.success || !id.success) return fail(c, "invalid_input", 400);
    const sql = `${withHistory(
      "project_unit",
      [
        `cur AS (SELECT pu.id FROM realestate.project_units pu
          JOIN realestate.projects pr ON pr.id = pu.project_id
          WHERE pu.id = $2 AND pu.project_id = $1
            AND ($3::text IS NULL OR pr.created_by = $3::text))`,
        `w AS (UPDATE realestate.project_units pu SET deleted_at = now(),
            version = pu.version + 1, updated_at = now(), updated_by = $4::text
          FROM cur WHERE pu.id = cur.id AND pu.deleted_at IS NULL RETURNING pu.*)`,
      ],
      deleted(projectUnitRecord),
      "$4::text",
    )} SELECT EXISTS (SELECT 1 FROM cur) AS found`;
    const [row] = await c
      .get("db")
      .query<{ found: boolean }>(sql, [projectId.data, id.data, ownOnly(user), user.id]);
    // Deleting again answers 204 too; a unit the caller cannot reach is 404.
    return row?.found ? c.body(null, 204) : fail(c, "not_found", 404);
  });
}
