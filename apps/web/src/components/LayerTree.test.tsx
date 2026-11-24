import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import type { Layer, LayerGroup, MapFeature, Project } from "@damascus/shared";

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

import LayerTree, {
  computeGroupZIndexUpdates,
  computeLayerMoveUpdates,
  sortGroups,
  sortLayers,
} from "./LayerTree";

beforeAll(async () => {
  storage.set("locale", "en");
  const { default: i18n } = await import("../i18n");
  await i18n.changeLanguage("en");
});

const GROUP_A = "11111111-1111-4111-8111-111111111111";
const GROUP_B = "22222222-2222-4222-8222-222222222222";
const LAYER_1 = "33333333-3333-4333-8333-333333333331";
const LAYER_2 = "33333333-3333-4333-8333-333333333332";
const LAYER_3 = "33333333-3333-4333-8333-333333333333";
const PROJECT_1 = "44444444-4444-4444-8444-444444444441";

const groups: LayerGroup[] = [
  {
    id: GROUP_B,
    name: "Basilia City",
    projectId: null,
    zIndex: 2,
    published: false,
    version: 1,
    updatedAt: "2026-11-24T00:00:00Z",
  },
  {
    id: GROUP_A,
    name: "Marota City",
    projectId: PROJECT_1,
    zIndex: 0,
    published: true,
    version: 2,
    updatedAt: "2026-11-24T00:00:00Z",
  },
];

const layers: Layer[] = [
  {
    id: LAYER_1,
    name: "Zoning Plots",
    color: "#1c6b4c",
    kind: "zoning",
    groupId: GROUP_A,
    zIndex: 1,
    minZoom: 12,
    maxZoom: 20,
    locked: true,
    published: true,
    version: 1,
    updatedAt: "2026-11-24T00:00:00Z",
  },
  {
    id: LAYER_2,
    name: "Planned Buildings",
    color: "#2563eb",
    kind: "buildings",
    groupId: GROUP_A,
    zIndex: 0,
    published: false,
    version: 1,
    updatedAt: "2026-11-24T00:00:00Z",
  },
  {
    id: LAYER_3,
    name: "Field Notes",
    color: "#d97706",
    kind: "general",
    groupId: null,
    zIndex: 0,
    published: false,
    version: 1,
    updatedAt: "2026-11-24T00:00:00Z",
  },
];

const features: MapFeature[] = [
  {
    id: "55555555-5555-4555-8555-555555555551",
    layerId: LAYER_1,
    geometry: { type: "Point", coordinates: [36.26, 33.5] },
    properties: { name: "Plot 1" },
    version: 1,
    updatedAt: "2026-11-24T00:00:00Z",
  },
  {
    id: "55555555-5555-4555-8555-555555555552",
    layerId: LAYER_1,
    geometry: { type: "Point", coordinates: [36.261, 33.501] },
    properties: { name: "Plot 2" },
    version: 1,
    updatedAt: "2026-11-24T00:00:00Z",
  },
];

const projects: Pick<Project, "id" | "name">[] = [
  {
    id: PROJECT_1,
    name: { ar: "ماروتا سيتي", en: "Marota Development" },
  },
];

describe("LayerTree ordering helpers", () => {
  it("sorts groups and layers deterministically by zIndex ascending", () => {
    expect(sortGroups(groups).map((g) => g.id)).toEqual([GROUP_A, GROUP_B]);
    expect(sortLayers(layers).map((l) => l.id)).toEqual([LAYER_2, LAYER_3, LAYER_1]);
  });

  it("computes minimal zIndex updates when reordering folders", () => {
    const updates = computeGroupZIndexUpdates(groups, [GROUP_B, GROUP_A]);
    expect(updates).toEqual([
      { group: groups[0], nextZIndex: 0 },
      { group: groups[1], nextZIndex: 1 },
    ]);
  });

  it("computes minimal groupId + zIndex updates when moving layers between folders", () => {
    const moved = computeLayerMoveUpdates(layers, LAYER_3, GROUP_A, 1);
    expect(moved.map((u) => [u.layer.id, u.nextGroupId, u.nextZIndex])).toEqual([
      [LAYER_3, GROUP_A, 1],
      [LAYER_1, GROUP_A, 2],
    ]);

    const ungrouped = computeLayerMoveUpdates(layers, LAYER_2, null, 0);
    expect(ungrouped.map((u) => [u.layer.id, u.nextGroupId, u.nextZIndex])).toEqual([
      [LAYER_2, null, 0],
      [LAYER_3, null, 1],
    ]);
  });
});

describe("LayerTree rendering", () => {
  it("renders collapsible Project Folders, linked project badge, ungrouped layers, zoom/lock badges, counts, and quick style button", () => {
    const html = renderToString(
      <MemoryRouter>
        <LayerTree
          groups={groups}
          layers={layers}
          features={features}
          projects={projects}
          hiddenLayers={[]}
          activeLayer={LAYER_1}
          canEdit={true}
          canPublish={true}
          shared={true}
          disabled={false}
          onToggleLayerHidden={() => {}}
          onToggleGroupHidden={() => {}}
          onChangeActiveLayer={() => {}}
          onChangeLayerOpacity={() => {}}
          onOpenStyleEditor={() => {}}
          onEditLayer={() => {}}
          onCreateGroup={() => {}}
          onUpdateGroup={() => {}}
          onDeleteGroup={() => {}}
          onReorderGroups={() => {}}
          onMoveLayer={() => {}}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('data-testid="layer-tree"');
    expect(html).toContain('data-testid="new-folder-btn"');
    expect(html).toContain('data-testid="layer-group-row"');
    expect(html).toContain('data-testid="group-visibility-toggle"');
    expect(html).toContain("Marota City");
    expect(html).toContain("Marota Development");
    expect(html).toContain("Basilia City");
    expect(html).toContain("Zoning Plots");
    expect(html).toContain("Field Notes");
    expect(html).toContain('data-testid="layer-zoom-badge"');
    expect(html).toContain("z12–20");
    expect(html).toContain('data-testid="layer-lock-badge"');
    expect(html).toContain('data-testid="layer-style-btn"');
    expect(html).toContain('data-testid="layer-feature-count"');
    expect(html).toContain('data-testid="layer-ungrouped-zone"');
  });
});
