/// <reference types="node" />
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { fromWgs84, type LayerGroup, type MapData, type Project } from "@damascus/shared";

const storage = vi.hoisted(() => {
  const map = new Map<string, string>([["locale", "en"]]);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  });
  return map;
});

import MasterPlanImportModal, {
  computeFeaturesBounds,
  normalizeImportedGeometries,
  prepareImportPayload,
  solveGcpDraftRows,
} from "./MasterPlanImportModal";
import {
  chunkImportBatch,
  createSharedMap,
  type ImportBatchFeature,
  type ImportBatchLayer,
} from "../lib/map-store";
import { localMap } from "../lib/local-map";
import {
  ApiGisLayersClient,
  GisLayersError,
  LocalGisLayersClient,
} from "../admin/data/gis-layers";
import { postprocessDocument, type CadDocument } from "../map/importers";

beforeAll(async () => {
  storage.set("locale", "en");
  const { default: i18n } = await import("../i18n");
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    clear: () => storage.clear(),
  });
});

function buildSampleMarotaDoc(): CadDocument {
  // Project a 50m x 40m Damascus plot into EPSG:22780 (Levant Stereographic)
  const p1 = fromWgs84([36.258, 33.494], "EPSG:22780");
  const p2 = fromWgs84([36.259, 33.494], "EPSG:22780");
  const p3 = fromWgs84([36.259, 33.495], "EPSG:22780");
  const p4 = fromWgs84([36.258, 33.495], "EPSG:22780");
  const textPt = fromWgs84([36.2585, 33.4945], "EPSG:22780");

  return {
    format: "dwg",
    fileName: "marota-plan-101.dwg",
    detectedCrs: { crs: "EPSG:22780", confidence: "high" },
    currentCrs: "EPSG:22780",
    outOfRegionCount: 1,
    warnings: [],
    layers: [
      {
        name: "PLOTS",
        color: "#037E87",
        frozen: false,
        off: false,
        entityCount: 2,
        defaultSelected: true,
      },
      {
        name: "FURNITURE",
        color: "#8A5A0B",
        frozen: true,
        off: false,
        entityCount: 1,
        defaultSelected: false,
      },
      {
        name: "HIDDEN_NOTES",
        color: "#4A7BB7",
        frozen: false,
        off: true,
        entityCount: 1,
        defaultSelected: false,
      },
    ],
    features: [
      {
        id: "ent-plot-1",
        sourceLayer: "PLOTS",
        entityType: "LWPOLYLINE",
        geometry: {
          type: "Polygon",
          coordinates: [[p1, p2, p3, p4, p1]],
        },
        properties: { zone: "Residential" },
      },
      {
        // Legend outlier near CAD origin (0, 0)
        id: "ent-legend",
        sourceLayer: "PLOTS",
        entityType: "POINT",
        geometry: {
          type: "Point",
          coordinates: [5, 5],
        },
        properties: { name: "Legend Box" },
      },
      {
        id: "ent-insert",
        sourceLayer: "PLOTS",
        entityType: "INSERT",
        geometry: {
          type: "Point",
          coordinates: textPt,
        },
        properties: { blockName: "TREE_BLOCK" },
      },
      {
        id: "ent-frozen",
        sourceLayer: "FURNITURE",
        entityType: "POINT",
        geometry: {
          type: "Point",
          coordinates: textPt,
        },
        properties: { name: "Frozen item" },
      },
    ],
    textEntities: [
      {
        text: "S115",
        position: textPt,
        layer: "PLOTS",
      },
    ],
  };
}

const EXISTING_GROUPS: LayerGroup[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Marota City",
    projectId: null,
    zIndex: 0,
    published: false,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
];

const PROJECTS: Pick<Project, "id" | "name">[] = [
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: { ar: "ماروتا سيتي", en: "Marota City" },
  },
];

