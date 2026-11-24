import { describe, expect, it } from "vitest";
import type { Layer, MapFeature } from "@damascus/shared";
import {
  buildLayersColorExpression,
  buildLayersFillOpacityExpression,
  buildThematicColorExpression,
  buildThematicLegend,
  inferThematicRulesFromFeatures,
  matchThematicRule,
  parseThematicRange,
  resolveFeatureSymbology,
} from "./thematic-style";

const LAYER_ID = "11111111-1111-4111-8111-111111111111";
const BLDG_LAYER_ID = "22222222-2222-4222-8222-222222222222";
const poly = {
  type: "Polygon" as const,
  coordinates: [
    [
      [36.26, 33.5],
      [36.261, 33.5],
      [36.261, 33.501],
      [36.26, 33.501],
      [36.26, 33.5],
    ],
  ] as [number, number][][],
};

function makeLayer(overrides: Partial<Layer> = {}): Layer {
  return {
    id: LAYER_ID,
    name: "Zoning",
    color: "#1c6b4c",
    kind: "zoning",
    published: false,
    version: 1,
    updatedAt: "2026-11-24T00:00:00Z",
    ...overrides,
  };
}

function makeFeature(id: string, overrides: Partial<MapFeature> = {}): MapFeature {
  return {
    id,
    layerId: LAYER_ID,
    geometry: poly,
    properties: { name: "Plot 1" },
    version: 1,
    updatedAt: "2026-11-24T00:00:00Z",
    ...overrides,
  };
}

describe("thematic-style range parsing and rule matching", () => {
  it("parses inclusive ranges and comparator bounds and ignores categorical codes", () => {
    expect(parseThematicRange("1-5")).toEqual({ kind: "between", min: 1, max: 5 });
    expect(parseThematicRange("10..20")).toEqual({ kind: "between", min: 10, max: 20 });
    expect(parseThematicRange(">=12")).toEqual({ kind: "gte", bound: 12 });
    expect(parseThematicRange("<3")).toEqual({ kind: "lt", bound: 3 });
    expect(parseThematicRange("SA")).toBeNull();
    expect(parseThematicRange("residential")).toBeNull();
  });

  it("matches exact categories and numeric ranges in rule order", () => {
    const rules = [
      { value: "1-4", label: "Low-rise", color: "#22c55e" },
      { value: "5-10", label: "Mid-rise", color: "#eab308" },
      { value: ">=11", label: "High-rise", color: "#ef4444" },
      { value: "SA", label: "Special zone", color: "#7c3aed" },
    ];
    expect(matchThematicRule(3, rules)?.color).toBe("#22c55e");
    expect(matchThematicRule("8", rules)?.color).toBe("#eab308");
    expect(matchThematicRule(15, rules)?.color).toBe("#ef4444");
    expect(matchThematicRule("SA", rules)?.color).toBe("#7c3aed");
    expect(matchThematicRule("UNKNOWN", rules)).toBeUndefined();
  });
});

describe("MapLibre match / case expression builders", () => {
  it("emits a MapLibre match expression for categorical rules", () => {
    const expr = buildThematicColorExpression(
      "thematicValue",
      [
        { value: "SA", color: "#2563eb" },
        { value: "SB", color: "#dc2626" },
      ],
      "#1c6b4c",
    );
    expect(expr[0]).toBe("match");
    expect(expr).toEqual([
      "match",
      ["to-string", ["coalesce", ["get", "thematicValue"], ""]],
      "SA",
      "#2563eb",
      "SB",
      "#dc2626",
      "#1c6b4c",
    ]);
  });

  it("emits a MapLibre case expression when numeric range rules are present", () => {
    const expr = buildThematicColorExpression(
      "thematicValue",
      [
        { value: "1-5", color: "#22c55e" },
        { value: ">=6", color: "#dc2626" },
      ],
      "#1c6b4c",
    );
    expect(expr[0]).toBe("case");
    expect(expr.at(-1)).toBe("#1c6b4c");
  });

  it("prioritizes per-feature colour overrides above layer thematic rules", () => {
    const layer = makeLayer({
      style: {
        colorBy: "zone",
        rules: [
          { value: "A", color: "#2563eb", fillOpacity: 0.6 },
          { value: "B", color: "#d97706", fillOpacity: 0.4 },
        ],
      },
    });
    const colorExpr = buildLayersColorExpression([layer]);
    expect(colorExpr[0]).toBe("case");
    expect(colorExpr[1]).toEqual(["has", "featColor"]);
    expect(colorExpr[2]).toEqual(["get", "featColor"]);

    const opacityExpr = buildLayersFillOpacityExpression([layer]);
    expect(opacityExpr[0]).toBe("case");
    expect(opacityExpr[1]).toEqual(["has", "featFillOpacity"]);
  });
});

