import area from "@turf/area";
import length from "@turf/length";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import {
  geometrySchema,
  featureInputSchema,
  layerInputSchema,
  type Geometry,
  type MapData,
} from "@damascus/shared";
import type {
  FeatureCollection,
  Polygon,
  MultiPolygon,
  Geometry as GeoJSONGeometry,
} from "geojson";

export function normalizeDrawing(geometry: GeoJSONGeometry | undefined) {
  if (geometry?.type !== "Polygon") return geometry;
  // Terra Draw freehand starts with repeated placeholder vertices. Remove only
  // adjacent duplicates; non-adjacent repeats/intersections must still fail validation.
  return {
    ...geometry,
    coordinates: geometry.coordinates.map((ring) =>
      ring.filter(
        (point, index) =>
          index === 0 || point[0] !== ring[index - 1]![0] || point[1] !== ring[index - 1]![1],
      ),
    ),
  };
}

export const SYRIA_BOUNDS: [[number, number], [number, number]] = [
  [35.6, 32.3],
  [42.42, 37.36],
];
let country: Promise<FeatureCollection<Polygon | MultiPolygon>> | undefined;
export function countryBoundary() {
  return (country ??= fetch("/data/syria-ADM0.geojson", { signal: AbortSignal.timeout(15000) })
    .then(async (response) => {
      if (!response.ok) throw new Error("boundary_failed");
      // Bundled, versioned dataset, validated in boundary.test.mjs before delivery.
      return (await response.json()) as FeatureCollection<Polygon | MultiPolygon>;
    })
    .catch(() => {
      country = undefined;
      throw new Error("boundary_failed");
    }));
}
export function vertices(geometry: Geometry): [number, number][] {
  return geometry.type === "Point"
    ? [geometry.coordinates]
    : geometry.type === "LineString"
      ? geometry.coordinates
      : geometry.coordinates[0]!;
}
export async function requireSyria(geometry: Geometry) {
  const boundary = await countryBoundary();
  const points = vertices(geometry);
  if (
    !points.every((point) =>
      boundary.features.some((feature) => booleanPointInPolygon(point, feature)),
    )
  )
    throw new Error("outside_syria");
}
export function measurement(geometry: Geometry) {
  if (geometry.type === "Point") return { area: 0, length: 0 };
  const line =
    geometry.type === "Polygon"
      ? { type: "LineString" as const, coordinates: geometry.coordinates[0]! }
      : geometry;
  return {
    area: geometry.type === "Polygon" ? area(geometry) : 0,
    length:
      length({ type: "Feature", properties: {}, geometry: line }, { units: "kilometers" }) * 1000,
  };
}
export function exportGeoJSON(data: MapData) {
  return {
    type: "FeatureCollection",
    "gis:layers": data.layers.map((layer) => ({ name: layer.name, color: layer.color })),
    features: data.features.map((feature) => ({
      type: "Feature",
      id: feature.id,
      geometry: feature.geometry,
      properties: feature.properties,
      "gis:layer": {
        name: data.layers.find((layer) => layer.id === feature.layerId)?.name ?? "",
        color: data.layers.find((layer) => layer.id === feature.layerId)?.color ?? "#27645a",
      },
    })),
  };
}
export async function parseImport(
  text: string,
  base: MapData,
  fallbackName: string,
): Promise<MapData> {
  if (new Blob([text]).size > 2_000_000) throw new Error("payload_too_large");
  const input: unknown = JSON.parse(text);
  if (
    !input ||
    typeof input !== "object" ||
    !("type" in input) ||
    input.type !== "FeatureCollection" ||
    !("features" in input) ||
    !Array.isArray(input.features) ||
    input.features.length + base.features.length > 1000
  )
    throw new Error("invalid_backup");
  const next = structuredClone(base);
  const now = new Date().toISOString();
  if ("gis:layers" in input) {
    if (!Array.isArray(input["gis:layers"]) || input["gis:layers"].length > 100)
      throw new Error("invalid_backup");
    for (const entry of input["gis:layers"]) {
      if (!entry || typeof entry !== "object") throw new Error("invalid_backup");
      const clean = layerInputSchema.parse({ name: entry.name, color: entry.color, version: 0 });
      if (!next.layers.some((layer) => layer.name === clean.name && layer.color === clean.color))
        next.layers.push({ ...clean, id: crypto.randomUUID(), version: 1, updatedAt: now });
      if (next.layers.length > 100) throw new Error("map_limit");
    }
  }
  let totalVertices = 0;
  // Validate every feature before producing an atomic, reviewable import.
  for (const item of input.features) {
    if (!item || typeof item !== "object" || item.type !== "Feature")
      throw new Error("invalid_backup");
    const geometry = geometrySchema.parse(item.geometry);
    totalVertices += vertices(geometry).length;
    if (totalVertices > 20000) throw new Error("map_limit");
    await requireSyria(geometry);
    const props = item.properties ?? {};
    const metadata = item["gis:layer"];
    const layerName =
      metadata && typeof metadata.name === "string"
        ? metadata.name
        : typeof props._gis_layer_name === "string"
          ? props._gis_layer_name
          : fallbackName;
    const color =
      metadata && typeof metadata.color === "string" && /^#[0-9a-fA-F]{6}$/.test(metadata.color)
        ? metadata.color
        : "#27645a";
    let layer = next.layers.find((l) => l.name === layerName && l.color === color);
    if (!layer) {
      if (next.layers.length >= 100 || !layerName.trim() || layerName.length > 100)
        throw new Error("map_limit");
      layer = { id: crypto.randomUUID(), name: layerName, color, version: 1, updatedAt: now };
      next.layers.push(layer);
    }
    const clean = featureInputSchema.parse({
      layerId: layer.id,
      geometry,
      properties: props,
      version: 1,
    });
    next.features.push({ ...clean, id: crypto.randomUUID(), updatedAt: now });
    if (next.features.length % 20 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return next;
}
export function downloadFile(filename: string, content: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