describe("MasterPlanImportModal (GP-13)", () => {
  it("renders nothing when closed", () => {
    const html = renderToString(
      <MasterPlanImportModal
        open={false}
        existingGroups={EXISTING_GROUPS}
        projects={PROJECTS}
        onClose={() => {}}
        onExecuteImport={async () => {}}
      />,
    );
    expect(html).toBe("");
  });

  it("renders Step 1 with drag-and-drop zone, accepted spatial extensions, and format chips", () => {
    const html = renderToString(
      <MasterPlanImportModal
        open={true}
        existingGroups={EXISTING_GROUPS}
        projects={PROJECTS}
        onClose={() => {}}
        onExecuteImport={async () => {}}
      />,
    );
    expect(html).toContain('data-testid="master-plan-import-modal"');
    expect(html).toContain('data-testid="master-plan-stepper"');
    expect(html).toContain('data-testid="import-step-1"');
    expect(html).toContain('accept=".dwg,.dxf,.zip,.kml,.kmz,.geojson,.json,.csv"');
    expect(html).toContain(".DWG");
    expect(html).toContain(".DXF");
    expect(html).toContain(".ZIP (SHP)");
    expect(html).toContain(".GeoJSON");
    expect(html).toContain("dark:shadow-none");
  });

  it("renders Step 2 CRS & Region preview with detected EPSG:22780 and flagged outlier count", () => {
    const doc = buildSampleMarotaDoc();
    const html = renderToString(
      <MasterPlanImportModal
        open={true}
        initialDoc={doc}
        initialStep={2}
        existingGroups={EXISTING_GROUPS}
        projects={PROJECTS}
        onClose={() => {}}
        onExecuteImport={async () => {}}
      />,
    );
    expect(html).toContain('data-testid="import-step-2"');
    expect(html).toContain('data-testid="detected-crs-badge"');
    expect(html).toContain("EPSG:22780");
    expect(html).toContain("EPSG:22770");
    expect(html).toContain("EPSG:32637");
    expect(html).toContain("EPSG:4326");
    expect(html).toContain('data-testid="outlier-warning-banner"');
    expect(html).toContain('data-testid="toggle-skip-out-of-region"');
    expect(html).toContain("checked");
  });

  it("renders Step 3 CAD layer checklist with frozen/off badges and parcel-code join toggles", () => {
    const doc = buildSampleMarotaDoc();
    const html = renderToString(
      <MasterPlanImportModal
        open={true}
        initialDoc={doc}
        initialStep={3}
        existingGroups={EXISTING_GROUPS}
        projects={PROJECTS}
        onClose={() => {}}
        onExecuteImport={async () => {}}
      />,
    );
    expect(html).toContain('data-testid="import-step-3"');
    expect(html).toContain("PLOTS");
    expect(html).toContain("FURNITURE");
    expect(html).toContain("HIDDEN_NOTES");
    expect(html).toContain('data-testid="cad-layer-frozen-badge"');
    expect(html).toContain('data-testid="cad-layer-off-badge"');
    expect(html).toContain('data-testid="toggle-skip-inserts"');
    expect(html).toContain('data-testid="toggle-join-parcel-codes"');
  });

  it("renders Step 4 optional GCP alignment with one-click Skip button", () => {
    const doc = buildSampleMarotaDoc();
    const html = renderToString(
      <MasterPlanImportModal
        open={true}
        initialDoc={doc}
        initialStep={4}
        existingGroups={EXISTING_GROUPS}
        projects={PROJECTS}
        onClose={() => {}}
        onExecuteImport={async () => {}}
      />,
    );
    expect(html).toContain('data-testid="import-step-4"');
    expect(html).toContain('data-testid="toggle-gcp-enabled"');
    expect(html).toContain('data-testid="gcp-skip-btn"');
  });

  it("renders Step 5 target project folder, realestate.projects link, and joined parcel code count", () => {
    const doc = buildSampleMarotaDoc();
    const html = renderToString(
      <MasterPlanImportModal
        open={true}
        initialDoc={doc}
        initialStep={5}
        existingGroups={EXISTING_GROUPS}
        projects={PROJECTS}
        onClose={() => {}}
        onExecuteImport={async () => {}}
      />,
    );
    expect(html).toContain('data-testid="import-step-5"');
    expect(html).toContain('data-testid="import-folder-name"');
    expect(html).toContain('data-testid="import-folder-project"');
    expect(html).toContain("Marota City");
    expect(html).toContain('data-testid="summary-ready-features"');
    expect(html).toContain('data-testid="master-import-submit"');
  });

  it("solves 2-pt Helmert and 3-pt Affine GCP pairs and rejects collinear points", () => {
    const helmertRes = solveGcpDraftRows(
      [
        { id: "1", sourceX: "0", sourceY: "0", targetLng: "36.26", targetLat: "33.50" },
        { id: "2", sourceX: "100", sourceY: "0", targetLng: "36.2611", targetLat: "33.50" },
      ],
      "helmert",
      "local",
    );
    expect(helmertRes.errorCode).toBeNull();
    expect(helmertRes.transform?.kind).toBe("helmert");
    expect(helmertRes.transform?.rmsErrorMeters).toBeLessThan(0.01);

    const affineRes = solveGcpDraftRows(
      [
        { id: "1", sourceX: "0", sourceY: "0", targetLng: "36.26", targetLat: "33.50" },
        { id: "2", sourceX: "100", sourceY: "0", targetLng: "36.2611", targetLat: "33.50" },
        { id: "3", sourceX: "0", sourceY: "100", targetLng: "36.26", targetLat: "33.5009" },
      ],
      "affine",
      "local",
    );
    expect(affineRes.errorCode).toBeNull();
    expect(affineRes.transform?.kind).toBe("affine");
    expect(affineRes.transform?.rmsErrorMeters).toBeLessThan(0.01);

    const collinear = solveGcpDraftRows(
      [
        { id: "1", sourceX: "0", sourceY: "0", targetLng: "36.26", targetLat: "33.50" },
        { id: "2", sourceX: "50", sourceY: "0", targetLng: "36.2605", targetLat: "33.50" },
        { id: "3", sourceX: "100", sourceY: "0", targetLng: "36.261", targetLat: "33.50" },
      ],
      "affine",
      "local",
    );
    expect(collinear.transform).toBeNull();
    expect(collinear.errorCode).toBe("degenerate_points");
  });

  it("prepares validated payload with joined parcelCode, exploded MultiPoint, and computed bounds", () => {
    const raw = buildSampleMarotaDoc();
    const processed = postprocessDocument(raw, {
      sourceCrs: "auto",
      skipOutOfRegion: true,
      skipInserts: true,
      selectedLayers: new Set(["PLOTS"]),
      joinTextToPolygons: true,
    });
    const bundle = prepareImportPayload({
      doc: processed,
      folderMode: "new",
      newFolderName: "Marota Plan 101",
      newFolderProjectId: PROJECTS[0]!.id,
      existingGroupId: null,
      existingGroupCount: 1,
      mappingMode: "per_layer",
      mergedLayerName: "Merged",
      defaultLayerKind: "zoning",
      effectiveCrs: "EPSG:22780",
    });

    expect(bundle.payload.group?.name).toBe("Marota Plan 101");
    expect(bundle.payload.group?.projectId).toBe(PROJECTS[0]!.id);
    expect(bundle.payload.layers).toHaveLength(1);
    expect(bundle.payload.layers[0]?.name).toBe("PLOTS");
    expect(bundle.payload.layers[0]?.crsSource).toBe("EPSG:22780");
    expect(bundle.payload.features).toHaveLength(1);
    expect(bundle.payload.features[0]?.properties.parcelCode).toBe("S115");
    expect(bundle.parcelCodesJoinedCount).toBe(1);
    expect(bundle.skippedInvalidCount).toBe(0);
    expect(bundle.bounds).not.toBeNull();
    expect(bundle.bounds![0]).toBeGreaterThan(36.25);
    expect(bundle.bounds![3]).toBeLessThan(33.51);

    const exploded = normalizeImportedGeometries({
      type: "MultiPoint",
      coordinates: [
        [36.26, 33.5, 700],
        [36.27, 33.51, 710],
      ],
    });
    expect(exploded).toEqual([
      { type: "Point", coordinates: [36.26, 33.5] },
      { type: "Point", coordinates: [36.27, 33.51] },
    ]);
    expect(computeFeaturesBounds(exploded.map((geometry) => ({ geometry })))).toEqual([
      36.26, 33.5, 36.27, 33.51,
    ]);
  });
});