describe("feature symbology resolution, hatch specs, and thematic legend", () => {
  it("resolves per-feature override > thematic rule > layer style and emits hatch specs", () => {
    const layer = makeLayer({
      style: {
        fillOpacity: 0.3,
        outlineColor: "#0f172a",
        outlineWidth: 3,
        outlineStyle: "dashed",
        hatch: "diagonal",
        labelField: "code",
        colorBy: "zone",
        rules: [{ value: "R1", label: "Residential 1", color: "#2563eb", hatch: "crosshatch" }],
      },
    });

    const f1 = makeFeature("f-1", { properties: { name: "Plot 1", code: "P-101", zone: "R1" } });
    const res1 = resolveFeatureSymbology(f1, layer, 0.8, false, 42);
    expect(res1.properties.name).toBe("P-101");
    expect(res1.properties.color).toBe("#2563eb");
    expect(res1.properties.outlineStyle).toBe("dashed");
    expect(res1.properties.outlineWidth).toBe(3);
    expect(res1.properties.sortKey).toBe(42);
    expect(res1.properties.hatchPattern).toBe("gis-hatch-crosshatch-2563eb-85");
    expect(res1.hatchSpec).toEqual({ pattern: "crosshatch", color: "#2563eb", opacity: 0.85 });

    // Per-feature override takes precedence over thematic rule
    const f2 = makeFeature("f-2", {
      properties: { name: "Plot 2", code: "P-102", zone: "R1" },
      style: { color: "#dc2626", hatch: "dots", labelVisible: false },
    });
    const res2 = resolveFeatureSymbology(f2, layer, 1, true, 42);
    expect(res2.properties.color).toBe("#dc2626");
    expect(res2.properties.featColor).toBe("#dc2626");
    expect(res2.properties.name).toBe("");
    expect(res2.properties.hatchPattern).toBe("gis-hatch-dots-dc2626-85");
  });

  it("applies custom building colour when configured on a buildings layer", () => {
    const bldgLayer = makeLayer({
      id: BLDG_LAYER_ID,
      kind: "buildings",
      color: "#0f766e",
      style: { useCustomBuildingColor: true, color: "#7c3aed" },
    });
    const bldg = makeFeature("b-1", {
      layerId: BLDG_LAYER_ID,
      properties: { name: "Tower", floors: 5 },
    });
    const res = resolveFeatureSymbology(bldg, bldgLayer, 1, false, 10);
    expect(res.properties.height).toBe(15);
    expect(res.properties.buildingColor).toBe("#7c3aed");
    expect(res.hatchSpec).toBeNull();
  });

  it("builds a compact thematic legend for visible layers and infers rules from features", () => {
    const layer = makeLayer({
      style: {
        colorBy: "zone",
        rules: [
          { value: "R1", label: "Residential", color: "#2563eb" },
          { value: "C1", label: "Commercial", color: "#d97706" },
        ],
      },
    });
    const features = [
      makeFeature("f-1", { properties: { name: "A", zone: "R1" } }),
      makeFeature("f-2", { properties: { name: "B", zone: "R1" } }),
      makeFeature("f-3", { properties: { name: "C", zone: "C1" } }),
    ];

    const legend = buildThematicLegend([layer], [], features);
    expect(legend).toHaveLength(1);
    expect(legend[0]?.entries).toEqual([
      { value: "R1", label: "Residential", color: "#2563eb", hatch: "none", count: 2 },
      { value: "C1", label: "Commercial", color: "#d97706", hatch: "none", count: 1 },
    ]);
    expect(buildThematicLegend([layer], [LAYER_ID], features)).toEqual([]);

    const inferred = inferThematicRulesFromFeatures(features, "zone");
    expect(inferred.map((r) => r.value)).toEqual(["R1", "C1"]);
  });
});
