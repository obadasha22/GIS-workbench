import area from "@turf/area";
import length from "@turf/length";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import {
  geometryPositions,
  geometrySchema,
  featureInputSchema,
  layerInputSchema,
  UNION_BBOX,
  type Geometry,
  type MapData,
} from "@damascus/shared";
import type {
  FeatureCollection,
  LineString,
  MultiLineString,
  Point,
  Polygon,
  MultiPolygon,
  Position,
  Geometry as GeoJSONGeometry,
} from "geojson";

/** A rejected import. The message is the translation key under `map.errors`; `values` fill it. */
export class ImportError extends Error {
  constructor(
    code: string,
    readonly values: Record<string, number> = {},
  ) {
    super(code);
  }
}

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

/** Bounding box [west, south, east, north] of the Damascus + Rif Dimashq union (COD-AB). */
export const REGION_BBOX: [number, number, number, number] = UNION_BBOX;
/** Damascus with the Ghouta and the western suburbs: the view the map opens on. */
export const START_BBOX: [number, number, number, number] = [36.1, 33.38, 36.55, 33.65];
export type Governorate = {
  adm1_pcode: string;
  adm1_name: string;
  adm1_name1: string;
  center_lat: number;
  center_lon: number;
};
type Boundary<P = Record<string, unknown>> = FeatureCollection<Polygon | MultiPolygon, P>;
function bundled<T>(path: string) {
  let data: Promise<T> | undefined;
  return () =>
    (data ??= fetch(path, { signal: AbortSignal.timeout(15000) })
      .then(async (response) => {
        if (!response.ok) throw new Error("boundary_failed");
        // Bundled, versioned COD-AB data (docs/BOUNDARIES.md), checked in spatial.test.ts.
        return (await response.json()) as T;
      })
      .catch(() => {
        data = undefined;
        throw new Error("boundary_failed");
      }));
}
export const regionBoundary = bundled<Boundary>("/data/damascus-rif-union.geojson");
export const governorates = bundled<Boundary<Governorate>>("/data/damascus-rif-adm1.geojson");
export function vertices(geometry: Geometry): [number, number][] {
  return geometryPositions(geometry);
}
/** Every vertex must lie inside the union; the boundary itself counts as inside. */
export async function requireRegion(geometry: Geometry) {
  const boundary = await regionBoundary();
  const points = vertices(geometry);
  if (
    !points.every((point) =>
      boundary.features.some((feature) => booleanPointInPolygon(point, feature)),
    )
  )
    throw new Error("outside_region");
}
/** Label points at the source's own centre coordinates, named in both languages. */
export function governorateLabels(collection: Boundary<Governorate>): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: collection.features.map(({ properties }) => ({
      type: "Feature",
      properties: {
        pcode: properties.adm1_pcode,
        name: properties.adm1_name1,
        "name:ar": properties.adm1_name1,
        "name:en": properties.adm1_name,
      },
      geometry: { type: "Point", coordinates: [properties.center_lon, properties.center_lat] },
    })),
  };
}
/** Opaque cover for everything outside the region: the world minus the union. */
export function outsideMask(region: Boundary): FeatureCollection<Polygon> {
  const polygons = region.features.flatMap((feature) =>
    feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates,
  );
  const world: Position[] = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  const polygon = (coordinates: Position[][]) => ({
    type: "Feature" as const,
    properties: {},
    geometry: { type: "Polygon" as const, coordinates },
  });
  return {
    type: "FeatureCollection",
    features: [
      polygon([world, ...polygons.map((rings) => rings[0]!)]),
      // Holes of the union are outside the region too.
      ...polygons.flatMap((rings) => rings.slice(1).map((hole) => polygon([hole]))),
    ],
  };
}
export type Padding = { top: number; right: number; bottom: number; left: number };
/**
 * Camera limits for a viewport of the given size: the lowest zoom fits the whole region inside
 * the padding (as fitBounds does), and the bounds are exactly that view. Portrait phones can
 * therefore still see the full width, while no view ever leaves the region and its margin.
 */
