import { detectDamascusCrs, type CoordPair } from "@damascus/shared";
import {
  collectGeometryCoords,
  decodeBytesWithFallback,
  ensureRingWinding,
  removeConsecutiveDuplicates,
} from "./geometry-utils";
import type {
  CadDocument,
  CadLayerInfo,
  ImportedFeature,
  ImportedGeometry,
  ParseSpatialOptions,
} from "./types";

function isFinitePair(val: unknown): val is [number, number, ...number[]] {
  return (
    Array.isArray(val) &&
    val.length >= 2 &&
    typeof val[0] === "number" &&
    typeof val[1] === "number" &&
    Number.isFinite(val[0]) &&
    Number.isFinite(val[1])
  );
}

function normalizePair(val: unknown): CoordPair | null {
  return isFinitePair(val) ? [val[0], val[1]] : null;
}

function normalizeLine(coords: unknown): CoordPair[] | null {
  if (!Array.isArray(coords)) return null;
  const pts = coords.map(normalizePair).filter((p): p is CoordPair => p !== null);
  const cleaned = removeConsecutiveDuplicates(pts);
  return cleaned.length >= 2 ? cleaned : null;
}

function normalizePolygonRings(coords: unknown): CoordPair[][] | null {
  if (!Array.isArray(coords) || coords.length === 0) return null;
  const rings: CoordPair[][] = [];
  for (let i = 0; i < coords.length; i++) {
    const rawRing = coords[i];
    if (!Array.isArray(rawRing)) continue;
    const pts = rawRing.map(normalizePair).filter((p): p is CoordPair => p !== null);
    const ring = ensureRingWinding(pts, i === 0);
    if (ring.length >= 4) rings.push(ring);
  }
  return rings.length > 0 ? rings : null;
}

function normalizeGeometry(raw: unknown): ImportedGeometry[] {
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as { type?: unknown; coordinates?: unknown; geometries?: unknown };
  const type = obj.type;

  switch (type) {
    case "Point": {
      const pt = normalizePair(obj.coordinates);
      return pt ? [{ type: "Point", coordinates: pt }] : [];
    }
    case "MultiPoint": {
      if (!Array.isArray(obj.coordinates)) return [];
      const pts = obj.coordinates.map(normalizePair).filter((p): p is CoordPair => p !== null);
      return pts.length > 0 ? [{ type: "MultiPoint", coordinates: pts }] : [];
    }
    case "LineString": {
      const line = normalizeLine(obj.coordinates);
      return line ? [{ type: "LineString", coordinates: line }] : [];
    }
    case "MultiLineString": {
      if (!Array.isArray(obj.coordinates)) return [];
      const lines = obj.coordinates.map(normalizeLine).filter((l): l is CoordPair[] => l !== null);
      return lines.length > 0 ? [{ type: "MultiLineString", coordinates: lines }] : [];
    }
    case "Polygon": {
      const rings = normalizePolygonRings(obj.coordinates);
      return rings ? [{ type: "Polygon", coordinates: rings }] : [];
    }
    case "MultiPolygon": {
      if (!Array.isArray(obj.coordinates)) return [];
      const polys = obj.coordinates
        .map(normalizePolygonRings)
        .filter((p): p is CoordPair[][] => p !== null);
      return polys.length > 0 ? [{ type: "MultiPolygon", coordinates: polys }] : [];
    }
    case "GeometryCollection": {
      if (!Array.isArray(obj.geometries)) return [];
      return obj.geometries.flatMap(normalizeGeometry);
    }
    default:
      return [];
  }
}

function fileStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

