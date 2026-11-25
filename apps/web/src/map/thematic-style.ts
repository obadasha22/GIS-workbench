import type { ExpressionSpecification } from "maplibre-gl";
import {
  FLOOR_HEIGHT_METRES,
  buildingFloors,
  type HatchPattern,
  type Layer,
  type MapFeature,
  type OutlineStyle,
  type ThematicRule,
} from "@damascus/shared";
import {
  hatchPatternImageId,
  normalizeHatchPattern,
  normalizeHexColor,
  type HatchPatternSpec,
} from "./hatch-patterns";

export type ThematicRange =
  | { kind: "between"; min: number; max: number }
  | { kind: "gte"; bound: number }
  | { kind: "gt"; bound: number }
  | { kind: "lte"; bound: number }
  | { kind: "lt"; bound: number };

const BETWEEN_RE = /^\s*(-?\d+(?:\.\d+)?)\s*(?:\.\.|-)\s*(-?\d+(?:\.\d+)?)\s*$/;
const COMPARE_RE = /^\s*(>=|<=|>|<)\s*(-?\d+(?:\.\d+)?)\s*$/;

/**
 * Parses numeric range rule syntax:
 * - `"1-5"` or `"1..5"` (inclusive range)
 * - `">=10"`, `">5"`, `"<=4"`, `"<3"`
 * Returns `null` for exact categorical values (e.g. `"SA"`, `"residential"`).
 */
