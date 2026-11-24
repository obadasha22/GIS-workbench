import {
  FLOOR_HEIGHT_METRES,
  geodesicGeometryMetrics,
  type BuildingUse,
  type CoordPair,
  type FieldSchemaItem,
  type GeoJsonGeometry,
  type GeoJsonPolygon,
  type HatchPattern,
  type OutlineStyle,
  type PublishedFeature,
  type PublishedLayer,
  type PublishedLayerGroup,
  type RoadDirection,
  type ThematicRule,
} from "@damascus/shared";
import type { Feature, FeatureCollection, Geometry } from "geojson";

/** GeoJSON source IDs for portal team GIS layers. */
export const TEAM_SOURCE_ID = "team";
export const TEAM_CORRIDORS_SOURCE_ID = "team-corridors";
export const TEAM_ROUTES_SOURCE_ID = "team-routes";
export const ROUTE_ARROW_IMAGE_ID = "team-route-arrow";

/** Default minimum zoom for `buildings` layers when `layer.minZoom` is omitted. */
export const DEFAULT_BUILDINGS_MIN_ZOOM = 14;

/** Clickable team GIS MapLibre layer IDs, ordered top-to-bottom for hit inspection. */
export const TEAM_INTERACTIVE_LAYERS = [
  "team-points",
  "team-buildings",
  "team-routes-centerline",
  "team-corridor-fill",
  "team-lines-solid",
  "team-lines-dashed",
  "team-lines-dotted",
  "team-hatch",
  "team-fill",
] as const;

/** Internal attribute keys that must never appear on client cards even if misconfigured. */
const BLOCKED_CLIENT_KEYS = new Set(["notes", "internal_notes", "reviewNote", "reason"]);

export interface ResolvedTeamFeatureStyle {
  fillColor: string;
  fillOpacity: number;
  outlineColor: string;
  outlineWidth: number;
  outlineStyle: OutlineStyle;
  hatch: HatchPattern;
  useCustomBuildingColor: boolean;
  roadWidthMeters: number | null;
  direction: RoadDirection;
  label: string;
  labelVisible: boolean;
}

export interface PortalTeamBuildResult {
  main: FeatureCollection<Geometry>;
  corridors: FeatureCollection<GeoJsonPolygon>;
  routeLines: FeatureCollection<Geometry>;
  requiredHatches: Array<{ hatch: Exclude<HatchPattern, "none">; color: string }>;
  hasOnewayRoutes: boolean;
}

export interface TeamCardAttribute {
  key: string;
  label: string;
  value: string | number | boolean;
  type: FieldSchemaItem["type"];
}

export interface TeamFeatureCardData {
  title: string;
  layerName: string | null;
  floors: number | null;
  use: BuildingUse | null;
  areaSqM: number | null;
  lengthMeters: number | null;
  roadWidthMeters: number | null;
  attributes: TeamCardAttribute[];
}

/** Computes a deterministic MapLibre `*-sort-key` combining group and layer `zIndex`. */
export function layerSortKey(
  layer: Pick<PublishedLayer, "groupId" | "zIndex">,
  groupZIndexById: ReadonlyMap<string, number>,
): number {
  const groupZ = layer.groupId ? (groupZIndexById.get(layer.groupId) ?? 0) : 0;
  return groupZ * 10_000 + (layer.zIndex ?? 0);
}

