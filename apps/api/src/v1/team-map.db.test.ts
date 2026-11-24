import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  basemapOverrideSchema,
  featureSchema,
  featuresPageSchema,
  gisHistoryEntrySchema,
  layerCatalogSchema,
  layerGroupSchema,
  layerSchema,
  mapSchema,
  publishedBasemapOverrideSchema,
  publishedLayersSchema,
} from "@damascus/shared";
import { pgDb, testDbPool } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";

// The shared team map (migrations 009, 010, 013) against local PostGIS (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = testDbPool(url);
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

const GROUP = "30000000-0000-4000-8000-000000000010";
const LAYER = "30000000-0000-4000-8000-000000000001";
const LAYER_2 = "30000000-0000-4000-8000-000000000011";
const SHAPE = "30000000-0000-4000-8000-000000000002";
const SHAPE_2 = "30000000-0000-4000-8000-000000000003";
const SHAPE_3 = "30000000-0000-4000-8000-000000000004";
const OVERRIDE_1 = "30000000-0000-4000-8000-000000000020";
const OVERRIDE_2 = "30000000-0000-4000-8000-000000000021";

const layer = (version: number, changes: Record<string, unknown> = {}) => ({
  name: "Buildings",
  color: "#7c3aed",
  kind: "buildings",
  published: false,
  version,
  ...changes,
});

// A made-up block in western Damascus.
const shape = (
  version: number,
  properties: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) => ({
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
  ...extra,
});