export function parseThematicRange(value: string): ThematicRange | null {
  const trimmed = value.trim();
  const cmp = COMPARE_RE.exec(trimmed);
  if (cmp) {
    const bound = Number(cmp[2]);
    if (!Number.isFinite(bound)) return null;
    switch (cmp[1]) {
      case ">=":
        return { kind: "gte", bound };
      case ">":
        return { kind: "gt", bound };
      case "<=":
        return { kind: "lte", bound };
      case "<":
        return { kind: "lt", bound };
    }
  }
  const between = BETWEEN_RE.exec(trimmed);
  if (between) {
    const a = Number(between[1]);
    const b = Number(between[2]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return { kind: "between", min: Math.min(a, b), max: Math.max(a, b) };
  }
  return null;
}

function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string" && raw.trim().length > 0) {
    const n = Number(raw.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Matches a feature attribute value against an ordered list of exact or numeric-range rules. */
export function matchThematicRule(
  rawValue: unknown,
  rules: readonly ThematicRule[] | undefined,
): ThematicRule | undefined {
  if (rawValue === undefined || rawValue === null || !rules || rules.length === 0) {
    return undefined;
  }
  const numeric = toFiniteNumber(rawValue);
  const text = String(rawValue).trim();

  for (const rule of rules) {
    const range = parseThematicRange(rule.value);
    if (range) {
      if (numeric === null) continue;
      if (range.kind === "between" && numeric >= range.min && numeric <= range.max) return rule;
      if (range.kind === "gte" && numeric >= range.bound) return rule;
      if (range.kind === "gt" && numeric > range.bound) return rule;
      if (range.kind === "lte" && numeric <= range.bound) return rule;
      if (range.kind === "lt" && numeric < range.bound) return rule;
      continue;
    }
    if (text === rule.value.trim()) return rule;
  }
  return undefined;
}

function rangeCondition(propertyKey: string, range: ThematicRange): ExpressionSpecification {
  const numExpr: ExpressionSpecification = ["to-number", ["get", propertyKey], -999999999];
  const validNum: ExpressionSpecification = ["!=", numExpr, -999999999];
  switch (range.kind) {
    case "between":
      return ["all", validNum, [">=", numExpr, range.min], ["<=", numExpr, range.max]];
    case "gte":
      return ["all", validNum, [">=", numExpr, range.bound]];
    case "gt":
      return ["all", validNum, [">", numExpr, range.bound]];
    case "lte":
      return ["all", validNum, ["<=", numExpr, range.bound]];
    case "lt":
      return ["all", validNum, ["<", numExpr, range.bound]];
  }
}

/**
 * Builds a MapLibre `match` expression for categorical rules or a `case` expression when any
 * rule uses numeric range bounds (`min-max`, `>=N`, `<N`, etc.).
 */
export function buildThematicColorExpression(
  propertyKey: string,
  rules: readonly ThematicRule[],
  fallbackColor: string,
): ExpressionSpecification {
  const fallback = normalizeHexColor(fallbackColor);
  const validRules = rules.filter((r) => r.value.trim().length > 0);
  if (validRules.length === 0) return ["literal", fallback];

  const hasRange = validRules.some((r) => parseThematicRange(r.value) !== null);
  if (!hasRange) {
    const seen = new Set<string>();
    const pairs: unknown[] = [];
    for (const rule of validRules) {
      const key = rule.value.trim();
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push(key, normalizeHexColor(rule.color));
    }
    if (pairs.length === 0) return ["literal", fallback];
    return [
      "match",
      ["to-string", ["coalesce", ["get", propertyKey], ""]],
      ...pairs,
      fallback,
    ] as unknown as ExpressionSpecification;
  }

  const branches: unknown[] = [];
  for (const rule of validRules) {
    const range = parseThematicRange(rule.value);
    const cond = range
      ? rangeCondition(propertyKey, range)
      : ["==", ["to-string", ["coalesce", ["get", propertyKey], ""]], rule.value.trim()];
    branches.push(cond, normalizeHexColor(rule.color));
  }
  return ["case", ...branches, fallback] as unknown as ExpressionSpecification;
}

/**
 * Builds a MapLibre `case` expression covering per-feature overrides first, then active layer
 * thematic `match`/`case` rules, then the feature's resolved fallback colour property.
 */
export function buildLayersColorExpression(
  layers: readonly Layer[],
  fallbackProp = "color",
): ExpressionSpecification {
  const thematicLayers = layers.filter(
    (l) => Boolean(l.style?.colorBy?.trim()) && (l.style?.rules?.length ?? 0) > 0,
  );
  if (thematicLayers.length === 0) {
    return [
      "coalesce",
      ["get", "featColor"],
      ["get", fallbackProp],
      "#33512e",
    ] as unknown as ExpressionSpecification;
  }

  const branches: unknown[] = [["has", "featColor"], ["get", "featColor"]];
  for (const layer of thematicLayers) {
    const fallback = normalizeHexColor(layer.style?.color ?? layer.color);
    const expr = buildThematicColorExpression("thematicValue", layer.style!.rules!, fallback);
    branches.push(["==", ["get", "layerId"], layer.id], expr);
  }
  branches.push(["coalesce", ["get", fallbackProp], "#33512e"]);
  return ["case", ...branches] as unknown as ExpressionSpecification;
}

/**
 * Builds a MapLibre fill-opacity expression combining per-feature overrides, thematic rule
 * opacity overrides, and runtime layer opacity multipliers.
 */
export function buildLayersFillOpacityExpression(layers: readonly Layer[]): ExpressionSpecification {
  const opacityRuleLayers = layers.filter(
    (l) =>
      Boolean(l.style?.colorBy?.trim()) &&
      (l.style?.rules ?? []).some((r) => r.fillOpacity !== undefined),
  );
  if (opacityRuleLayers.length === 0) {
    return ["coalesce", ["get", "fillOpacity"], 0.25] as unknown as ExpressionSpecification;
  }

  const branches: unknown[] = [
    ["has", "featFillOpacity"],
    ["*", ["get", "featFillOpacity"], ["coalesce", ["get", "layerOpacity"], 1]],
  ];
  for (const layer of opacityRuleLayers) {
    const baseOpacity = layer.style?.fillOpacity ?? 0.25;
    const ruleBranches: unknown[] = [];
    for (const rule of layer.style!.rules!) {
      if (rule.fillOpacity === undefined) continue;
      const range = parseThematicRange(rule.value);
      const cond = range
        ? rangeCondition("thematicValue", range)
        : ["==", ["to-string", ["coalesce", ["get", "thematicValue"], ""]], rule.value.trim()];
      ruleBranches.push(cond, rule.fillOpacity);
    }
    if (ruleBranches.length > 0) {
      branches.push(
        ["==", ["get", "layerId"], layer.id],
        ["*", ["case", ...ruleBranches, baseOpacity], ["coalesce", ["get", "layerOpacity"], 1]],
      );
    }
  }
  branches.push(["coalesce", ["get", "fillOpacity"], 0.25]);
  return ["case", ...branches] as unknown as ExpressionSpecification;
}

export interface ResolvedFeatureProps {
  id: string;
  layerId: string;
  name: string;
  color: string;
  featColor?: string;
  fillOpacity: number;
  featFillOpacity?: number;
  layerOpacity: number;
  outlineColor: string;
  outlineWidth: number;
  outlineStyle: OutlineStyle;
  hatchPattern?: string;
  hatchOpacity?: number;
  thematicValue?: string | number;
  sortKey: number;
  selected: boolean;
  height?: number;
  buildingColor?: string;
  buildingOutline?: string;
}

export interface ResolvedFeatureSymbology {
  properties: ResolvedFeatureProps;
  hatchSpec: HatchPatternSpec | null;
}

/**
 * Resolves all MapLibre feature properties and any needed dynamic hatch pattern spec for a team
 * feature, honouring per-feature overrides > matched thematic rule > layer style > layer defaults.
 */
export function resolveFeatureSymbology(
  feature: MapFeature,
  layer: Layer | undefined,
  layerOpacityRaw: number,
  selected: boolean,
  sortKey: number,
): ResolvedFeatureSymbology {
  const layerStyle = layer?.style;
  const featStyle = feature.style;
  const layerOpacity = Math.min(1, Math.max(0.05, layerOpacityRaw));

  const colorBy = layerStyle?.colorBy?.trim();
  const rawRuleVal = colorBy ? feature.properties[colorBy] : undefined;
  const matchedRule = matchThematicRule(rawRuleVal, layerStyle?.rules);

  const color = normalizeHexColor(
    featStyle?.color ?? matchedRule?.color ?? layerStyle?.color ?? layer?.color ?? "#33512e",
  );
  const baseFillOpacity =
    featStyle?.fillOpacity ?? matchedRule?.fillOpacity ?? layerStyle?.fillOpacity ?? 0.25;
  const outlineColor = normalizeHexColor(featStyle?.outlineColor ?? layerStyle?.outlineColor ?? color);
  const outlineWidth = featStyle?.outlineWidth ?? layerStyle?.outlineWidth ?? 2;
  const outlineStyle: OutlineStyle = featStyle?.outlineStyle ?? layerStyle?.outlineStyle ?? "solid";
  const hatch = normalizeHatchPattern(featStyle?.hatch ?? matchedRule?.hatch ?? layerStyle?.hatch);

  const labelVisible =
    featStyle?.labelVisible !== undefined
      ? featStyle.labelVisible
      : layerStyle?.labelVisible !== false;
  const labelKey = layerStyle?.labelField?.trim() || "name";
  const rawLabel =
    feature.properties[labelKey] !== undefined && feature.properties[labelKey] !== null
      ? String(feature.properties[labelKey])
      : String(feature.properties.name ?? "");
  const name = labelVisible ? rawLabel : "";

  const isBuilding =
    layer?.kind === "buildings" &&
    (feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon");
  const useCustomBuildingColor = Boolean(
    layerStyle?.useCustomBuildingColor || featStyle?.color || matchedRule?.color,
  );

  let hatchSpec: HatchPatternSpec | null = null;
  let hatchPattern: string | undefined;
  const hatchOpacity = Math.min(1, Math.max(0.15, Math.min(0.95, baseFillOpacity + 0.35) * layerOpacity));
  if (
    !isBuilding &&
    hatch !== "none" &&
    (feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon")
  ) {
    const id = hatchPatternImageId(hatch, color, 0.85);
    if (id) {
      hatchPattern = id;
      hatchSpec = { pattern: hatch, color, opacity: 0.85 };
    }
  }

  const thematicValue =
    rawRuleVal !== undefined && rawRuleVal !== null
      ? typeof rawRuleVal === "number"
        ? rawRuleVal
        : String(rawRuleVal).trim()
      : undefined;

  const properties: ResolvedFeatureProps = {
    id: feature.id,
    layerId: feature.layerId,
    name,
    color,
    ...(featStyle?.color ? { featColor: normalizeHexColor(featStyle.color) } : {}),
    fillOpacity: baseFillOpacity * layerOpacity,
    ...(featStyle?.fillOpacity !== undefined ? { featFillOpacity: featStyle.fillOpacity } : {}),
    layerOpacity,
    outlineColor,
    outlineWidth,
    outlineStyle,
    ...(hatchPattern ? { hatchPattern, hatchOpacity } : {}),
    ...(thematicValue !== undefined ? { thematicValue } : {}),
    sortKey,
    selected,
    ...(isBuilding
      ? {
          height: (buildingFloors(feature.properties) ?? 1) * FLOOR_HEIGHT_METRES,
          ...(useCustomBuildingColor
            ? {
                buildingColor: color,
                buildingOutline: outlineColor,
              }
            : {}),
        }
      : {}),
  };

  return { properties, hatchSpec };
}

export interface ThematicLegendEntry {
  value: string;
  label: string;
  color: string;
  hatch: HatchPattern;
  count: number;
}

export interface ThematicLegendGroup {
  layerId: string;
  layerName: string;
  colorBy: string;
  entries: ThematicLegendEntry[];
}

/** Builds compact legend groups for all visible layers that have active thematic rules. */
export function buildThematicLegend(
  layers: readonly Layer[],
  hiddenLayerIds: readonly string[],
  features: readonly MapFeature[],
): ThematicLegendGroup[] {
  const hidden = new Set(hiddenLayerIds);
  const groups: ThematicLegendGroup[] = [];

  for (const layer of layers) {
    if (hidden.has(layer.id)) continue;
    const colorBy = layer.style?.colorBy?.trim();
    const rules = (layer.style?.rules ?? []).filter((r) => r.value.trim().length > 0);
    if (!colorBy || rules.length === 0) continue;

    const layerFeatures = features.filter((f) => f.layerId === layer.id);
    const counts = new Map<ThematicRule, number>();
    for (const f of layerFeatures) {
      const matched = matchThematicRule(f.properties[colorBy], rules);
      if (matched) counts.set(matched, (counts.get(matched) ?? 0) + 1);
    }

    groups.push({
      layerId: layer.id,
      layerName: layer.name,
      colorBy,
      entries: rules.map((rule) => ({
        value: rule.value,
        label: rule.label?.trim() || rule.value,
        color: normalizeHexColor(rule.color),
        hatch: normalizeHatchPattern(rule.hatch ?? layer.style?.hatch),
        count: counts.get(rule) ?? 0,
      })),
    });
  }

  return groups;
}

/** Cartographic palette used when auto-generating thematic rules from feature attribute values. */
export const THEMATIC_PALETTE = [
  "#037e87",
  "#14305e",
  "#4a7bb7",
  "#76923a",
  "#0e98a3",
  "#93ae4f",
  "#d97706",
  "#b42318",
  "#7c3aed",
  "#3c67a0",
  "#607927",
  "#64738d",
] as const;

/** Extracts distinct attribute values from a layer's features to bootstrap thematic rules. */
export function inferThematicRulesFromFeatures(
  features: readonly MapFeature[],
  colorBy: string,
  maxRules = 12,
): ThematicRule[] {
  const key = colorBy.trim();
  if (!key) return [];
  const distinct: string[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    const raw = f.properties[key];
    if (raw === undefined || raw === null) continue;
    const str = String(raw).trim();
    if (!str || seen.has(str)) continue;
    seen.add(str);
    distinct.push(str);
    if (distinct.length >= maxRules) break;
  }
  return distinct.map((value, idx) => ({
    value,
    label: value,
    color: THEMATIC_PALETTE[idx % THEMATIC_PALETTE.length]!,
  }));
}
