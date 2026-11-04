import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { namedAreaListSchema, namedAreaSchema, namedAreasSchema } from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";

// Named areas (migration 007) against the local PostGIS (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? { sub: header.slice(7), name: null, email: null, emailVerified: true }
    : null;
const routes = v1Routes({ db: () => pgDb(pool), verify });

const MEMBER = "sample-member-1";
const EDITOR = "sample-editor-1";
const SUPERVISOR = "sample-supervisor-1";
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
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

const square = (w: number, s: number, e: number, n: number) => ({
  type: "Polygon" as const,
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
});
const AREA_ID = "20000000-0000-4000-8000-000000000001";
// A made-up test zone in western Damascus (not a real development).
const created = {
  id: AREA_ID,
  name: { ar: "منطقة اختبار", en: "Test zone" },
  kind: "zone",
  geometry: square(36.25, 33.5, 36.254, 33.503),
};
const update = (version: number, changes: Record<string, unknown> = {}) => {
  const { id: _id, ...fields } = created;
  return { ...fields, hidden: false, version, ...changes };
};

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query("TRUNCATE realestate.named_areas");
});
afterAll(() => pool.end());

describe("named areas", () => {
  it("an editor draws one; members get it simplified, with its label and box", async () => {
    const res = await call(EDITOR, "POST", "/manage/named-areas", created);
    expect(res.status).toBe(201);
    const area = namedAreaSchema.parse(res.body);
    expect(area).toMatchObject({ id: AREA_ID, kind: "zone", hidden: false, version: 1 });
    expect(area.geometry.type).toBe("MultiPolygon");

    const read = await call(MEMBER, "GET", "/named-areas");
    expect(read.status).toBe(200);
    // Never kept (record 65): a style change shows on the next map read.
    expect(read.headers.get("Cache-Control")).toBe("private, no-store");
    const { areas } = namedAreasSchema.parse(read.body);
    expect(areas).toHaveLength(1);
    const [west, south, east, north] = areas[0]!.bbox;
    expect([west, south, east, north].map((v) => Math.round(v * 1000) / 1000)).toEqual([
      36.25, 33.5, 36.254, 33.503,
    ]);
    const [lon, lat] = areas[0]!.label;
    expect(lon > west && lon < east && lat > south && lat < north).toBe(true);

    const history = await pool.query(
      "SELECT version FROM realestate.history WHERE entity_type = 'named_area' AND entity_id = $1",
      [AREA_ID],
    );
    expect(history.rows).toEqual([{ version: 1 }]);
    // The same id again is a conflict, not a second area.
    expect((await call(EDITOR, "POST", "/manage/named-areas", created)).status).toBe(409);
  });

  it("edits need the current version", async () => {
    await call(EDITOR, "POST", "/manage/named-areas", created);
    const renamed = { ar: "منطقة اختبار ٢", en: "Test zone 2" };
    const ok = await call(EDITOR, "PUT", `/manage/named-areas/${AREA_ID}`, {
      ...update(1),
      name: renamed,
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ name: renamed, version: 2 });
    const stale = await call(EDITOR, "PUT", `/manage/named-areas/${AREA_ID}`, update(1));
    expect(stale).toMatchObject({ status: 409, body: { error: "conflict" } });
    const missing = await call(
      EDITOR,
      "PUT",
      "/manage/named-areas/20000000-0000-4000-8000-000000000099",
      update(1),
    );
    expect(missing.status).toBe(404);
  });

  it("refuses an outline outside Damascus and Rif Dimashq", async () => {
    // Inside the contract's box but south of the union (Daraa).
    const res = await call(EDITOR, "POST", "/manage/named-areas", {
      ...created,
      geometry: square(36.1, 32.7, 36.1003, 32.7003),
    });
    expect(res).toMatchObject({ status: 422, body: { error: "outside_region" } });
  });

  it("only a supervisor hides one, and members never see a hidden area", async () => {
    await call(EDITOR, "POST", "/manage/named-areas", created);
    const editor = await call(EDITOR, "PUT", `/manage/named-areas/${AREA_ID}`, {
      ...update(1),
      hidden: true,
    });
    expect(editor).toMatchObject({ status: 403, body: { error: "access_denied" } });
    const supervisor = await call(SUPERVISOR, "PUT", `/manage/named-areas/${AREA_ID}`, {
      ...update(1),
      hidden: true,
    });
    expect(supervisor.status).toBe(200);
    expect(supervisor.body).toMatchObject({ hidden: true, version: 2 });
    // An editor may still rename it while it stays hidden.
    const rename = await call(EDITOR, "PUT", `/manage/named-areas/${AREA_ID}`, {
      ...update(2),
      hidden: true,
      name: { ar: "اسم آخر", en: "Another name" },
    });
    expect(rename.status).toBe(200);

    const members = namedAreasSchema.parse((await call(MEMBER, "GET", "/named-areas")).body);
    expect(members.areas).toEqual([]);
    const staff = namedAreaListSchema.parse(
      (await call(EDITOR, "GET", "/manage/named-areas")).body,
    );
    expect(staff.areas.map((a) => [a.id, a.hidden])).toEqual([[AREA_ID, true]]);
  });

  it("keeps an area's style (migration 008): set, kept when left out, reset with null", async () => {
    const style = { color: "#be123c", fill: 0.3, outline: "dashed", width: 3, label: false };
    const res = await call(EDITOR, "POST", "/manage/named-areas", { ...created, style });
    expect(res.status).toBe(201);
    expect(namedAreaSchema.parse(res.body).style).toEqual(style);
    const members = namedAreasSchema.parse((await call(MEMBER, "GET", "/named-areas")).body);
    expect(members.areas[0]!.style).toEqual(style);
    // About 370 m by 330 m.
    expect(members.areas[0]!.area).toBeGreaterThan(110_000);
    expect(members.areas[0]!.area).toBeLessThan(140_000);

    // update() has no style field: the stored one stays.
    const renamed = await call(
      EDITOR,
      "PUT",
      `/manage/named-areas/${AREA_ID}`,
      update(1, { name: { ar: "اسم", en: "Name" } }),
    );
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ version: 2, style });

    const reset = await call(EDITOR, "PUT", `/manage/named-areas/${AREA_ID}`, {
      ...update(2),
      style: null,
    });
    expect(reset.status).toBe(200);
    expect(reset.body).toMatchObject({ version: 3, style: null });

    const bad = await call(EDITOR, "PUT", `/manage/named-areas/${AREA_ID}`, {
      ...update(3),
      style: { ...style, fill: 0.9 },
    });
    expect(bad.status).toBe(400);
  });

  it("keeps members out of the manage routes", async () => {
    expect((await call(MEMBER, "POST", "/manage/named-areas", created)).status).toBe(403);
    expect((await call(MEMBER, "GET", "/manage/named-areas")).status).toBe(403);
  });
});
