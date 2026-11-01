import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import projectsFile from "@damascus/shared/fixtures/projects.json";
import unitsFile from "@damascus/shared/fixtures/building-units.json";
import {
  buildingUnitSchema,
  projectPublicSchema,
  projectSchema,
  projectUnitSchema,
} from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";

// The back-office unit and project routes against the shared sample data in the local
// PostGIS (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? { sub: header.slice(7), name: null, email: null, emailVerified: true }
    : null;
const routes = v1Routes({ db: () => pgDb(pool), verify });

const AGENT = "sample-agent-1";
const OTHER_AGENT = "test-agent-2";
const EDITOR = "sample-editor-1";
async function call(user: string, method: string, path: string, body?: unknown) {
  const res = await routes.request(
    path,
    {
      method,
      headers: { Authorization: `Bearer ${user}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null };
}
const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const count = async (sql: string, params: unknown[] = []) =>
  (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params)).rows[0]!.n;
const versions = async (entity: string, entityId: string) =>
  (
    await pool.query<{ version: number }>(
      `SELECT version FROM realestate.history WHERE entity_type = $1 AND entity_id = $2
       ORDER BY version`,
      [entity, entityId],
    )
  ).rows.map((r) => r.version);

/** Strips the stored fields from a sample record, leaving the input. */
function inputOf<T extends Record<string, unknown>>(record: T, version: number) {
  const { id: _id, createdAt, updatedAt, createdBy, updatedBy, ...fields } = record;
  return { ...fields, version };
}
const unit = (n: number) => unitsFile.units.find((u) => u.id === id(n))!;
const PROJECT = projectsFile.projects[0]!;
const projectUnit = (n: number) => projectsFile.projectUnits.find((u) => u.id === id(n))!;

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query(
    `INSERT INTO realestate.users (id, role, status, display_name) VALUES ($1, 'agent', 'active', 'Agent 2')`,
    [OTHER_AGENT],
  );
});
afterAll(async () => {
  await pool.end();
});

describe("building units", () => {
  it("lists every unit of a building for any agent", async () => {
    const { status, body } = await call(
      OTHER_AGENT,
      "GET",
      `/manage/units?buildingSourceId=${unit(401).buildingSourceId}`,
    );
    expect(status).toBe(200);
    const units = (body as { units: unknown[] }).units.map((u) => buildingUnitSchema.parse(u));
    expect(units).toMatchObject([{ id: id(401), createdBy: AGENT, subtype: "apartment" }]);
    const none = await call(AGENT, "GET", "/manage/units?buildingSourceId=osm:1");
    expect(none.body).toEqual({ units: [] });
  });

  it("creates units and lets agents edit only their own", async () => {
    const created = await call(AGENT, "PUT", `/manage/units/${uuid(1)}`, {
      ...inputOf(unit(401), 0),
      unitNumber: "7",
      floor: 3,
    });
    expect(buildingUnitSchema.parse(created.body)).toMatchObject({
      id: uuid(1),
      version: 1,
      createdBy: AGENT,
      unitNumber: "7",
    });
    const edited = await call(AGENT, "PUT", `/manage/units/${id(401)}`, {
      ...inputOf(unit(401), 1),
      rooms: 4,
    });
    expect(buildingUnitSchema.parse(edited.body)).toMatchObject({ version: 2, rooms: 4 });
    expect(await versions("building_unit", id(401))).toEqual([2]);
    expect(await call(AGENT, "PUT", `/manage/units/${id(403)}`, inputOf(unit(403), 1))).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    const staff = await call(EDITOR, "PUT", `/manage/units/${id(401)}`, inputOf(unit(401), 2));
    expect(buildingUnitSchema.parse(staff.body)).toMatchObject({
      version: 3,
      updatedBy: EDITOR,
    });
    expect(await call(AGENT, "PUT", `/manage/units/${id(401)}`, inputOf(unit(401), 2))).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
  });
});

describe("PUT /manage/projects/:id", () => {
  const projectParcels = async (projectId: string) =>
    (
      await pool.query<{ parcel_id: string }>(
        `SELECT parcel_id FROM realestate.project_parcels WHERE project_id = $1
         ORDER BY parcel_id`,
        [projectId],
      )
    ).rows.map((r) => r.parcel_id);

  it("stores the project's parcels without repeats and replaces them on edit", async () => {
    const created = await call(AGENT, "PUT", `/manage/projects/${uuid(2)}`, {
      ...inputOf(PROJECT, 0),
      parcelIds: [id(102), id(101), id(102)],
    });
    expect(created.status).toBe(200);
    expect(projectSchema.parse(created.body)).toMatchObject({
      id: uuid(2),
      version: 1,
      createdBy: AGENT,
      parcelIds: [id(101), id(102)],
    });
    expect(await projectParcels(uuid(2))).toEqual([id(101), id(102)]);
    const edited = await call(AGENT, "PUT", `/manage/projects/${uuid(2)}`, {
      ...inputOf(PROJECT, 1),
      parcelIds: [id(103), id(102)],
      footprint: null,
    });
    expect(projectSchema.parse(edited.body)).toMatchObject({
      version: 2,
      parcelIds: [id(102), id(103)],
      footprint: null,
    });
    expect(await projectParcels(uuid(2))).toEqual([id(102), id(103)]);
    expect(await versions("project", uuid(2))).toEqual([1, 2]);
  });

  it("lets agents edit only their own projects", async () => {
    expect(await call(AGENT, "PUT", `/manage/projects/${id(601)}`, inputOf(PROJECT, 1))).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    const staff = await call(EDITOR, "PUT", `/manage/projects/${id(601)}`, {
      ...inputOf(PROJECT, 1),
      stage: "completed",
    });
    expect(projectSchema.parse(staff.body)).toMatchObject({ version: 2, stage: "completed" });
    expect(await call(EDITOR, "PUT", `/manage/projects/${id(601)}`, inputOf(PROJECT, 1))).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
    const unknownParcel = await call(AGENT, "PUT", `/manage/projects/${uuid(3)}`, {
      ...inputOf(PROJECT, 0),
      parcelIds: [uuid(404)],
    });
    expect(unknownParcel).toEqual({ status: 400, body: { error: "invalid_input" } });
    expect(await count("realestate.projects WHERE id = $1", [uuid(3)])).toBe(0);
  });
});

describe("project units", () => {
  const path = (unitId: string, projectId = id(601)) =>
    `/manage/projects/${projectId}/units/${unitId}`;

  it("creates, edits and deletes units of a project the caller may edit", async () => {
    const created = await call(EDITOR, "PUT", path(uuid(4)), {
      ...inputOf(projectUnit(701), 0),
      label: "C-1",
    });
    expect(projectUnitSchema.parse(created.body)).toMatchObject({
      id: uuid(4),
      label: "C-1",
      version: 1,
    });
    const sold = await call(EDITOR, "PUT", path(id(701)), {
      ...inputOf(projectUnit(701), 1),
      availability: "sold",
    });
    expect(projectUnitSchema.parse(sold.body)).toMatchObject({ version: 2, availability: "sold" });

    expect(await call(EDITOR, "DELETE", path(id(702)))).toEqual({ status: 204, body: null });
    expect(await call(EDITOR, "DELETE", path(id(702)))).toEqual({ status: 204, body: null });
    const snapshot = await pool.query<{ snapshot: Record<string, unknown> }>(
      `SELECT snapshot FROM realestate.history WHERE entity_id = $1`,
      [id(702)],
    );
    expect(snapshot.rows).toHaveLength(1);
    expect(snapshot.rows[0]!.snapshot).toMatchObject({ version: 2, label: "A-2" });
    expect(snapshot.rows[0]!.snapshot.deletedAt).toMatch(/Z$/);
    // The portal stops showing it.
    const page = await routes.request(
      `/projects/${id(601)}`,
      { headers: { Authorization: "Bearer sample-member-1" } },
      env,
    );
    const labels = projectPublicSchema.parse(await page.json()).units.map((u) => u.label);
    expect(labels).toEqual(["A-1", "B-5", "B-6", "C-1"]);
    // A deleted unit is not edited.
    expect(await call(EDITOR, "PUT", path(id(702)), inputOf(projectUnit(702), 2))).toMatchObject({
      status: 404,
    });
  });

  it("refuses agents on projects they did not create, and taken labels", async () => {
    expect(
      await call(AGENT, "PUT", path(uuid(5)), { ...inputOf(projectUnit(701), 0), label: "Z" }),
    ).toEqual({ status: 404, body: { error: "not_found" } });
    expect(await call(AGENT, "DELETE", path(id(701)))).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect(await call(EDITOR, "PUT", path(uuid(5)), inputOf(projectUnit(701), 0))).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
    // A unit is reached through its own project only.
    expect(
      await call(EDITOR, "PUT", path(id(701), uuid(9)), {
        ...inputOf(projectUnit(701), 1),
        projectId: uuid(9),
      }),
    ).toEqual({ status: 404, body: { error: "not_found" } });
    expect(await count("realestate.history")).toBe(0);
  });
});
