import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import type { Layer, LayerGroup, MapFeature } from "@damascus/shared";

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

import ExportModal, {
  buildExportOutput,
  selectFeaturesForExport,
} from "./ExportModal";

beforeAll(async () => {
  storage.set("locale", "en");
  const { default: i18n } = await import("../i18n");
  await i18n.changeLanguage("en");
});

const GROUP_1 = "11111111-1111-4111-8111-111111111111";
const LAYER_1 = "22222222-2222-4222-8222-222222222221";
const LAYER_2 = "22222222-2222-4222-8222-222222222222";
const LAYER_3 = "22222222-2222-4222-8222-222222222223";

const groups: LayerGroup[] = [
  {
    id: GROUP_1,
    name: "Marota Plan 101",
    projectId: null,
    zIndex: 0,
    published: false,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
];

const layers: Layer[] = [
  {
    id: LAYER_1,
    name: "Plots",
    color: "#037E87",
    kind: "zoning",
    groupId: GROUP_1,
    published: false,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
  {
    id: LAYER_2,
    name: "Roads",
    color: "#4A7BB7",
    kind: "routes",
    groupId: GROUP_1,
    published: false,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
  {
    id: LAYER_3,
    name: "Hidden Draft",
    color: "#8A5A0B",
    kind: "general",
    groupId: null,
    published: false,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
];

const features: MapFeature[] = [
  {
    id: "33333333-3333-4333-8333-333333333331",
    layerId: LAYER_1,
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [36.258, 33.494],
          [36.259, 33.494],
          [36.259, 33.495],
          [36.258, 33.495],
          [36.258, 33.494],
        ],
      ],
    },
    properties: { name: "Plot S115", parcelCode: "S115", note: "ماروتا سيتي" },
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
  {
    id: "33333333-3333-4333-8333-333333333332",
    layerId: LAYER_2,
    geometry: {
      type: "LineString",
      coordinates: [
        [36.258, 33.4945],
        [36.2595, 33.4945],
      ],
    },
    properties: { name: "Main Avenue" },
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    layerId: LAYER_3,
    geometry: {
      type: "Point",
      coordinates: [36.26, 33.5],
    },
    properties: { name: "Hidden Note" },
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
];

describe("ExportModal (GP-13)", () => {
  it("renders nothing when closed", () => {
    const html = renderToString(
      <ExportModal
        open={false}
        groups={groups}
        layers={layers}
        features={features}
        hiddenLayers={[LAYER_3]}
        activeLayerId={LAYER_1}
        onClose={() => {}}
      />,
    );
    expect(html).toBe("");
  });

  it("renders scopes, 4 formats, and visible feature count preview", () => {
    const html = renderToString(
      <ExportModal
        open={true}
        groups={groups}
        layers={layers}
        features={features}
        hiddenLayers={[LAYER_3]}
        activeLayerId={LAYER_1}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('data-testid="export-modal"');
    expect(html).toContain('data-testid="export-scope-visible"');
    expect(html).toContain('data-testid="export-scope-layer"');
    expect(html).toContain('data-testid="export-scope-folder"');
    expect(html).toContain('data-testid="export-format-geojson"');
    expect(html).toContain('data-testid="export-format-dxf"');
    expect(html).toContain('data-testid="export-format-kml"');
    expect(html).toContain('data-testid="export-format-csv"');
    expect(html).toContain('data-testid="export-feature-count"');
    expect(html).toContain("dark:shadow-none");
  });

  it("renders Syrian metric CRS selector when DXF format is active", () => {
    const html = renderToString(
      <ExportModal
        open={true}
        groups={groups}
        layers={layers}
        features={features}
        hiddenLayers={[]}
        activeLayerId={LAYER_1}
        initialFormat="dxf"
        onClose={() => {}}
      />,
    );
    expect(html).toContain('data-testid="export-dxf-crs-box"');
    expect(html).toContain("EPSG:32637");
    expect(html).toContain("EPSG:22770");
    expect(html).toContain("EPSG:22780");
  });

  it("shows empty warning when selected scope has zero features", () => {
    const html = renderToString(
      <ExportModal
        open={true}
        groups={groups}
        layers={layers}
        features={[]}
        hiddenLayers={[]}
        activeLayerId={LAYER_1}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('data-testid="export-empty-warning"');
  });

  it("selects features accurately for visible layers, single layer, and project folder scopes", () => {
    const visible = selectFeaturesForExport(
      { kind: "visible" },
      groups,
      layers,
      features,
      [LAYER_3],
    );
    expect(visible.items).toHaveLength(2);
    expect(visible.layerCount).toBe(2);

    const singleLayer = selectFeaturesForExport(
      { kind: "layer", layerId: LAYER_1 },
      groups,
      layers,
      features,
      [LAYER_3],
    );
    expect(singleLayer.items).toHaveLength(1);
    expect(singleLayer.items[0]?.properties?.parcelCode).toBe("S115");
    expect(singleLayer.defaultStem).toBe("Plots");

    const folder = selectFeaturesForExport(
      { kind: "folder", groupId: GROUP_1 },
      groups,
      layers,
      features,
      [LAYER_1, LAYER_2],
    );
    expect(folder.items).toHaveLength(2);
    expect(folder.defaultStem).toBe("Marota-Plan-101");
  });

  it("builds valid GeoJSON, metric Syrian DXF, KML, and UTF-8 BOM CSV files", () => {
    const { items } = selectFeaturesForExport(
      { kind: "folder", groupId: GROUP_1 },
      groups,
      layers,
      features,
      [],
    );

    const geojson = buildExportOutput(items, "geojson", {
      fileStem: "Marota Plan 101",
      documentName: "Marota Plan 101",
      dxfCrs: "EPSG:32637",
    });
    expect(geojson.fileName).toBe("Marota-Plan-101.geojson");
    const parsedJson = JSON.parse(geojson.content);
    expect(parsedJson.type).toBe("FeatureCollection");
    expect(parsedJson.features).toHaveLength(2);

    for (const crs of ["EPSG:32637", "EPSG:22770", "EPSG:22780"] as const) {
      const dxf = buildExportOutput(items, "dxf", {
        fileStem: "marota",
        documentName: "Marota",
        dxfCrs: crs,
      });
      expect(dxf.fileName).toBe("marota.dxf");
      expect(dxf.content).toContain("LWPOLYLINE");
      expect(dxf.content).toContain("S115");
      expect(dxf.content).toContain("EOF");
    }

    const kml = buildExportOutput(items, "kml", {
      fileStem: "marota",
      documentName: "Marota",
      dxfCrs: "EPSG:32637",
    });
    expect(kml.fileName).toBe("marota.kml");
    expect(kml.content).toContain("<kml xmlns=");
    expect(kml.content).toContain("<Placemark");
    expect(kml.content).toContain("S115");

    const csv = buildExportOutput(items, "csv", {
      fileStem: "marota",
      documentName: "Marota",
      dxfCrs: "EPSG:32637",
    });
    expect(csv.fileName).toBe("marota.csv");
    expect(csv.content.startsWith("\uFEFF")).toBe(true);
    expect(csv.content).toContain("utm37n_e,utm37n_n");
    expect(csv.content).toContain("ماروتا سيتي");
  });

  it("renders formal MSA Arabic with Western digits when locale is ar", async () => {
    const { default: i18n } = await import("../i18n");
    await i18n.changeLanguage("ar");
    const html = renderToString(
      <ExportModal
        open={true}
        groups={groups}
        layers={layers}
        features={features}
        hiddenLayers={[LAYER_3]}
        activeLayerId={LAYER_1}
        onClose={() => {}}
      />,
    );
    expect(html).toContain("تصدير بيانات الخريطة");
    expect(html).toContain(">2<");
    await i18n.changeLanguage("en");
  });
});