function extractLayerName(props: Record<string, unknown>, fallback: string): string {
  for (const key of ["sourceLayer", "layer", "layerName", "Layer", "LAYER"]) {
    const val = props[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return fallback;
}

/**
 * Validate and normalize GeoJSON (`FeatureCollection`, `Feature`, or bare `Geometry`)
 * into a unified `CadDocument`, preserving all feature properties and layer names.
 */
export function parseGeoJson(
  input: string | ArrayBuffer | Uint8Array | Record<string, unknown>,
  fileName = "layer.geojson",
  options: ParseSpatialOptions = {},
): CadDocument {
  let parsed: unknown;
  if (typeof input === "string") {
    parsed = JSON.parse(input.replace(/^\uFEFF/, ""));
  } else if (input instanceof Uint8Array || input instanceof ArrayBuffer) {
    const text = decodeBytesWithFallback(
      input instanceof Uint8Array ? input : new Uint8Array(input),
      options.encoding,
    );
    parsed = JSON.parse(text);
  } else {
    parsed = input;
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid GeoJSON: root must be a JSON object");
  }

  const root = parsed as Record<string, unknown>;
  const rootType = root.type;
  const defaultLayer =
    (typeof root.name === "string" && root.name.trim()) || fileStem(fileName) || "GeoJSON";
  const warnings: string[] = [];

  type RawFeatureLike = {
    id?: unknown;
    geometry?: unknown;
    properties?: unknown;
  };

  let rawFeatures: RawFeatureLike[];
  if (rootType === "FeatureCollection") {
    if (!Array.isArray(root.features)) {
      throw new Error("Invalid GeoJSON FeatureCollection: missing features array");
    }
    rawFeatures = root.features as RawFeatureLike[];
  } else if (rootType === "Feature") {
    rawFeatures = [root as RawFeatureLike];
  } else if (
    rootType === "Point" ||
    rootType === "MultiPoint" ||
    rootType === "LineString" ||
    rootType === "MultiLineString" ||
    rootType === "Polygon" ||
    rootType === "MultiPolygon" ||
    rootType === "GeometryCollection"
  ) {
    rawFeatures = [{ geometry: root, properties: {} }];
  } else {
    throw new Error(`Unsupported GeoJSON root type: ${String(rootType)}`);
  }

  const features: ImportedFeature[] = [];
  const layerCounts = new Map<string, number>();
  const crsSamples: CoordPair[] = [];
  let skippedInvalid = 0;
  let counter = 0;

  for (const rf of rawFeatures) {
    const geoms = normalizeGeometry(rf.geometry);
    if (geoms.length === 0) {
      skippedInvalid += 1;
      continue;
    }

    const props: Record<string, unknown> =
      rf.properties && typeof rf.properties === "object" && !Array.isArray(rf.properties)
        ? { ...(rf.properties as Record<string, unknown>) }
        : {};
    const layerName = extractLayerName(props, defaultLayer);
    const label =
      typeof props.name === "string"
        ? props.name
        : typeof props.parcelCode === "string"
          ? props.parcelCode
          : undefined;

    for (let gIdx = 0; gIdx < geoms.length; gIdx++) {
      const geom = geoms[gIdx]!;
      counter += 1;
      layerCounts.set(layerName, (layerCounts.get(layerName) ?? 0) + 1);
      const pts = collectGeometryCoords(geom);
      if (pts[0]) crsSamples.push(pts[0]);

      const baseId =
        rf.id !== undefined && rf.id !== null && String(rf.id).trim() !== ""
          ? String(rf.id)
          : `geojson-${counter}`;
      const id = geoms.length > 1 ? `${baseId}-${gIdx + 1}` : baseId;

      features.push({
        id,
        sourceLayer: layerName,
        geometry: geom,
        properties: { ...props },
        textLabel: label,
        entityType: geom.type.toUpperCase(),
      });
    }
  }

  if (skippedInvalid > 0) {
    warnings.push(`Skipped ${skippedInvalid} GeoJSON features with null or invalid geometry.`);
  }

  const layers: CadLayerInfo[] = [...layerCounts.entries()].map(([name, entityCount]) => ({
    name,
    color: "#037E87",
    frozen: false,
    off: false,
    entityCount,
    defaultSelected: true,
  }));

  // RFC 7946 GeoJSON is WGS84 by specification; detect if projected coordinates were mistakenly embedded
  const auto = detectDamascusCrs(crsSamples);
  const allLookGeographic =
    crsSamples.length > 0 &&
    crsSamples.every((pt) => Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90);
  const detectedCrs =
    auto.crs !== "local"
      ? auto
      : allLookGeographic
        ? { crs: "EPSG:4326" as const, confidence: "high" as const }
        : auto;

  return {
    format: "geojson",
    fileName,
    layers,
    features,
    textEntities: [],
    detectedCrs,
    currentCrs: detectedCrs.crs,
    outOfRegionCount: 0,
    warnings,
  };
}
