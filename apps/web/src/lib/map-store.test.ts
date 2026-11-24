import { afterEach, describe, expect, it, vi } from "vitest";
import type { Layer, MapData, MapFeature } from "@damascus/shared";
vi.mock("../i18n", () => ({ default: { t: () => "Working layer" } }));
import { createSharedMap, planChanges } from "./map-store";

const LAYER = "30000000-0000-4000-8000-000000000001";
const OTHER = "30000000-0000-4000-8000-000000000002";
const SHAPE = "30000000-0000-4000-8000-000000000003";
const layer = (id: string, version = 1, changes: Partial<Layer> = {}): Layer => ({
  id,
  name: "Buildings",
  color: "#7c3aed",
  kind: "buildings",
  published: false,
  version,
  updatedAt: "2026-11-04T00:00:00.000Z",
  ...changes,
});
const shape = (layerId: string, version = 1, floors = 3): MapFeature => ({
  id: SHAPE,
  layerId,
  geometry: { type: "Point", coordinates: [36.25, 33.5] },
  properties: { name: "Block A", floors },
  version,
  updatedAt: "2026-11-04T00:00:00.000Z",
});

const input = { name: "Buildings", color: "#7c3aed", kind: "buildings" as const, published: false };

describe("planning the writes for a shared map change", () => {
  it("writes only what changed, as version 0 when it is new or was deleted", () => {
    const current = { layers: [layer(LAYER, 2)], features: [shape(LAYER, 4)] };
    expect(planChanges(current, current)).toEqual([]);
    expect(
      planChanges(current, { layers: [layer(LAYER, 1)], features: [shape(LAYER, 1, 5)] }),
    ).toEqual([
      {
        type: "saveFeature",
        id: SHAPE,
        input: expect.objectContaining({ properties: { name: "Block A", floors: 5 }, version: 4 }),
      },
    ]);
    // Undoing a delete: the shape comes back as version 0.
    expect(planChanges({ ...current, features: [] }, current)).toEqual([
      { type: "saveFeature", id: SHAPE, input: expect.objectContaining({ version: 0 }) },
    ]);
  });

  it("removes a layer after moving out what stays, and not its shapes one by one", () => {
    const current = { layers: [layer(LAYER, 2), layer(OTHER, 1)], features: [shape(LAYER, 4)] };
    expect(planChanges(current, { layers: [layer(OTHER)], features: [] })).toEqual([
      { type: "deleteLayer", id: LAYER, version: 2 },
    ]);
    expect(
      planChanges(current, { layers: [layer(OTHER)], features: [shape(OTHER, 4)] }).map(
        (change) => change.type,
      ),
    ).toEqual(["saveFeature", "deleteLayer"]);
  });
});

