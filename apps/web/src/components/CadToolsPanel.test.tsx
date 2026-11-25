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

import {
  CadToolsPanel,
  computeCadTransformPreview,
  isFeatureLayerLocked,
} from "./CadToolsPanel";
import { buildExactRectangle } from "../map/cogo";
import { measurement } from "../map/spatial";

beforeAll(async () => {
  storage.set("locale", "en");
  const { default: i18n } = await import("../i18n");
  await i18n.changeLanguage("en");
});

const UNLOCKED_LAYER_ID = "11111111-1111-4111-8111-111111111111";
const LOCKED_LAYER_ID = "11111111-1111-4111-8111-111111111112";

const layers: Layer[] = [
  {
    id: UNLOCKED_LAYER_ID,
    name: "Parcels",
    color: "#037E87",
    kind: "areas",
    published: false,
    locked: false,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
  {
    id: LOCKED_LAYER_ID,
    name: "Locked Masterplan",
    color: "#4A7BB7",
    kind: "zoning",
    published: true,
    locked: true,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
];

const polyA: MapFeature = {
  id: "22222222-2222-4222-8222-222222222221",
  layerId: UNLOCKED_LAYER_ID,
  geometry: buildExactRectangle([36.2765, 33.5138], 40, 30, 0, "center"),
  properties: { name: "Plot A" },
  version: 1,
  updatedAt: "2026-11-25T00:00:00Z",
};

const polyB: MapFeature = {
  id: "22222222-2222-4222-8222-222222222222",
  layerId: UNLOCKED_LAYER_ID,
  geometry: buildExactRectangle([36.2768, 33.5138], 40, 30, 0, "center"),
  properties: { name: "Plot B" },
  version: 1,
  updatedAt: "2026-11-25T00:00:00Z",
};

const lockedPoly: MapFeature = {
  id: "22222222-2222-4222-8222-222222222223",
  layerId: LOCKED_LAYER_ID,
  geometry: buildExactRectangle([36.2775, 33.5142], 30, 30, 0, "center"),
  properties: { name: "Locked Plot" },
  version: 1,
  updatedAt: "2026-11-25T00:00:00Z",
};

const noop = () => {};
const noopAsync = async () => {};

function baseProps() {
  return {
    open: true,
    canEdit: true,
    canPublish: false,
    layers,
    selectedFeatures: [polyA],
    interactiveMode: null,
    onClose: noop,
    onClearSelection: noop,
    onCancelInteractiveMode: noop,
    onStartSplit: noop,
    onStartCourtyardHole: noop,
    onStartPickCutter: noop,
    onMergePolygons: noopAsync,
    onClipOrErase: noopAsync,
    onPreviewChange: noop,
    onApplyTransform: noopAsync,
  };
}

describe("CadToolsPanel (GP-09)", () => {
  it("renders nothing when closed", () => {
    const html = renderToString(<CadToolsPanel {...baseProps()} open={false} />);
    expect(html).toBe("");
  });

  it("renders empty selection state with multi-select hint when nothing is selected", () => {
    const html = renderToString(<CadToolsPanel {...baseProps()} selectedFeatures={[]} />);
    expect(html).toContain('data-testid="cad-tools-panel"');
    expect(html).toContain('data-testid="cad-empty-state"');
    expect(html).toContain("Shift+Click");
  });

  it("renders Split, Courtyard Hole, and Pick-Cutter Clip/Erase for a single unlocked polygon", () => {
    const html = renderToString(<CadToolsPanel {...baseProps()} selectedFeatures={[polyA]} />);
    expect(html).toContain('data-testid="cad-split-btn"');
    expect(html).toContain('data-testid="cad-courtyard-btn"');
    expect(html).toContain('data-testid="cad-pick-clip-btn"');
    expect(html).toContain('data-testid="cad-pick-erase-btn"');
    expect(html).toContain("Plot A");
    expect(html).not.toContain('data-testid="cad-locked-warning"');
  });

  it("renders Merge and direct Target/Cutter Clip & Erase controls for 2 selected polygons", () => {
    const html = renderToString(
      <CadToolsPanel {...baseProps()} selectedFeatures={[polyA, polyB]} />,
    );
    expect(html).toContain('data-testid="cad-merge-btn"');
    expect(html).toContain('data-testid="cad-clip-btn"');
    expect(html).toContain('data-testid="cad-erase-btn"');
    expect(html).toContain('data-testid="cad-swap-clip"');
    expect(html).toContain("2 selected");
    expect(html).toContain("Plot A");
    expect(html).toContain("Plot B");
  });

  it("disables mutating controls and warns on locked layers or read-only roles", () => {
    expect(isFeatureLayerLocked(lockedPoly, layers, false)).toBe(true);
    expect(isFeatureLayerLocked(lockedPoly, layers, true)).toBe(false);

    const lockedHtml = renderToString(
      <CadToolsPanel {...baseProps()} selectedFeatures={[lockedPoly]} canPublish={false} />,
    );
    expect(lockedHtml).toContain('data-testid="cad-locked-warning"');
    expect(lockedHtml).toContain('data-testid="cad-split-btn" disabled=""');

    const readOnlyHtml = renderToString(
      <CadToolsPanel {...baseProps()} canEdit={false} selectedFeatures={[polyA]} />,
    );
    expect(readOnlyHtml).toContain('data-testid="cad-readonly-warning"');
    expect(readOnlyHtml).toContain('data-testid="cad-split-btn" disabled=""');
  });

  it("renders active interactive mode banner with cancel button", () => {
    const html = renderToString(
      <CadToolsPanel
        {...baseProps()}
        interactiveMode={{ kind: "split", targetId: polyA.id }}
      />,
    );
    expect(html).toContain('data-testid="cad-mode-banner"');
    expect(html).toContain('data-testid="cad-cancel-mode"');
    expect(html).toContain("Draw a cut line across the selected polygon");
  });

  it("renders Transform tab with 16px metric inputs and batch controls for multi-selection", () => {
    const html = renderToString(
      <CadToolsPanel
        {...baseProps()}
        initialTab="transform"
        selectedFeatures={[polyA, polyB]}
      />,
    );
    expect(html).toContain('data-testid="cad-batch-badge"');
    expect(html).toContain('data-testid="cad-dx-input"');
    expect(html).toContain('data-testid="cad-dy-input"');
    expect(html).toContain('data-testid="cad-rotate-input"');
    expect(html).toContain('data-testid="cad-scale-input"');
    expect(html).toContain('data-testid="cad-per-feature-pivot"');
    expect(html).toContain("text-base");
  });

  it("computes accurate single & batch metric transforms and rejects non-positive scales", () => {
    const identity = computeCadTransformPreview([polyA], {
      dxStr: "0",
      dyStr: "0",
      rotateStr: "0",
      scalePctStr: "100",
      perFeaturePivot: false,
    });
    expect(identity.valid).toBe(true);
    expect(identity.isIdentity).toBe(true);
    expect(identity.updates).toHaveLength(0);

    const invalid = computeCadTransformPreview([polyA], {
      dxStr: "10",
      dyStr: "0",
      rotateStr: "0",
      scalePctStr: "0",
      perFeaturePivot: false,
    });
    expect(invalid.valid).toBe(false);

    const baseArea = measurement(polyA.geometry).area;
    const scaled = computeCadTransformPreview([polyA], {
      dxStr: "15",
      dyStr: "-5",
      rotateStr: "45",
      scalePctStr: "200",
      perFeaturePivot: false,
    });
    expect(scaled.valid).toBe(true);
    expect(scaled.isIdentity).toBe(false);
    expect(scaled.updates).toHaveLength(1);
    const scaledArea = measurement(scaled.updates[0]!.geometry).area;
    expect(scaledArea / baseArea).toBeCloseTo(4, 1);

    const batch = computeCadTransformPreview([polyA, polyB], {
      dxStr: "20",
      dyStr: "10",
      rotateStr: "90",
      scalePctStr: "100",
      perFeaturePivot: true,
    });
    expect(batch.valid).toBe(true);
    expect(batch.updates).toHaveLength(2);
    expect(measurement(batch.updates[0]!.geometry).area).toBeCloseTo(baseArea, -1);
    expect(measurement(batch.updates[1]!.geometry).area).toBeCloseTo(baseArea, -1);
  });
});