describe("Chunked batch import wiring (GP-13)", () => {
  const GROUP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const LAYER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  function makePayload(featureCount: number, padBytes = 0) {
    const layer: ImportBatchLayer = {
      id: LAYER_ID,
      name: "Parcels",
      color: "#037E87",
      kind: "zoning",
      published: false,
      groupId: GROUP_ID,
      version: 0,
    };
    const pad = padBytes > 0 ? "x".repeat(padBytes) : undefined;
    const features: ImportBatchFeature[] = Array.from({ length: featureCount }, (_, i) => {
      const properties: Record<string, string> = { name: `P${i + 1}` };
      if (pad) properties.note = pad;
      return {
        id: `cccccccc-cccc-4ccc-8ccc-${String(i + 1).padStart(12, "0")}`,
        layerId: LAYER_ID,
        geometry: { type: "Point", coordinates: [36.26 + i * 0.00001, 33.5] },
        properties,
        version: 0,
      };
    });
    return {
      group: {
        id: GROUP_ID,
        name: "Damascus Plan",
        projectId: null,
        zIndex: 0,
        published: false,
        version: 0,
      },
      layers: [layer],
      features,
    };
  }

  it("splits 1,000 features into chunks of <= 450 and respects < 1.5 MiB byte budget", () => {
    const chunks = chunkImportBatch(makePayload(1000));
    expect(chunks.map((c) => c.features.length)).toEqual([450, 450, 100]);
    expect(chunks[0]?.group?.id).toBe(GROUP_ID);
    expect(chunks[0]?.layers).toHaveLength(1);
    expect(chunks[1]?.group).toBeUndefined();
    expect(chunks[1]?.layers).toHaveLength(0);
    expect(chunks[2]?.layers).toHaveLength(0);

    // Byte-budget split test: 20 features x ~4 KB each with a 25 KB budget -> multiple chunks
    const byteChunks = chunkImportBatch(makePayload(20, 4000), { maxBytesPerChunk: 25_000 });
    expect(byteChunks.length).toBeGreaterThan(2);
    for (const chunk of byteChunks) {
      expect(new TextEncoder().encode(JSON.stringify(chunk)).byteLength).toBeLessThanOrEqual(25_000);
    }
  });

  it("sends chunks sequentially to POST /manage/map/import, reports progress, and reloads store", async () => {
    const payload = makePayload(10);
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    const reloadedData: MapData = {
      role: "editor",
      groups: [
        {
          id: GROUP_ID,
          name: "Damascus Plan",
          projectId: null,
          zIndex: 0,
          published: false,
          version: 1,
          updatedAt: "2026-11-25T00:00:00Z",
        },
      ],
      layers: [
        {
          id: LAYER_ID,
          name: "Parcels",
          color: "#037E87",
          kind: "zoning",
          published: false,
          groupId: GROUP_ID,
          version: 1,
          updatedAt: "2026-11-25T00:00:00Z",
        },
      ],
      features: [],
      overrides: [],
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      if (method === "POST" && url.endsWith("/manage/map/import")) {
        return Response.json({
          ...(body.group ? { group: { ...body.group, version: 1, updatedAt: "2026-11-25T00:00:00Z" } } : {}),
          layersCreated: body.layers.length,
          featuresCreated: body.features.length,
          totalWorkspaceFeatures: 10,
        });
      }
      return Response.json(reloadedData);
    });
    vi.stubGlobal("fetch", fetchMock);

    const store = createSharedMap("/api/v1", () => "tok");
    const progress: Array<[number, number]> = [];
    const after = await store.importMapBatch(
      payload,
      (done, total) => progress.push([done, total]),
      { maxFeaturesPerChunk: 4 },
    );

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST /api/v1/manage/map/import",
      "POST /api/v1/manage/map/import",
      "POST /api/v1/manage/map/import",
      "GET /api/v1/manage/map",
    ]);
    expect(progress).toEqual([
      [0, 10],
      [4, 10],
      [8, 10],
      [10, 10],
    ]);
    expect(after.groups?.[0]?.name).toBe("Damascus Plan");

    const apiClient = new ApiGisLayersClient("/api/v1", () => "tok", fetchMock as typeof fetch);
    const res = await apiClient.importMapBatch(payload, undefined, { maxFeaturesPerChunk: 4 });
    expect(res.chunksSent).toBe(3);
    expect(res.layersCreated).toBe(1);
    expect(res.featuresCreated).toBe(10);
    expect(res.group?.id).toBe(GROUP_ID);
  });

  it("supports !API_MODE localMap.importMapBatch and LocalGisLayersClient RBAC", async () => {
    storage.clear();
    storage.set("locale", "en");
    await localMap.load();

    const payload = makePayload(6);
    const progress: Array<[number, number]> = [];
    const client = new LocalGisLayersClient("editor", false, "staff-editor", localStorage);
    const res = await client.importMapBatch(
      payload,
      (done, total) => progress.push([done, total]),
      { maxFeaturesPerChunk: 4 },
    );

    expect(res.chunksSent).toBe(2);
    expect(res.featuresCreated).toBe(6);
    expect(progress).toEqual([
      [0, 6],
      [4, 6],
      [6, 6],
    ]);

    const loaded = await localMap.load();
    expect(loaded.groups?.some((g) => g.id === GROUP_ID)).toBe(true);
    expect(loaded.features.filter((f) => f.layerId === LAYER_ID)).toHaveLength(6);

    // Viewer cannot import
    const viewer = new LocalGisLayersClient("viewer", false, "staff-viewer", localStorage);
    await expect(viewer.importMapBatch(payload)).rejects.toBeInstanceOf(GisLayersError);
  });
});

describe("/admin/* WASM CSP (_headers)", () => {
  it("enables 'wasm-unsafe-eval' only on /admin/* and keeps /* unchanged", () => {
    const headersPath = new URL("../../public/_headers", import.meta.url);
    const text = readFileSync(headersPath, "utf8")
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith("#"))
      .join("\n");
    const rootBlock = text.split("/admin/*")[0] ?? "";
    const adminBlock = text.split("/admin/*")[1]?.split("/basemap/*")[0] ?? "";

    expect(rootBlock).toContain("script-src 'self';");
    expect(rootBlock).not.toContain("wasm-unsafe-eval");
    expect(adminBlock).toContain("script-src 'self' 'wasm-unsafe-eval';");
  });
});
