import type { PublishedLayer, PublishedLayerGroup } from "@damascus/shared";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import ClientLayerPanel, {
  groupVisibilityState,
  organizeClientLayerTree,
  swatchStyle,
} from "./ClientLayerPanel";

const GROUP_A: PublishedLayerGroup = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "مشروع ماروتا",
  projectId: null,
  zIndex: 1,
};

const EMPTY_GROUP: PublishedLayerGroup = {
  id: "10000000-0000-4000-8000-000000000099",
  name: "Hidden Empty Group",
  projectId: null,
  zIndex: 2,
};

const ZONING_LAYER: PublishedLayer = {
  id: "20000000-0000-4000-8000-000000000001",
  name: "التنظيم العمراني",
  color: "#0f766e",
  kind: "zoning",
  groupId: GROUP_A.id,
  zIndex: 10,
  style: {
    color: "#0f766e",
    hatch: "diagonal",
    colorBy: "zone_code",
    rules: [
      { value: "R1", label: "سكني R1", color: "#2563eb", hatch: "diagonal" },
      { value: "C1", label: "تجاري C1", color: "#d97706", hatch: "crosshatch" },
    ],
  },
  features: [],
};

const BUILDINGS_LAYER: PublishedLayer = {
  id: "20000000-0000-4000-8000-000000000002",
  name: "الأبراج المقترحة",
  color: "#b45309",
  kind: "buildings",
  groupId: GROUP_A.id,
  zIndex: 20,
  features: [],
};

const UNGROUPED_LAYER: PublishedLayer = {
  id: "20000000-0000-4000-8000-000000000003",
  name: "محاور الطرق",
  color: "#475569",
  kind: "routes",
  groupId: null,
  zIndex: 5,
  features: [],
};

beforeAll(async () => {
  await import("../i18n");
});

describe("ClientLayerPanel helpers", () => {
  it("groups layers, omits empty groups, and keeps ungrouped layers separate", () => {
    const tree = organizeClientLayerTree(
      [EMPTY_GROUP, GROUP_A],
      [ZONING_LAYER, BUILDINGS_LAYER, UNGROUPED_LAYER],
    );
    expect(tree.grouped).toHaveLength(1);
    expect(tree.grouped[0]?.group.id).toBe(GROUP_A.id);
    // Higher zIndex layer listed first in layer tree
    expect(tree.grouped[0]?.layers.map((l) => l.id)).toEqual([
      BUILDINGS_LAYER.id,
      ZONING_LAYER.id,
    ]);
    expect(tree.ungrouped.map((l) => l.id)).toEqual([UNGROUPED_LAYER.id]);
  });

  it("computes all/some/none group visibility states", () => {
    const ids = [ZONING_LAYER.id, BUILDINGS_LAYER.id];
    expect(groupVisibilityState(ids, new Set())).toBe("all");
    expect(groupVisibilityState(ids, new Set([ZONING_LAYER.id]))).toBe("some");
    expect(groupVisibilityState(ids, new Set(ids))).toBe("none");
  });

  it("builds hatch CSS previews for swatch indicators", () => {
    expect(swatchStyle("#2563eb", { hatch: "diagonal" }).backgroundImage).toContain(
      "repeating-linear-gradient",
    );
    expect(swatchStyle("#d97706", { hatch: "dots" }).backgroundImage).toContain("radial-gradient");
    expect(swatchStyle("#0f766e").backgroundColor).toBe("#0f766e");
  });
});

describe("ClientLayerPanel rendering", () => {
  it("hides control completely when a member has 0 published layers", () => {
    const html = renderToString(
      <ClientLayerPanel
        groups={[GROUP_A]}
        layers={[]}
        hiddenLayerIds={new Set()}
        onToggleLayer={() => {}}
        onToggleGroup={() => {}}
      />,
    );
    expect(html).toBe("");
  });

  it("renders floating button, groups, layer toggles, thematic legends, and partial group state", () => {
    const html = renderToString(
      <ClientLayerPanel
        groups={[GROUP_A, EMPTY_GROUP]}
        layers={[ZONING_LAYER, BUILDINGS_LAYER, UNGROUPED_LAYER]}
        hiddenLayerIds={new Set([BUILDINGS_LAYER.id])}
        onToggleLayer={() => {}}
        onToggleGroup={() => {}}
        onShowAll={() => {}}
        onHideAll={() => {}}
        defaultOpen
      />,
    );
    expect(html).toContain('data-testid="client-layer-panel"');
    expect(html).toContain('data-testid="client-layer-panel-drawer"');
    expect(html).toContain("2/3");
    expect(html).toContain("مشروع ماروتا");
    expect(html).not.toContain("Hidden Empty Group");
    expect(html).toContain('aria-checked="mixed"');
    expect(html).toContain("التنظيم العمراني");
    expect(html).toContain("سكني R1");
    expect(html).toContain("تجاري C1");
    expect(html).toContain("محاور الطرق");
    // Ensures mobile-safe width cap and logical properties (no raw ml-/mr-/pl-/pr- classes)
    expect(html).toContain("w-[min(19rem,calc(100vw-1.5rem))]");
    expect(html).not.toMatch(/\b(?:ml|mr|pl|pr|left|right)-\d/);
  });
});