const OUTER_RING: [number, number][] = [
  [36.25, 33.5],
  [36.252, 33.5],
  [36.252, 33.502],
  [36.25, 33.502],
  [36.25, 33.5],
];
const HOLE_RING: [number, number][] = [
  [36.2505, 33.5005],
  [36.2515, 33.5005],
  [36.2515, 33.5015],
  [36.2505, 33.5015],
  [36.2505, 33.5005],
];
const SECOND_BLOCK: [number, number][] = [
  [36.26, 33.5],
  [36.261, 33.5],
  [36.261, 33.501],
  [36.26, 33.501],
  [36.26, 33.5],
];

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query(
    "TRUNCATE gis.basemap_overrides, gis.features, gis.layers, gis.layer_groups, gis.history",
  );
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
    await call(EDITOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0));
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0));
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE_2}`, shape(0, { name: "Block B" }));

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

    const members = publishedLayersSchema.parse((await call(MEMBER, "GET", "/map-layers")).body);
    expect(members.layers.map((l) => l.features.map((f) => f.name))).toEqual([["Block A"]]);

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

  it("supports layer groups CRUD, supervisor publish guard, unlink & cascade delete", async () => {
    expect(
      (
        await call(EDITOR, "PUT", `/manage/map/groups/${GROUP}`, {
          name: "Marota Plan 101",
          published: true,
          version: 0,
        })
      ).status,
    ).toBe(403);

    const g1 = await call(EDITOR, "PUT", `/manage/map/groups/${GROUP}`, {
      name: "Marota Plan 101",
      zIndex: 10,
      version: 0,
    });
    expect(g1.status).toBe(200);
    expect(layerGroupSchema.parse(g1.body)).toMatchObject({
      name: "Marota Plan 101",
      zIndex: 10,
      published: false,
      version: 1,
    });

    await call(
      EDITOR,
      "PUT",
      `/manage/map/layers/${LAYER}`,
      layer(0, {
        kind: "zoning",
        groupId: GROUP,
        zIndex: 5,
        crsSource: "EPSG:22780",
        style: {
          hatch: "diagonal",
          colorBy: "zoning_code",
          rules: [{ value: "S", color: "#eab308" }],
        },
      }),
    );
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0));

    // Delete without cascade unlinks layer but keeps layer + feature
    expect((await call(EDITOR, "DELETE", `/manage/map/groups/${GROUP}?version=1`)).status).toBe(
      204,
    );
    const afterUnlink = mapSchema.parse((await call(EDITOR, "GET", "/manage/map")).body);
    expect(afterUnlink.groups).toEqual([]);
    expect(afterUnlink.layers).toHaveLength(1);
    expect(afterUnlink.layers[0]!.groupId).toBeNull();

    // Revive group, attach layer, cascade delete removes group + layer + feature
    await call(EDITOR, "PUT", `/manage/map/groups/${GROUP}`, {
      name: "Marota Plan 101",
      version: 0,
    });
    await call(
      EDITOR,
      "PUT",
      `/manage/map/layers/${LAYER}`,
      layer(2, { kind: "zoning", groupId: GROUP }),
    );
    expect(
      (await call(EDITOR, "DELETE", `/manage/map/groups/${GROUP}?version=3&cascade=1`)).status,
    ).toBe(204);
    const afterCascade = mapSchema.parse((await call(EDITOR, "GET", "/manage/map")).body);
    expect(afterCascade.layers).toEqual([]);
    expect(afterCascade.features).toEqual([]);
  });

  it("enforces locked layers, strict_schema, review_status, and showToClients RBAC", async () => {
    const schemaFields = [
      {
        key: "zoning_code",
        labelAr: "الرمز التنظيمي",
        labelEn: "Zoning Code",
        type: "select",
        required: true,
        options: ["S", "H", "B"],
        showToClients: true,
      },
      {
        key: "internal_ref",
        labelAr: "مرجع داخلي",
        labelEn: "Internal Ref",
        type: "text",
        showToClients: false,
      },
    ];

    // Editor cannot set showToClients: true, locked: true, or reviewStatus: approved
    expect(
      (
        await call(
          EDITOR,
          "PUT",
          `/manage/map/layers/${LAYER}`,
          layer(0, { fieldSchema: schemaFields }),
        )
      ).status,
    ).toBe(403);
    expect(
      (await call(EDITOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0, { locked: true }))).status,
    ).toBe(403);
    expect(
      (
        await call(
          EDITOR,
          "PUT",
          `/manage/map/layers/${LAYER}`,
          layer(0, { reviewStatus: "approved" }),
        )
      ).status,
    ).toBe(403);

    // Editor CAN create draft and transition draft -> in_review
    const created = await call(
      EDITOR,
      "PUT",
      `/manage/map/layers/${LAYER}`,
      layer(0, {
        kind: "zoning",
        strictSchema: true,
        fieldSchema: [{ ...schemaFields[0], showToClients: false }, schemaFields[1]],
        metadata: { allowedGeometries: ["Polygon", "MultiPolygon"] },
      }),
    );
    expect(created.status).toBe(200);
    expect(
      (
        await call(
          EDITOR,
          "PUT",
          `/manage/map/layers/${LAYER}`,
          layer(1, {
            kind: "zoning",
            strictSchema: true,
            fieldSchema: [{ ...schemaFields[0], showToClients: false }, schemaFields[1]],
            metadata: { allowedGeometries: ["Polygon", "MultiPolygon"] },
            reviewStatus: "in_review",
          }),
        )
      ).status,
    ).toBe(200);

    // strictSchema rejects missing/invalid required field, and allowedGeometries rejects Point
    expect(
      (await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0, { zoning_code: "BAD" })))
        .status,
    ).toBe(400);
    expect(
      (
        await call(
          EDITOR,
          "PUT",
          `/manage/map/features/${SHAPE}`,
          shape(
            0,
            { zoning_code: "S" },
            { geometry: { type: "Point", coordinates: [36.25, 33.5] } },
          ),
        )
      ).status,
    ).toBe(400);

    // Valid MultiPolygon with courtyard hole succeeds
    const multi = await call(
      EDITOR,
      "PUT",
      `/manage/map/features/${SHAPE}`,
      shape(
        0,
        { zoning_code: "S", internal_ref: "SECRET-42" },
        {
          geometry: { type: "MultiPolygon", coordinates: [[OUTER_RING, HOLE_RING], [SECOND_BLOCK]] },
          style: { hatch: "crosshatch", roadWidthMeters: 20 },
          basemapSourceId: "osm-way-999",
        },
      ),
    );
    expect(multi.status).toBe(200);
    expect(featureSchema.parse(multi.body).geometry.type).toBe("MultiPolygon");

    // Supervisor approves, locks, publishes, and enables showToClients on zoning_code
    const approved = await call(
      SUPERVISOR,
      "PUT",
      `/manage/map/layers/${LAYER}`,
      layer(2, {
        kind: "zoning",
        published: true,
        locked: true,
        strictSchema: true,
        fieldSchema: schemaFields,
        reviewStatus: "approved",
        reviewNote: "Verified against Plan 101",
      }),
    );
    expect(approved.status).toBe(200);

    // Locked layer blocks editor writes/deletes, allows supervisor
    expect(
      (await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(1, { zoning_code: "H" })))
        .status,
    ).toBe(403);
    expect((await call(EDITOR, "DELETE", `/manage/map/features/${SHAPE}?version=1`)).status).toBe(
      403,
    );

    // Member GET /map-layers gets MultiPolygon area + opted-in zoning_code under extraProperties,
    // NEVER internal_ref or notes!
    const members = publishedLayersSchema.parse((await call(MEMBER, "GET", "/map-layers")).body);
    expect(members.layers).toHaveLength(1);
    expect(members.layers[0]!.fieldSchema?.map((f) => f.key)).toEqual(["zoning_code"]);
    const pubFeat = members.layers[0]!.features[0]!;
    expect(pubFeat.area).toBeGreaterThan(30000);
    expect(pubFeat.extraProperties).toEqual({ zoning_code: "S" });
    expect(pubFeat.extraProperties).not.toHaveProperty("internal_ref");
    expect(pubFeat.extraProperties).not.toHaveProperty("notes");
  });

  it("supports GET /manage/map/layers catalog, ?metaOnly=1, and filtered/cursor GET /manage/map/features", async () => {
    await call(EDITOR, "PUT", `/manage/map/groups/${GROUP}`, { name: "District A", version: 0 });
    await call(EDITOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0, { groupId: GROUP }));
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0, { name: "Alpha Plot" }));
    await call(
      EDITOR,
      "PUT",
      `/manage/map/features/${SHAPE_2}`,
      shape(
        0,
        { name: "Beta Plot" },
        {
          geometry: { type: "Point", coordinates: [36.35, 33.55] },
        },
      ),
    );
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE_3}`, shape(0, { name: "Gamma Plot" }));

    // Lightweight catalog with featureCount and accessPackageIds (seeded default "Everything" package)
    const catalog = layerCatalogSchema.parse(
      (await call(OBSERVER, "GET", "/manage/map/layers")).body,
    );
    expect(catalog.groups).toHaveLength(1);
    expect(catalog.layers).toHaveLength(1);
    expect(catalog.layers[0]!.featureCount).toBe(3);
    expect(catalog.layers[0]!.updatedBy).toBe(EDITOR);
    expect(catalog.layers[0]!.accessPackageIds.length).toBeGreaterThanOrEqual(1);

    // ?metaOnly=1 omits geometries and reports featureCounts + totalFeatures
    const meta = mapSchema.parse((await call(EDITOR, "GET", "/manage/map?metaOnly=1")).body);
    expect(meta.features).toEqual([]);
    expect(meta.totalFeatures).toBe(3);
    expect(meta.featureCounts?.[LAYER]).toBe(3);

    // Filtered bbox query matches western Damascus plots (SHAPE & SHAPE_3), excludes SHAPE_2 at 36.35
    const inBox = featuresPageSchema.parse(
      (
        await call(
          EDITOR,
          "GET",
          `/manage/map/features?groupId=${GROUP}&bbox=36.24,33.49,36.26,33.51`,
        )
      ).body,
    );
    expect(inBox.total).toBe(2);
    expect(inBox.features.map((f) => f.id)).toEqual([SHAPE, SHAPE_3]);

    // Text search q + sort by name + cursor pagination (limit=1)
    const page1 = featuresPageSchema.parse(
      (await call(EDITOR, "GET", `/manage/map/features?layerId=${LAYER}&q=Plot&sort=name&limit=1`))
        .body,
    );
    expect(page1.total).toBe(3);
    expect(page1.truncated).toBe(true);
    expect(page1.features[0]!.properties.name).toBe("Alpha Plot");
    expect(page1.nextCursor).toBeTruthy();

    const page2 = featuresPageSchema.parse(
      (
        await call(
          EDITOR,
          "GET",
          `/manage/map/features?layerId=${LAYER}&q=Plot&sort=name&limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`,
        )
      ).body,
    );
    expect(page2.truncated).toBe(false);
    expect(page2.features.map((f) => f.properties.name)).toEqual(["Beta Plot", "Gamma Plot"]);
  });

  it("supports PATCH /manage/map/features/batch, layer duplication, and history restore", async () => {
    await call(EDITOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0, { name: "Source Layer" }));
    await call(EDITOR, "PUT", `/manage/map/layers/${LAYER_2}`, layer(0, { name: "Target Layer" }));
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0, { name: "F1", tag: "old" }));
    await call(
      EDITOR,
      "PUT",
      `/manage/map/features/${SHAPE_2}`,
      shape(0, { name: "F2", tag: "old" }),
    );

    // Batch update_properties
    const patched = await call(EDITOR, "PATCH", "/manage/map/features/batch", {
      action: "update_properties",
      ids: [SHAPE, SHAPE_2],
      set: { district: "Mazzeh" },
      unset: ["tag"],
    });
    expect(patched).toEqual({ status: 200, body: { updated: 2, ids: [SHAPE, SHAPE_2] } });

    // Batch set_published refused for editor, allowed for supervisor
    expect(
      (
        await call(EDITOR, "PATCH", "/manage/map/features/batch", {
          action: "set_published",
          ids: [SHAPE],
          published: true,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(SUPERVISOR, "PATCH", "/manage/map/features/batch", {
          action: "set_published",
          ids: [SHAPE],
          published: true,
        })
      ).status,
    ).toBe(200);

    // Batch move_layer
    expect(
      (
        await call(EDITOR, "PATCH", "/manage/map/features/batch", {
          action: "move_layer",
          ids: [SHAPE_2],
          layerId: LAYER_2,
        })
      ).status,
    ).toBe(200);

    // Batch delete fails for editor if selection contains published feature
    expect(
      (
        await call(EDITOR, "PATCH", "/manage/map/features/batch", {
          action: "delete",
          ids: [SHAPE, SHAPE_2],
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(EDITOR, "PATCH", "/manage/map/features/batch", {
          action: "delete",
          ids: [SHAPE_2],
        })
      ).status,
    ).toBe(200);

    // Duplicate layer with copyFeatures: true resets published/locked/reviewStatus
    const dup = await call(EDITOR, "POST", `/manage/map/layers/${LAYER}/duplicate`, {
      name: "Cloned Layer",
      copyFeatures: true,
    });
    expect(dup.status).toBe(201);
    expect(dup.body.featuresCopied).toBe(1);
    expect(layerSchema.parse(dup.body.layer)).toMatchObject({
      name: "Cloned Layer",
      published: false,
      locked: false,
      reviewStatus: "draft",
    });

    // History timeline & 1-click restore brings deleted SHAPE_2 back as a new version
    const hist = await call(
      OBSERVER,
      "GET",
      `/manage/map/history?entityType=feature&entityId=${SHAPE_2}`,
    );
    expect(hist.status).toBe(200);
    const entries = (hist.body.entries as unknown[]).map((e) => gisHistoryEntrySchema.parse(e));
    expect(entries.length).toBeGreaterThanOrEqual(3);
    const v1Entry = entries.find((e) => e.version === 1)!;

    const restored = await call(EDITOR, "POST", `/manage/map/history/${v1Entry.id}/restore`);
    expect(restored.status).toBe(200);
    expect(featureSchema.parse(restored.body.record)).toMatchObject({
      id: SHAPE_2,
      layerId: LAYER,
      version: 5,
    });
    expect(restored.body.record.properties.tag).toBe("old");
  });

  it("supports chunked POST /manage/map/import and basemap overrides governance", async () => {
    // Non-supervisor cannot import published: true
    expect(
      (
        await call(EDITOR, "POST", "/manage/map/import", {
          group: { id: GROUP, name: "Imported Plan", published: true, version: 0 },
          layers: [],
          features: [],
        })
      ).status,
    ).toBe(403);

    const imported = await call(EDITOR, "POST", "/manage/map/import", {
      group: { id: GROUP, name: "Imported Plan", version: 0 },
      layers: [
        {
          id: LAYER,
          name: "Imported Roads",
          color: "#0ea5e9",
          kind: "routes",
          crsSource: "EPSG:22780",
          version: 0,
        },
      ],
      features: [
        {
          id: SHAPE,
          layerId: LAYER,
          geometry: {
            type: "MultiLineString",
            coordinates: [
              [
                [36.25, 33.5],
                [36.255, 33.505],
              ],
            ],
          },
          properties: { name: "Corridor 1" },
          style: { roadWidthMeters: 30, direction: "twoway" },
          version: 0,
        },
      ],
    });
    expect(imported.status).toBe(200);
    expect(imported.body).toMatchObject({
      layersCreated: 1,
      featuresCreated: 1,
      totalWorkspaceFeatures: 1,
    });

    // Basemap overrides: editor drafts stay hidden from members until supervisor publishes
    const ov1 = await call(EDITOR, "PUT", `/manage/map/overrides/${OVERRIDE_1}`, {
      kind: "hide_building",
      sourceId: "osm-way-12345",
      targetLayer: "building",
      geometry: { type: "Polygon", coordinates: [OUTER_RING] },
      reason: "Demolished for Marota redevelopment",
      version: 0,
    });
    expect(ov1.status).toBe(200);
    expect(basemapOverrideSchema.parse(ov1.body)).toMatchObject({
      kind: "hide_building",
      published: false,
      version: 1,
    });
    expect((await call(MEMBER, "GET", "/basemap-overrides")).body.overrides).toEqual([]);

    // Editor cannot publish override; supervisor publishes clear_zone + hide_building
    expect(
      (
        await call(EDITOR, "PUT", `/manage/map/overrides/${OVERRIDE_1}`, {
          kind: "hide_building",
          sourceId: "osm-way-12345",
          targetLayer: "building",
          geometry: { type: "Polygon", coordinates: [OUTER_RING] },
          published: true,
          version: 1,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(SUPERVISOR, "PUT", `/manage/map/overrides/${OVERRIDE_1}`, {
          kind: "hide_building",
          sourceId: "osm-way-12345",
          targetLayer: "building",
          geometry: { type: "Polygon", coordinates: [OUTER_RING] },
          reason: "Internal demolition note",
          published: true,
          version: 1,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(SUPERVISOR, "PUT", `/manage/map/overrides/${OVERRIDE_2}`, {
          kind: "clear_zone",
          targetLayer: "all",
          geometry: { type: "Polygon", coordinates: [OUTER_RING] },
          published: true,
          version: 0,
        })
      ).status,
    ).toBe(200);

    const pubOv = await call(MEMBER, "GET", "/basemap-overrides");
    expect(pubOv.status).toBe(200);
    expect(pubOv.body.overrides).toHaveLength(2);
    for (const ov of pubOv.body.overrides) {
      expect(publishedBasemapOverrideSchema.parse(ov)).toBeTruthy();
      expect(ov).not.toHaveProperty("reason");
    }

    // Editor cannot delete published override; supervisor can
    expect((await call(EDITOR, "DELETE", `/manage/map/overrides/${OVERRIDE_1}?version=2`)).status).toBe(
      403,
    );
    expect(
      (await call(SUPERVISOR, "DELETE", `/manage/map/overrides/${OVERRIDE_1}?version=2`)).status,
    ).toBe(204);
  });

  it("still enforces client access package layer filtering on GET /map-layers", async () => {
    await call(SUPERVISOR, "PUT", `/manage/map/layers/${LAYER}`, layer(0, { published: true }));
    await call(SUPERVISOR, "PUT", `/manage/map/layers/${LAYER_2}`, layer(0, { published: true }));
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE}`, shape(0));
    await call(EDITOR, "PUT", `/manage/map/features/${SHAPE_2}`, shape(0, { name: "B2" }, { layerId: LAYER_2 }));

    // Restrict MEMBER via access_overrides to only LAYER
    await pool.query(
      `UPDATE realestate.users SET access_overrides = $1::jsonb WHERE id = $2`,
      [JSON.stringify({ teamLayers: [LAYER] }), MEMBER],
    );
    const restricted = publishedLayersSchema.parse(
      (await call(MEMBER, "GET", "/map-layers")).body,
    );
    expect(restricted.layers.map((l) => l.id)).toEqual([LAYER]);
  });

  it("blocks non-supervisor POST /manage/map/import overwrites of protected groups, layers, and features", async () => {
    // Seed a published group, a published layer, a locked layer, an approved/showToClients draft layer, and a published feature
    expect(
      (
        await call(SUPERVISOR, "PUT", `/manage/map/groups/${GROUP}`, {
          name: "Protected Group",
          published: true,
          version: 0,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          SUPERVISOR,
          "PUT",
          `/manage/map/layers/${LAYER}`,
          layer(0, { name: "Published Layer", published: true }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          SUPERVISOR,
          "PUT",
          `/manage/map/layers/${LAYER_2}`,
          layer(0, { name: "Locked Layer", locked: true }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          SUPERVISOR,
          "PUT",
          `/manage/map/features/${SHAPE}`,
          shape(0, { name: "Published Shape" }, { layerId: LAYER, published: true }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          SUPERVISOR,
          "PUT",
          `/manage/map/features/${SHAPE_2}`,
          shape(0, { name: "Locked Layer Shape" }, { layerId: LAYER_2 }),
        )
      ).status,
    ).toBe(200);

    // 1. Editor cannot overwrite existing published group via import
    const gRes = await call(EDITOR, "POST", "/manage/map/import", {
      group: { id: GROUP, name: "Hijacked Group", published: false, version: 0 },
      layers: [],
      features: [],
    });
    expect(gRes).toEqual({ status: 403, body: { error: "access_denied" } });
    const gRow = await pool.query(`SELECT name, published FROM gis.layer_groups WHERE id = $1`, [
      GROUP,
    ]);
    expect(gRow.rows[0]).toEqual({ name: "Protected Group", published: true });

    // 2. Editor cannot overwrite existing published layer via import
    const lPubRes = await call(EDITOR, "POST", "/manage/map/import", {
      layers: [
        {
          id: LAYER,
          name: "Hijacked Published Layer",
          color: "#000000",
          kind: "general",
          published: false,
          version: 0,
        },
      ],
      features: [],
    });
    expect(lPubRes).toEqual({ status: 403, body: { error: "access_denied" } });
    const lPubRow = await pool.query(`SELECT name, published FROM gis.layers WHERE id = $1`, [LAYER]);
    expect(lPubRow.rows[0]).toEqual({ name: "Published Layer", published: true });

    // 3. Editor cannot overwrite existing locked layer via import
    const lLockRes = await call(EDITOR, "POST", "/manage/map/import", {
      layers: [
        {
          id: LAYER_2,
          name: "Hijacked Locked Layer",
          color: "#000000",
          kind: "general",
          locked: false,
          version: 0,
        },
      ],
      features: [],
    });
    expect(lLockRes).toEqual({ status: 403, body: { error: "access_denied" } });
    const lLockRow = await pool.query(`SELECT name, locked FROM gis.layers WHERE id = $1`, [
      LAYER_2,
    ]);
    expect(lLockRow.rows[0]).toEqual({ name: "Locked Layer", locked: true });

    // 4. Editor cannot strip showToClients or overwrite approved review_status via import
    const LAYER_3 = "33333333-3333-4333-8333-333333333333";
    expect(
      (
        await call(
          SUPERVISOR,
          "PUT",
          `/manage/map/layers/${LAYER_3}`,
          layer(0, {
            name: "Curated Layer",
            reviewStatus: "draft",
            fieldSchema: [
              {
                key: "parcel_no",
                labelAr: "رقم المقسم",
                labelEn: "Parcel No",
                type: "text",
                showToClients: true,
              },
            ],
          }),
        )
      ).status,
    ).toBe(200);
    const lSchemaRes = await call(EDITOR, "POST", "/manage/map/import", {
      layers: [
        {
          id: LAYER_3,
          name: "Stripped Schema",
          color: "#000000",
          kind: "general",
          fieldSchema: [],
          version: 0,
        },
      ],
      features: [],
    });
    expect(lSchemaRes).toEqual({ status: 403, body: { error: "access_denied" } });
    const lSchemaRow = await pool.query(`SELECT name, field_schema FROM gis.layers WHERE id = $1`, [
      LAYER_3,
    ]);
    expect(lSchemaRow.rows[0].name).toBe("Curated Layer");
    expect(lSchemaRow.rows[0].field_schema).toHaveLength(1);

    // 5. Editor cannot overwrite an existing published feature or a feature on a locked layer via import
    const UNLOCKED_LAYER = "44444444-4444-4444-8444-444444444444";
    expect(
      (await call(EDITOR, "PUT", `/manage/map/layers/${UNLOCKED_LAYER}`, layer(0, { name: "Open" })))
        .status,
    ).toBe(200);

    const fPubRes = await call(EDITOR, "POST", "/manage/map/import", {
      layers: [],
      features: [
        {
          id: SHAPE,
          layerId: UNLOCKED_LAYER,
          geometry: { type: "Point", coordinates: [36.28, 33.51] },
          properties: { name: "Hijacked Published Feature" },
          published: false,
          version: 0,
        },
      ],
    });
    expect(fPubRes).toEqual({ status: 403, body: { error: "access_denied" } });
    const fPubRow = await pool.query(
      `SELECT layer_id, published, properties->>'name' AS name FROM gis.features WHERE id = $1`,
      [SHAPE],
    );
    expect(fPubRow.rows[0]).toEqual({
      layer_id: LAYER,
      published: true,
      name: "Published Shape",
    });

    const fLockedRes = await call(EDITOR, "POST", "/manage/map/import", {
      layers: [],
      features: [
        {
          id: SHAPE_2,
          layerId: UNLOCKED_LAYER,
          geometry: { type: "Point", coordinates: [36.28, 33.51] },
          properties: { name: "Stolen From Locked Layer" },
          published: false,
          version: 0,
        },
      ],
    });
    expect(fLockedRes).toEqual({ status: 403, body: { error: "access_denied" } });
    const fLockedRow = await pool.query(
      `SELECT layer_id, properties->>'name' AS name FROM gis.features WHERE id = $1`,
      [SHAPE_2],
    );
    expect(fLockedRow.rows[0]).toEqual({ layer_id: LAYER_2, name: "Locked Layer Shape" });
  });

  it("blocks non-supervisor history restore of showToClients or approved layer snapshots and handles invalid feature snapshot layerId", async () => {
    // Version 1: supervisor creates layer with showToClients: true
    expect(
      (
        await call(
          SUPERVISOR,
          "PUT",
          `/manage/map/layers/${LAYER}`,
          layer(0, {
            name: "With Client Field",
            fieldSchema: [
              {
                key: "code",
                labelAr: "الرمز",
                labelEn: "Code",
                type: "text",
                showToClients: true,
              },
            ],
          }),
        )
      ).status,
    ).toBe(200);
    // Version 2: supervisor approves layer (without showToClients)
    expect(
      (
        await call(
          SUPERVISOR,
          "PUT",
          `/manage/map/layers/${LAYER}`,
          layer(1, { name: "Approved Layer", reviewStatus: "approved", fieldSchema: [] }),
        )
      ).status,
    ).toBe(200);
    // Version 3: supervisor resets layer back to plain draft so live layer is draft & no showToClients
    expect(
      (
        await call(
          SUPERVISOR,
          "PUT",
          `/manage/map/layers/${LAYER}`,
          layer(2, { name: "Plain Draft", reviewStatus: "draft", fieldSchema: [] }),
        )
      ).status,
    ).toBe(200);

    const hist = await call(OBSERVER, "GET", `/manage/map/history?entityType=layer&entityId=${LAYER}`);
    expect(hist.status).toBe(200);
    const entries = (hist.body.entries as unknown[]).map((e) => gisHistoryEntrySchema.parse(e));
    const v1ClientField = entries.find((e) => e.version === 1)!;
    const v2Approved = entries.find((e) => e.version === 2)!;

    // Editor cannot restore snapshot introducing showToClients: true
    expect(
      await call(EDITOR, "POST", `/manage/map/history/${v1ClientField.id}/restore`),
    ).toEqual({ status: 403, body: { error: "access_denied" } });

    // Editor cannot restore snapshot carrying reviewStatus: "approved"
    expect(
      await call(EDITOR, "POST", `/manage/map/history/${v2Approved.id}/restore`),
    ).toEqual({ status: 403, body: { error: "access_denied" } });

    // Supervisor can still restore v2Approved, and once live layer is approved, editor cannot restore v3 draft over it
    expect(
      (await call(SUPERVISOR, "POST", `/manage/map/history/${v2Approved.id}/restore`)).status,
    ).toBe(200);
    const v3Draft = entries.find((e) => e.version === 3)!;
    expect(await call(EDITOR, "POST", `/manage/map/history/${v3Draft.id}/restore`)).toEqual({
      status: 403,
      body: { error: "access_denied" },
    });

    // Feature restore with malformed non-UUID layerId in snapshot returns 409 conflict (not 500)
    const badHist = await pool.query<{ id: string }>(
      `INSERT INTO gis.history (entity_type, entity_id, version, actor_id, snapshot)
       VALUES ('feature', $1::uuid, 99, $2, '{"layerId":"not-a-uuid","properties":{}}'::jsonb)
       RETURNING id`,
      [SHAPE, EDITOR],
    );
    expect(
      await call(SUPERVISOR, "POST", `/manage/map/history/${badHist.rows[0]!.id}/restore`),
    ).toEqual({ status: 409, body: { error: "conflict" } });
  });
});