export function regionCamera(
  bbox: [number, number, number, number],
  width: number,
  height: number,
  padding: Padding,
) {
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  if (innerWidth <= 0 || innerHeight <= 0) return null;
  const x = (lon: number) => (lon + 180) / 360;
  const y = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  const lon = (mx: number) => mx * 360 - 180;
  const lat = (my: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI;
  const [west, south, east, north] = bbox;
  // World size in pixels at which the region exactly fits inside the padded viewport.
  const world = Math.min(innerWidth / (x(east) - x(west)), innerHeight / (y(south) - y(north)));
  // The region is centred in the padded area; the padding extends the view on each side.
  const cx = (x(west) + x(east)) / 2;
  const cy = (y(north) + y(south)) / 2;
  return {
    minZoom: Math.log2(world / 512),
    maxBounds: [
      [
        lon(cx - (innerWidth / 2 + padding.left) / world),
        lat(cy + (innerHeight / 2 + padding.bottom) / world),
      ],
      [
        lon(cx + (innerWidth / 2 + padding.right) / world),
        lat(cy - (innerHeight / 2 + padding.top) / world),
      ],
    ] as [[number, number], [number, number]],
  };
}
function ringPerimeterMeters(rings: Position[][]): number {
  return rings.reduce(
    (sum, ring) =>
      sum +
      length(
        { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring } },
        { units: "kilometers" },
      ) *
        1000,
    0,
  );
}

/**
 * Length in metres (a line's length, a polygon's perimeter) and area in square metres. Also
 * takes shapes still being drawn, which may have too few vertices to save.
 */
export function measurement(
  geometry: Point | LineString | Polygon | MultiLineString | MultiPolygon,
) {
  if (geometry.type === "Point") return { area: 0, length: 0 };
  if (geometry.type === "Polygon") {
    return {
      area: area(geometry),
      length: ringPerimeterMeters(geometry.coordinates),
    };
  }
  if (geometry.type === "MultiPolygon") {
    return {
      area: area(geometry),
      length: geometry.coordinates.reduce((sum, rings) => sum + ringPerimeterMeters(rings), 0),
    };
  }
  return {
    area: 0,
    length:
      length({ type: "Feature", properties: {}, geometry }, { units: "kilometers" }) * 1000,
  };
}
// The printed map fits 180 × 150 mm: inside A4 and Letter pages in either orientation, with
// room left for the printed header and the scale bar. CSS pixels are 1/96 inch.
const printedMap = { width: (180 * 96) / 25.4, height: (150 * 96) / 25.4 };

/**
 * The print of a map `width` × `height` CSS pixels across, at `metresPerPixel` on screen: how
 * much it is scaled to fit the page (`zoom`), and a scale bar for the print, a round distance
 * in metres whose bar is at most `longest` printed pixels.
 */
export function printScale(width: number, height: number, metresPerPixel: number, longest = 120) {
  const zoom = Math.min(printedMap.width / width, printedMap.height / height);
  const printed = metresPerPixel / zoom;
  const most = longest * printed;
  const power = 10 ** Math.floor(Math.log10(most));
  const metres = [5, 2, 1].map((step) => step * power).find((distance) => distance <= most)!;
  return { zoom, metres, bar: metres / printed };
}

/** Ground metres per CSS pixel at a latitude and zoom, for MapLibre's 512-pixel tiles. */
export function metresPerPixel(latitude: number, zoom: number) {
  return (40075016.686 * Math.cos((latitude * Math.PI) / 180)) / (512 * 2 ** zoom);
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
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new ImportError("import_format");
  }
  if (
    !input ||
    typeof input !== "object" ||
    !("type" in input) ||
    input.type !== "FeatureCollection" ||
    !("features" in input) ||
    !Array.isArray(input.features)
  )
    throw new ImportError("import_format");
  if (input.features.length + base.features.length > 1000)
    throw new ImportError("import_count", {
      count: input.features.length,
      existing: base.features.length,
    });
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
  for (const [index, item] of input.features.entries()) {
    const feature = index + 1;
    if (!item || typeof item !== "object" || item.type !== "Feature")
      throw new ImportError("import_format");
    const parsed = geometrySchema.safeParse(item.geometry);
    if (!parsed.success) throw new ImportError("import_geometry", { feature });
    const geometry = parsed.data;
    totalVertices += vertices(geometry).length;
    if (totalVertices > 20000) throw new Error("map_limit");
    await requireRegion(geometry).catch((error: unknown) => {
      throw error instanceof Error && error.message === "outside_region"
        ? new ImportError("import_outside", { feature })
        : error;
    });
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
      layer = {
        id: crypto.randomUUID(),
        name: layerName,
        color,
        kind: "general",
        published: false,
        version: 1,
        updatedAt: now,
      };
      next.layers.push(layer);
    }
    const clean = featureInputSchema.safeParse({
      layerId: layer.id,
      geometry,
      properties: props,
      version: 1,
    });
    // The layer and geometry are already valid, so what fails here is the attributes.
    if (!clean.success) throw new ImportError("import_properties", { feature });
    next.features.push({ ...clean.data, id: crypto.randomUUID(), updatedAt: now });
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
