import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import type { Layer, MapFeature } from "@damascus/shared";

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

import { CogoPanel } from "./CogoPanel";
import AttributeTableDrawer, {
  buildGroupedAreaSummary,
  clampDrawerHeight,
} from "./AttributeTableDrawer";
import { buildExactRectangle } from "../map/cogo";

beforeAll(async () => {
  storage.set("locale", "en");
  const { default: i18n } = await import("../i18n");
  await i18n.changeLanguage("en");
});

const DAMASCUS: [number, number] = [36.2765, 33.5138];
const LAYER_ID = "33333333-3333-4333-8333-333333333331";
const LAYER_2_ID = "33333333-3333-4333-8333-333333333332";

const sampleRect = buildExactRectangle(DAMASCUS, 50, 40, 0, "center");

const sampleFeature: MapFeature = {
  id: "feat-1",
  layerId: LAYER_ID,
  geometry: sampleRect,
  properties: { name: "Parcel A-12", zoning_class: "R1" },
  version: 1,
  updatedAt: "2026-11-25T00:00:00Z",
};

const sampleFeature2: MapFeature = {
  id: "feat-2",
  layerId: LAYER_2_ID,
  geometry: buildExactRectangle([36.28, 33.515], 30, 20, 0, "center"),
  properties: { name: "Parcel B-04", zoning_class: "C2" },
  version: 1,
  updatedAt: "2026-11-25T00:00:00Z",
};