describe("the shared map store", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("aligns an existing Marota import without writing it back on an unrelated change", async () => {
    const imported = shape(LAYER, 4);
    imported.properties = {
      ...imported.properties,
      المصدر: "المخطط التنظيمي الكامل (DWG)",
      "مرجع CAD": "1263CB",
      "حالة المطابقة": "إحداثيات المخطط بإسقاط Esri المعاير في الكتل التجريبية",
    };
    const data: MapData = {
      role: "editor",
      layers: [layer(LAYER)],
      features: [imported],
    };
    const writes: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "PUT") {
          writes.push(init);
          const input = JSON.parse(String(init.body));
          data.features = [{ ...imported, ...input, version: imported.version + 1 }];
          return Response.json(data.features[0]);
        }
        return Response.json(data);
      }),
    );

    const store = createSharedMap("/api/v1", () => "token");
    const aligned = (await store.load()).features[0]!;
    expect(aligned.geometry).not.toEqual(imported.geometry);
    expect(aligned.properties["حالة المطابقة"]).toContain("101");
    await store.replace(data);
    expect(writes).toHaveLength(0);

    await store.saveFeature(aligned.id, {
      ...aligned,
      properties: { ...aligned.properties, name: "Updated" },
    });
    expect(writes).toHaveLength(1);
    expect((await store.load()).features[0]?.geometry).toEqual(aligned.geometry);
    expect((await store.history("undo")).features[0]?.geometry).toEqual(aligned.geometry);
  });

  it("undoes a new layer by deleting it on the server", async () => {
    const saved = layer(LAYER, 1);
    const data: MapData = { role: "editor", canPublish: false, layers: [], features: [] };
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (init?.method === "PUT") {
          data.layers = [saved];
          return Response.json(saved);
        }
        if (init?.method === "DELETE") {
          data.layers = [];
          return new Response(null, { status: 204 });
        }
        return Response.json(data);
      }),
    );
    const store = createSharedMap("/api/v1", () => "token");
    await store.load();
    await store.saveLayer(LAYER, { ...input, version: 0 });
    expect(store.canUndo).toBe(true);
    expect((await store.history("undo")).layers).toEqual([]);
    expect(store.canRedo).toBe(true);
    expect(calls).toEqual([
      "GET /api/v1/manage/map",
      `PUT /api/v1/manage/map/layers/${LAYER}`,
      `DELETE /api/v1/manage/map/layers/${LAYER}?version=1`,
      "GET /api/v1/manage/map",
    ]);
  });

  it("shows a refused write by its code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "access_denied" }, { status: 403 })),
    );
    const store = createSharedMap("/api/v1", () => "token");
    await expect(store.saveLayer(LAYER, { ...input, version: 0 })).rejects.toThrow("access_denied");
  });

  it("saves and deletes basemap overrides against /manage/map/overrides/:id", async () => {
    const OVERRIDE = "30000000-0000-4000-8000-000000000099";
    const poly: { type: "Polygon"; coordinates: [number, number][][] } = {
      type: "Polygon",
      coordinates: [
        [
          [36.26, 33.5],
          [36.261, 33.5],
          [36.261, 33.501],
          [36.26, 33.501],
          [36.26, 33.5],
        ],
      ],
    };
    const savedOverride = {
      id: OVERRIDE,
      kind: "hide_building" as const,
      sourceId: "osm-way-77",
      targetLayer: "building" as const,
      geometry: poly,
      replacedByFeatureId: null,
      published: false,
      reason: "Test",
      version: 1,
      updatedAt: "2026-11-24T00:00:00.000Z",
    };
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (init?.method === "PUT") return Response.json(savedOverride);
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        return Response.json({ role: "editor", layers: [], features: [], overrides: [] });
      }),
    );

    const store = createSharedMap("/api/v1", () => "token");
    await store.load();
    const res = await store.saveOverride(OVERRIDE, {
      kind: "hide_building",
      sourceId: "osm-way-77",
      targetLayer: "building",
      geometry: poly,
      published: false,
      reason: "Test",
      version: 0,
    });
    expect(res.version).toBe(1);
    await store.deleteOverride(OVERRIDE, 1);
    expect(calls).toEqual([
      "GET /api/v1/manage/map",
      `PUT /api/v1/manage/map/overrides/${OVERRIDE}`,
      `DELETE /api/v1/manage/map/overrides/${OVERRIDE}?version=1`,
    ]);
  });

  it("saves and deletes layer groups against /manage/map/groups/:id", async () => {
    const GROUP = "30000000-0000-4000-8000-000000000088";
    const PROJECT = "30000000-0000-4000-8000-000000000089";
    const savedGroup = {
      id: GROUP,
      name: "Marota City",
      projectId: PROJECT,
      zIndex: 1,
      published: false,
      version: 1,
      updatedAt: "2026-11-24T00:00:00.000Z",
    };
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (init?.method === "PUT") return Response.json(savedGroup);
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        return Response.json({
          role: "editor",
          canPublish: true,
          groups: [],
          layers: [layer(LAYER, 1, { groupId: GROUP })],
          features: [],
          overrides: [],
        });
      }),
    );

    const store = createSharedMap("/api/v1", () => "token");
    await store.load();
    const saved = await store.saveGroup(GROUP, {
      name: "Marota City",
      projectId: PROJECT,
      zIndex: 1,
      published: false,
      version: 0,
    });
    expect(saved.version).toBe(1);
    expect(saved.projectId).toBe(PROJECT);
    await store.deleteGroup(GROUP, 1, false);
    await store.deleteGroup(GROUP, 1, true);
    expect(calls).toEqual([
      "GET /api/v1/manage/map",
      `PUT /api/v1/manage/map/groups/${GROUP}`,
      `DELETE /api/v1/manage/map/groups/${GROUP}?version=1`,
      `DELETE /api/v1/manage/map/groups/${GROUP}?version=1&cascade=1`,
    ]);
  });
});
