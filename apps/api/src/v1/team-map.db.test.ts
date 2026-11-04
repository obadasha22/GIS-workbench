import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { featureSchema, layerSchema, mapSchema, publishedLayersSchema } from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";

// The shared team map (migration 009) against the local PostGIS (`pnpm db:up`).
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
const OBSERVER = "sample-observer-1";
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
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const LAYER = "30000000-0000-4000-8000-000000000001";
const SHAPE = "30000000-0000-4000-8000-000000000002";
const layer = (version: number, changes: Record<string, unknown> = {}) => ({
  name: "Buildings",
  color: "#7c3aed",
  kind: "buildings",
  published: false,
  version,
  ...changes,
});
// A made-up block in western Damascus.
const shape = (version: number, properties: Record<string, unknown> = {}) => ({
  layerId: LAYER,
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [36.25, 33.5],
        [36.2504, 33.5],
        [36.2504, 33.5003],
        [36.25, 33.5003],
        [36.25, 33.5],
      ],
    ],
  },
  properties: { name: "Block A", notes: "Team only", floors: 7, use: "residential", ...properties },
  version,
});

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query("TRUNCATE gis.features, gis.layers, gis.history");
});
afterAll(() => pool.end());

describe("team map", () => {
  it("an editor draws a building; staff read it, members do not until it is shown", async () => {
    const made = await call(EDITOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0));
    expect(made.status).toBe(200);
    expect(layerSchema.parse(made.body)).toMatchObject({ kind: "buildings", version: 1 });
    const drawn = await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0));
    expect(featureSchema.parse(drawn.body).properties.floors).toBe(7);

    const observer = await call(OBSERVER, "GET", "/manage/map");
    expect(mapSchema.parse(observer.body)).toMatchObject({ role: "viewer", canPublish: false });
    expect(observer.body.features).toHaveLength(1);
    expect((await call(OBSERVER, "PUT", `/manage/map/features/${SHAPE}`, shape(1))).status).toBe(
      403,
    );
    expect((await call(MEMBER, "GET", "/manage/map")).status).toBe(403);
    const hidden = publishedLayersSchema.parse((await call(MEMBER, "GET", "/map-layers")).body);
    expect(hidden.layers).toEqual([]);
  });

  it("showing a layer to members takes a supervisor; members get names, floors and use only", async () => {
    await call(EDITOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0));
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0));
    const refused = await call(
      EDITOR,
      "PUT",
      `/manage/map/layers/${LAYER}`,
      layer(1, { published: true }),
    );
    expect(refused.status).toBe(403);
    expect((await call(SUPERVISOR, "GET", "/manage/map")).body.canPublish).toBe(true);
    const shown = await call(
      SUPERVISOR,
      "PUT",
      `/manage/map/layers/${LAYER}`,
      layer(1, { published: true }),
    );
    expect(shown.body).toMatchObject({ published: true, version: 2 });
    // Editors still draw in a shown layer, and rename it, without changing who sees it.
    expect(
      (
        await call(
          EDITOR,
          "PUT",
          `/manage/map/layers/${LAYER}`,
          layer(2, { name: "Blocks", published: true }),
        )
      ).status,
    ).toBe(200);

    const members = publishedLayersSchema.parse((await call(MEMBER, "GET", "/map-layers")).body);
    expect(members.layers).toHaveLength(1);
    expect(members.layers[0]).toMatchObject({ name: "Blocks", kind: "buildings" });
    expect(members.layers[0]!.features[0]).toEqual({
      id: SHAPE,
      geometry: expect.objectContaining({ type: "Polygon" }),
      name: "Block A",
      floors: 7,
      use: "residential",
      area: expect.any(Number),
    });
    // About 37 m by 33 m.
    expect(members.layers[0]!.features[0]!.area).toBeGreaterThan(1100);
    expect(members.layers[0]!.features[0]!.area).toBeLessThan(1400);
    // A deleted shown layer takes a supervisor too.
    expect((await call(EDITOR, "DELETE", `/manage/map/layers/${LAYER}?version=3`)).status).toBe(
      403,
    );
  });

  it("odd floors and uses do not reach members", async () => {
    await call(SUPERVISOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0, { published: true }));
    await call(
      EDITOR,
      "PUT",
      `/manage/map/features/${SHAPE}`,
      shape(0, { floors: 2.5, use: "castle" }),
    );
    const members = publishedLayersSchema.parse((await call(MEMBER, "GET", "/map-layers")).body);
    expect(members.layers[0]!.features[0]).toMatchObject({ floors: null, use: null });
  });

  it("a stale version is a conflict; a delete keeps the row so undo brings it back", async () => {
    await call(EDITOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0));
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0));
    expect((await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0))).status).toBe(409);
    expect((await call(EDITOR, "DELETE", `/manage/map/features/${SHAPE}?version=5`)).status).toBe(
      409,
    );
    expect((await call(EDITOR, "DELETE", `/manage/map/features/${SHAPE}?version=1`)).status).toBe(
      204,
    );
    expect((await call(EDITOR, "GET", "/manage/map")).body.features).toEqual([]);

    // Version 0 brings it back, one version on.
    const back = await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0));
    expect(back.body).toMatchObject({ id: SHAPE, version: 3 });

    // A layer goes with its shapes, and comes back without them.
    expect((await call(EDITOR, "DELETE", `/manage/map/layers/${LAYER}?version=1`)).status).toBe(
      204,
    );
    const after = mapSchema.parse((await call(EDITOR, "GET", "/manage/map")).body);
    expect(after.layers).toEqual([]);
    expect(after.features).toEqual([]);
    expect((await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0))).status).toBe(409);
    expect((await call(EDITOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0))).body.version).toBe(
      3,
    );

    const { rows } = await pool.query<{ entity_type: string; version: number; deleted: boolean }>(
      `SELECT entity_type, version, (snapshot->>'deleted')::boolean AS deleted
       FROM gis.history ORDER BY id`,
    );
    expect(rows.map((r) => `${r.entity_type}${r.version}${r.deleted ? "x" : ""}`)).toEqual([
      "layer1",
      "feature1",
      "feature2x",
      "feature3",
      "layer2x",
      "feature4x",
      "layer3",
    ]);
  });

  it("one shape can be shown on its own (migration 010), by a supervisor only", async () => {
    const OTHER = "30000000-0000-4000-8000-000000000003";
    await call(EDITOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0));
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0));
    await call(EDITOR, "PUT", `/manage/map/features/${OTHER}`, shape(0, { name: "Block B" }));

    // An editor may not show it; a supervisor may.
    const editor = await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, {
      ...shape(1),
      published: true,
    });
    expect(editor).toMatchObject({ status: 403, body: { error: "access_denied" } });
    const shown = await call(SUPERVISOR, "PUT", `/manage/map/features/${SHAPE}`, {
      ...shape(1),
      published: true,
    });
    expect(shown.status).toBe(200);
    expect(featureSchema.parse(shown.body)).toMatchObject({ published: true, version: 2 });

    // Members get the layer with that shape only.
    const members = publishedLayersSchema.parse((await call(MEMBER, "GET", "/map-layers")).body);
    expect(members.layers.map((l) => l.features.map((f) => f.name))).toEqual([["Block A"]]);

    // Left out, the editor's rename keeps it shown; deleting it, or its layer, takes a supervisor.
    const renamed = await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(2));
    expect(renamed.body).toMatchObject({ published: true, version: 3 });
    expect((await call(EDITOR, "DELETE", `/manage/map/features/${SHAPE}?version=3`)).status).toBe(
      403,
    );
    expect((await call(EDITOR, "DELETE", `/manage/map/layers/${LAYER}?version=1`)).status).toBe(
      403,
    );
    expect(
      (await call(SUPERVISOR, "DELETE", `/manage/map/features/${SHAPE}?version=3`)).status,
    ).toBe(204);
    const after = publishedLayersSchema.parse((await call(MEMBER, "GET", "/map-layers")).body);
    expect(after.layers).toEqual([]);
  });
});