const sampleLayers: Layer[] = [
  {
    id: LAYER_ID,
    name: "Marota Parcels",
    color: "#0E98A3",
    kind: "zoning",
    published: false,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
    style: { colorBy: "zoning_class" },
  },
  {
    id: LAYER_2_ID,
    name: "Commercial Blocks",
    color: "#4A7BB7",
    kind: "areas",
    published: false,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
];

const noopAsync = async () => {};

describe("CogoPanel (GP-08)", () => {
  it("renders nothing when closed", () => {
    const html = renderToString(
      <CogoPanel
        open={false}
        canEdit
        mapCenter={DAMASCUS}
        pickingPoint={false}
        selectedFeature={null}
        onClose={() => {}}
        onStartPickPoint={() => {}}
        onCancelPickPoint={() => {}}
        onPreviewChange={() => {}}
        onCreateFeature={noopAsync}
        onUpdateFeatureGeometry={noopAsync}
      />,
    );
    expect(html).toBe("");
  });

  it("renders Tab 1 (Traverse) with start coordinates, leg rows, and preview metrics", () => {
    const html = renderToString(
      <CogoPanel
        open
        initialTab="traverse"
        canEdit
        mapCenter={DAMASCUS}
        pickingPoint
        selectedFeature={null}
        onClose={() => {}}
        onStartPickPoint={() => {}}
        onCancelPickPoint={() => {}}
        onPreviewChange={() => {}}
        onCreateFeature={noopAsync}
        onUpdateFeatureGeometry={noopAsync}
      />,
    );
    expect(html).toContain('data-testid="cogo-panel"');
    expect(html).toContain('data-testid="cogo-trav-lon"');
    expect(html).toContain('data-testid="cogo-leg-row"');
    expect(html).toContain('data-testid="cogo-create-line"');
    expect(html).toContain('data-testid="cogo-create-polygon"');
    expect(html).toContain("Click on the map to pick a coordinate");
  });

  it("renders Tab 2 (Exact Shapes) with rectangle & circle controls", () => {
    const html = renderToString(
      <CogoPanel
        open
        initialTab="shapes"
        canEdit
        mapCenter={DAMASCUS}
        pickingPoint={false}
        selectedFeature={null}
        onClose={() => {}}
        onStartPickPoint={() => {}}
        onCancelPickPoint={() => {}}
        onPreviewChange={() => {}}
        onCreateFeature={noopAsync}
        onUpdateFeatureGeometry={noopAsync}
      />,
    );
    expect(html).toContain('data-testid="cogo-shape-rectangle"');
    expect(html).toContain('data-testid="cogo-shape-circle"');
    expect(html).toContain('data-testid="cogo-rect-width"');
    expect(html).toContain('data-testid="cogo-rect-height"');
    expect(html).toContain('data-testid="cogo-create-shape"');
  });

  it("renders Tab 3 (Vertices & Resize) with all 4 CRS options and exact resize controls", () => {
    const html = renderToString(
      <CogoPanel
        open
        initialTab="vertices"
        canEdit
        mapCenter={DAMASCUS}
        pickingPoint={false}
        selectedFeature={sampleFeature}
        onClose={() => {}}
        onStartPickPoint={() => {}}
        onCancelPickPoint={() => {}}
        onPreviewChange={() => {}}
        onCreateFeature={noopAsync}
        onUpdateFeatureGeometry={noopAsync}
      />,
    );
    expect(html).toContain("EPSG:4326");
    expect(html).toContain("EPSG:32637");
    expect(html).toContain("EPSG:22780");
    expect(html).toContain("EPSG:22770");
    expect(html).toContain('data-testid="cogo-vertex-row"');
    expect(html).toContain('data-testid="cogo-resize-area-input"');
    expect(html).toContain('data-testid="cogo-apply-area-resize"');
    expect(html).toContain('data-testid="cogo-apply-dim-resize"');
  });

  it("renders Tab 3 empty state when no feature is selected", () => {
    const html = renderToString(
      <CogoPanel
        open
        initialTab="vertices"
        canEdit
        mapCenter={DAMASCUS}
        pickingPoint={false}
        selectedFeature={null}
        onClose={() => {}}
        onStartPickPoint={() => {}}
        onCancelPickPoint={() => {}}
        onPreviewChange={() => {}}
        onCreateFeature={noopAsync}
        onUpdateFeatureGeometry={noopAsync}
      />,
    );
    expect(html).toContain("Select a feature on the map");
  });
});

describe("AttributeTableDrawer GP-10 enhancements", () => {
  it("groups filtered features by layer and by thematic field with accurate m² and dunums", () => {
    const metricsById = new Map([
      ["feat-1", { areaSqM: 2000, dunums: 2, lengthMeters: 180 }],
      ["feat-2", { areaSqM: 600, dunums: 0.6, lengthMeters: 100 }],
    ]);

    const byLayer = buildGroupedAreaSummary(
      [sampleFeature, sampleFeature2],
      sampleLayers,
      metricsById,
      "layer",
      "Unassigned",
    );
    expect(byLayer).toHaveLength(2);
    expect(byLayer[0]!.label).toBe("Marota Parcels");
    expect(byLayer[0]!.totalSqM).toBe(2000);
    expect(byLayer[0]!.totalDunums).toBe(2);
    expect(byLayer[1]!.label).toBe("Commercial Blocks");
    expect(byLayer[1]!.totalSqM).toBe(600);

    const byZoning = buildGroupedAreaSummary(
      [sampleFeature, sampleFeature2],
      sampleLayers,
      metricsById,
      "field:zoning_class",
      "Unassigned",
    );
    expect(byZoning.map((r) => r.label)).toEqual(["R1", "C2"]);
    expect(byZoning[0]!.totalDunums).toBe(2);
    expect(byZoning[1]!.totalDunums).toBe(0.6);
  });

  it("clamps desktop drawer height between 220px and 75vh", () => {
    expect(clampDrawerHeight(120, 900)).toBe(220);
    expect(clampDrawerHeight(450, 900)).toBe(450);
    expect(clampDrawerHeight(800, 900)).toBe(675);
  });

  it("renders drag-resize handle and grouped summary toggle in AttributeTableDrawer", () => {
    const html = renderToString(
      <AttributeTableDrawer
        open
        layers={sampleLayers}
        features={[sampleFeature, sampleFeature2]}
        selectedId="feat-1"
        canEdit
        canPublish
        onClose={() => {}}
        onSelectFeature={() => {}}
        onBatchMutate={noopAsync}
        onUpdateFeature={noopAsync}
      />,
    );
    expect(html).toContain('data-testid="table-resize-handle"');
    expect(html).toContain('data-testid="table-summary-toggle"');
    expect(html).toContain("Parcel A-12");
  });
});