/** Sorts published layers bottom-to-top by group `zIndex`, layer `zIndex`, name, and id. */
export function sortPublishedLayers(
  layers: readonly PublishedLayer[],
  groups: readonly PublishedLayerGroup[] = [],
): PublishedLayer[] {
  const groupZ = new Map(groups.map((g) => [g.id, g.zIndex ?? 0]));
  return [...layers].sort(
    (a, b) =>
      layerSortKey(a, groupZ) - layerSortKey(b, groupZ) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Determines whether a published layer should render at `zoom`.
 * Honors explicit `minZoom` and `maxZoom`; buildings default to z14+ when `minZoom` is omitted.
 */
export function isLayerVisibleAtZoom(
  layer: Pick<PublishedLayer, "kind" | "minZoom" | "maxZoom">,
  zoom: number | undefined,
): boolean {
  if (zoom === undefined || !Number.isFinite(zoom)) return true;
  const effectiveMin =
    layer.minZoom !== null && layer.minZoom !== undefined
      ? layer.minZoom
      : layer.kind === "buildings"
        ? DEFAULT_BUILDINGS_MIN_ZOOM
        : null;
  if (effectiveMin !== null && zoom < effectiveMin) return false;
  if (layer.maxZoom !== null && layer.maxZoom !== undefined && zoom > layer.maxZoom) return false;
  return true;
}

/** Reads a feature attribute by key across opted-in `extraProperties` and standard fields. */
export function getPublishedFeatureAttribute(
  feature: PublishedFeature,
  key: string,
): string | number | boolean | null | undefined {
  if (feature.extraProperties && key in feature.extraProperties) {
    return feature.extraProperties[key];
  }
  switch (key) {
    case "name":
      return feature.name;
    case "floors":
      return feature.floors;
    case "use":
      return feature.use;
    case "area":
      return feature.area;
    default:
      return undefined;
  }
}

/** Resolves the matching thematic rule for a feature if the layer configures `colorBy` + `rules`. */
export function matchThematicRule(
  layer: PublishedLayer,
  feature: PublishedFeature,
): ThematicRule | undefined {
  const colorBy = layer.style?.colorBy;
  const rules = layer.style?.rules;
  if (!colorBy || !rules || rules.length === 0) return undefined;
  const raw = getPublishedFeatureAttribute(feature, colorBy);
  if (raw === undefined || raw === null || raw === "") return undefined;
  return rules.find((rule) => rule.value === String(raw));
}

/**
 * Resolves effective visual styling for a published feature:
 * per-feature `style` > matching thematic `rule` > layer `style` > layer defaults.
 */
export function resolveTeamFeatureStyle(
  layer: PublishedLayer,
  feature: PublishedFeature,
): ResolvedTeamFeatureStyle {
  const layerStyle = layer.style;
  const featStyle = feature.style ?? undefined;
  const matchedRule = matchThematicRule(layer, feature);

  const fillColor =
    featStyle?.color ?? matchedRule?.color ?? layerStyle?.color ?? layer.color;
  const defaultOpacity =
    layer.kind === "buildings" ? 1 : layer.kind === "zoning" ? 0.3 : 0.22;
  const fillOpacity =
    featStyle?.fillOpacity ??
    matchedRule?.fillOpacity ??
    layerStyle?.fillOpacity ??
    defaultOpacity;
  const outlineColor = featStyle?.outlineColor ?? layerStyle?.outlineColor ?? fillColor;
  const outlineWidth =
    featStyle?.outlineWidth ?? layerStyle?.outlineWidth ?? (layer.kind === "routes" ? 1.5 : 1.5);
  const outlineStyle: OutlineStyle =
    featStyle?.outlineStyle ?? layerStyle?.outlineStyle ?? "solid";
  const hatch: HatchPattern =
    featStyle?.hatch ?? matchedRule?.hatch ?? layerStyle?.hatch ?? "none";
  const useCustomBuildingColor = Boolean(
    layerStyle?.useCustomBuildingColor || featStyle?.color || matchedRule?.color,
  );
  const roadWidthMeters =
    layer.kind === "routes"
      ? (featStyle?.roadWidthMeters ?? layerStyle?.roadWidthMeters ?? 10)
      : (featStyle?.roadWidthMeters ?? layerStyle?.roadWidthMeters ?? null);
  const direction: RoadDirection = featStyle?.direction ?? layerStyle?.direction ?? "twoway";
  const labelVisible = featStyle?.labelVisible ?? layerStyle?.labelVisible ?? true;

  const labelField = layerStyle?.labelField;
  let label = feature.name;
  if (labelField && !BLOCKED_CLIENT_KEYS.has(labelField)) {
    const fieldVal = getPublishedFeatureAttribute(feature, labelField);
    if (fieldVal !== undefined && fieldVal !== null && String(fieldVal).trim() !== "") {
      label = String(fieldVal);
    }
  }

  return {
    fillColor,
    fillOpacity,
    outlineColor,
    outlineWidth,
    outlineStyle,
    hatch,
    useCustomBuildingColor,
    roadWidthMeters,
    direction,
    label: labelVisible ? label : "",
    labelVisible,
  };
}

/** Stable MapLibre image ID for a canvas hatch pattern + hex color. */
export function hatchPatternId(hatch: HatchPattern, color: string): string | null {
  if (hatch === "none") return null;
  return `team-hatch:${hatch}:${color.toLowerCase()}`;
}

/**
 * Generates a tileable 24×24 (@2x) canvas ImageData for polygon hatch patterns
 * (`diagonal`, `crosshatch`, `grid`, `dots`).
 */
export function createHatchPatternImage(
  hatch: Exclude<HatchPattern, "none">,
  color: string,
): { data: ImageData; pixelRatio: number } | null {
  if (typeof document === "undefined") return null;
  const size = 24;
  const ratio = 2;
  const canvas = document.createElement("canvas");
  canvas.width = size * ratio;
  canvas.height = size * ratio;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.5;

  if (hatch === "diagonal" || hatch === "crosshatch") {
    ctx.beginPath();
    for (let offset = -size; offset <= size * 2; offset += 8) {
      ctx.moveTo(offset, size);
      ctx.lineTo(offset + size, 0);
    }
    if (hatch === "crosshatch") {
      for (let offset = -size; offset <= size * 2; offset += 8) {
        ctx.moveTo(offset, 0);
        ctx.lineTo(offset + size, size);
      }
    }
    ctx.stroke();
  } else if (hatch === "grid") {
    ctx.beginPath();
    for (let p = 0; p < size; p += 8) {
      ctx.moveTo(p + 0.5, 0);
      ctx.lineTo(p + 0.5, size);
      ctx.moveTo(0, p + 0.5);
      ctx.lineTo(size, p + 0.5);
    }
    ctx.stroke();
  } else if (hatch === "dots") {
    for (let x = 4; x < size; x += 8) {
      for (let y = 4; y < size; y += 8) {
        ctx.beginPath();
        ctx.arc(x, y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: ratio };
}

/** Generates a crisp directional arrow icon for one-way route corridors. */
export function createRouteArrowImage(): { data: ImageData; pixelRatio: number } | null {
  if (typeof document === "undefined") return null;
  const size = 16;
  const ratio = 2;
  const canvas = document.createElement("canvas");
  canvas.width = size * ratio;
  canvas.height = size * ratio;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.moveTo(4, 3);
  ctx.lineTo(13, 8);
  ctx.lineTo(4, 13);
  ctx.lineTo(6.8, 8);
  ctx.closePath();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = "#0f172a";
  ctx.stroke();

  return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: ratio };
}

/**
 * Builds an accurate WGS84 right-of-way corridor polygon around a polyline using a local
 * ellipsoidal tangent plane (sub-millimetre accurate at Damascus latitude for widths 1–200 m)
 * with clamped miter joins so sharp bends never spike.
 */
export function buildRouteCorridorPolygon(
  coords: readonly CoordPair[],
  widthMeters: number,
): GeoJsonPolygon | null {
  if (coords.length < 2 || !Number.isFinite(widthMeters) || widthMeters <= 0) return null;

  // Deduplicate consecutive identical points
  const pts: CoordPair[] = [];
  for (const pt of coords) {
    const prev = pts[pts.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
      pts.push([pt[0], pt[1]]);
    }
  }
  if (pts.length < 2) return null;

  const refLon = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const refLat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const latRad = (refLat * Math.PI) / 180;
  // WGS84 meridional and transverse metres per degree at refLat
  const mPerDegLat =
    111_132.92 - 559.82 * Math.cos(2 * latRad) + 1.175 * Math.cos(4 * latRad);
  const mPerDegLon =
    111_412.84 * Math.cos(latRad) - 93.5 * Math.cos(3 * latRad);

  const toLocal = ([lon, lat]: CoordPair): [number, number] => [
    (lon - refLon) * mPerDegLon,
    (lat - refLat) * mPerDegLat,
  ];
  const toWgs = ([x, y]: [number, number]): CoordPair => [
    Number((refLon + x / mPerDegLon).toFixed(7)),
    Number((refLat + y / mPerDegLat).toFixed(7)),
  ];

  const local = pts.map(toLocal);
  const half = widthMeters / 2;
  const miterLimit = 2.4;

  const segNormals: [number, number][] = [];
  for (let i = 0; i < local.length - 1; i++) {
    const dx = local[i + 1]![0] - local[i]![0];
    const dy = local[i + 1]![1] - local[i]![1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) {
      segNormals.push([0, 1]);
    } else {
      // Left-hand normal
      segNormals.push([-dy / len, dx / len]);
    }
  }

  const leftSide: [number, number][] = [];
  const rightSide: [number, number][] = [];

  for (let i = 0; i < local.length; i++) {
    const [x, y] = local[i]!;
    let nx: number;
    let ny: number;
    let scale = half;

    if (i === 0) {
      [nx, ny] = segNormals[0]!;
    } else if (i === local.length - 1) {
      [nx, ny] = segNormals[segNormals.length - 1]!;
    } else {
      const n1 = segNormals[i - 1]!;
      const n2 = segNormals[i]!;
      const bx = n1[0] + n2[0];
      const by = n1[1] + n2[1];
      const bLen = Math.hypot(bx, by);
      if (bLen < 1e-6) {
        [nx, ny] = n2;
      } else {
        nx = bx / bLen;
        ny = by / bLen;
        const dot = nx * n1[0] + ny * n1[1];
        const factor = dot > 1e-3 ? Math.min(miterLimit, 1 / dot) : miterLimit;
        scale = half * factor;
      }
    }

    leftSide.push([x + nx * scale, y + ny * scale]);
    rightSide.push([x - nx * scale, y - ny * scale]);
  }

  const ringLocal: [number, number][] = [...leftSide, ...rightSide.reverse(), leftSide[0]!];
  const ring = ringLocal.map(toWgs);
  if (ring.length < 4) return null;
  return { type: "Polygon", coordinates: [ring] };
}

/**
 * Builds MapLibre GeoJSON collections for all visible published team layers, respecting
 * `zIndex` ordering, `minZoom`/`maxZoom`, `hiddenLayerIds`, `MultiPolygon`/holes,
 * `MultiLineString`, layer & feature style overrides, thematic rules, canvas hatches,
 * custom building colors, and `routes` metric corridors.
 */
export function buildPortalTeamData(
  layers: readonly PublishedLayer[],
  groups: readonly PublishedLayerGroup[] = [],
  options: { hiddenLayerIds?: ReadonlySet<string>; zoom?: number } = {},
): PortalTeamBuildResult {
  const { hiddenLayerIds, zoom } = options;
  const groupZ = new Map(groups.map((g) => [g.id, g.zIndex ?? 0]));
  const sorted = sortPublishedLayers(layers, groups);

  const mainFeatures: Feature<Geometry>[] = [];
  const corridorFeatures: Feature<GeoJsonPolygon>[] = [];
  const routeLineFeatures: Feature<Geometry>[] = [];
  const hatchMap = new Map<string, { hatch: Exclude<HatchPattern, "none">; color: string }>();
  let hasOnewayRoutes = false;

  for (const layer of sorted) {
    if (hiddenLayerIds?.has(layer.id)) continue;
    if (!isLayerVisibleAtZoom(layer, zoom)) continue;

    const sortKey = layerSortKey(layer, groupZ);

    for (const shape of layer.features) {
      const style = resolveTeamFeatureStyle(layer, shape);
      const isPolygon =
        shape.geometry.type === "Polygon" || shape.geometry.type === "MultiPolygon";
      const isBuilding = layer.kind === "buildings" && isPolygon;

      if (
        layer.kind === "routes" &&
        (shape.geometry.type === "LineString" || shape.geometry.type === "MultiLineString")
      ) {
        const width = style.roadWidthMeters ?? 10;
        const lineParts: CoordPair[][] =
          shape.geometry.type === "LineString"
            ? [shape.geometry.coordinates]
            : shape.geometry.coordinates;

        for (const part of lineParts) {
          const poly = buildRouteCorridorPolygon(part, width);
          if (poly) {
            corridorFeatures.push({
              type: "Feature",
              geometry: poly,
              properties: {
                id: shape.id,
                layerId: layer.id,
                name: style.label,
                color: style.fillColor,
                fillOpacity: style.fillOpacity,
                outlineColor: style.outlineColor,
                outlineWidth: style.outlineWidth,
                outlineStyle: style.outlineStyle,
                sortKey,
                roadWidthMeters: width,
              },
            });
          }
        }

        if (style.direction === "oneway") hasOnewayRoutes = true;
        routeLineFeatures.push({
          type: "Feature",
          geometry: shape.geometry,
          properties: {
            id: shape.id,
            layerId: layer.id,
            name: style.label,
            color: style.fillColor,
            outlineColor: style.outlineColor,
            direction: style.direction,
            sortKey,
          },
        });
        continue;
      }

      const hatchId =
        isPolygon && !isBuilding && style.hatch !== "none"
          ? hatchPatternId(style.hatch, style.fillColor)
          : null;
      if (hatchId && style.hatch !== "none" && !hatchMap.has(hatchId)) {
        hatchMap.set(hatchId, { hatch: style.hatch, color: style.fillColor });
      }

      mainFeatures.push({
        type: "Feature",
        geometry: shape.geometry,
        properties: {
          id: shape.id,
          layerId: layer.id,
          name: style.label,
          color: style.fillColor,
          fillOpacity: style.fillOpacity,
          outlineColor: style.outlineColor,
          outlineWidth: style.outlineWidth,
          outlineStyle: style.outlineStyle,
          sortKey,
          ...(hatchId && {
            hatchImage: hatchId,
            hatchOpacity: Math.min(0.85, Math.max(0.45, style.fillOpacity + 0.3)),
          }),
          ...(isBuilding && {
            height: (shape.floors ?? 1) * FLOOR_HEIGHT_METRES,
            ...(style.useCustomBuildingColor && {
              buildingColor: style.fillColor,
              buildingOutline: style.outlineColor,
            }),
          }),
        },
      });
    }
  }

  return {
    main: { type: "FeatureCollection", features: mainFeatures },
    corridors: { type: "FeatureCollection", features: corridorFeatures },
    routeLines: { type: "FeatureCollection", features: routeLineFeatures },
    requiredHatches: [...hatchMap.values()],
    hasOnewayRoutes,
  };
}

/**
 * Computes structured card data for a clicked team feature:
 * name, layer name, Karney/server area (or geodesic length + road width for routes),
 * building floors/use, and ONLY opted-in `extraProperties` labeled via `fieldSchema`.
 * Never exposes internal notes or non-opted-in attributes.
 */
export function buildTeamFeatureCardData(
  layer: PublishedLayer,
  feature: PublishedFeature,
  language: string,
): TeamFeatureCardData {
  const isPolygon =
    feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon";
  const isLine =
    feature.geometry.type === "LineString" || feature.geometry.type === "MultiLineString";

  let areaSqM: number | null = null;
  if (isPolygon) {
    if (typeof feature.area === "number" && Number.isFinite(feature.area)) {
      areaSqM = feature.area;
    } else {
      const metrics = geodesicGeometryMetrics(feature.geometry as GeoJsonGeometry);
      areaSqM = Math.round(metrics.areaSqM);
    }
  }

  let lengthMeters: number | null = null;
  if (isLine) {
    const metrics = geodesicGeometryMetrics(feature.geometry as GeoJsonGeometry);
    lengthMeters = Math.round(metrics.lengthMeters);
  }

  const style = resolveTeamFeatureStyle(layer, feature);
  const isEn = language.startsWith("en");
  const attributes: TeamCardAttribute[] = [];

  if (layer.fieldSchema && feature.extraProperties) {
    for (const field of layer.fieldSchema) {
      if (!field.showToClients) continue;
      if (BLOCKED_CLIENT_KEYS.has(field.key)) continue;
      const val = feature.extraProperties[field.key];
      if (val === undefined || val === null || val === "") continue;
      attributes.push({
        key: field.key,
        label: isEn ? field.labelEn : field.labelAr,
        value: val,
        type: field.type,
      });
    }
  }

  return {
    title: feature.name || layer.name,
    layerName: feature.name ? layer.name : null,
    floors: feature.floors,
    use: feature.use,
    areaSqM,
    lengthMeters,
    roadWidthMeters: layer.kind === "routes" && isLine ? style.roadWidthMeters : null,
    attributes,
  };
}
