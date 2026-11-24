import {
  formatDms,
  fromWgs84,
  toWgs84,
  type CoordPair,
  type DisplayCrs,
  type SupportedCrs,
} from "@damascus/shared";
import type { Feature, FeatureCollection, LineString, Point } from "geojson";

export type GridBounds = [west: number, south: number, east: number, north: number];

export interface CoordGridResult {
  collection: FeatureCollection<LineString | Point>;
  step: number;
  unit: "m" | "deg";
}

const DEGREE_STEPS = [
  1, 0.5, 0.25, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005, 0.0002, 0.0001,
] as const;

const METRIC_STEPS = [
  100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000, 500, 250, 100, 50, 25, 10, 5,
] as const;

const MAX_LINES_PER_AXIS = 24;
const PROJECTED_SAMPLES = 16;

function pickStep(span: number, candidates: readonly number[], targetLines = 6): number {
  const ideal = Math.max(span / targetLines, candidates[candidates.length - 1]!);
  for (let i = candidates.length - 1; i >= 0; i--) {
    if (candidates[i]! >= ideal) return candidates[i]!;
  }
  return candidates[0]!;
}

function decimalsForStep(step: number): number {
  if (step >= 1) return 0;
  return Math.min(5, Math.ceil(-Math.log10(step)));
}

function formatMetricTick(axis: "E" | "N" | "X" | "Y", value: number): string {
  const rounded = Math.round(value);
  return `${axis} ${rounded.toLocaleString("en-US")} m`;
}

function formatGeographicTick(value: number, axis: "lat" | "lon", crs: "EPSG:4326" | "WGS84_DMS", step: number): string {
  if (crs === "WGS84_DMS") {
    const precision = step < 0.001 ? 1 : 0;
    return formatDms(value, axis, precision);
  }
  const hemi = axis === "lat" ? (value < 0 ? "S" : "N") : value < 0 ? "W" : "E";
  return `${Math.abs(value).toFixed(decimalsForStep(step))}°${hemi}`;
}

function clampBounds(bounds: GridBounds): GridBounds | null {
  const [rawW, rawS, rawE, rawN] = bounds;
  if (![rawW, rawS, rawE, rawN].every(Number.isFinite)) return null;
  const west = Math.max(-180, Math.min(180, Math.min(rawW, rawE)));
  const east = Math.max(-180, Math.min(180, Math.max(rawW, rawE)));
  const south = Math.max(-85, Math.min(85, Math.min(rawS, rawN)));
  const north = Math.max(-85, Math.min(85, Math.max(rawS, rawN)));
  if (east - west <= 0 || north - south <= 0) return null;
  return [west, south, east, north];
}

function buildGeographicGrid(
  bounds: GridBounds,
  crs: "EPSG:4326" | "WGS84_DMS",
): CoordGridResult {
  const [west, south, east, north] = bounds;
  const span = Math.max(east - west, north - south);
  let step = pickStep(span, DEGREE_STEPS, 6);
  // Guarantee we stay below MAX_LINES_PER_AXIS even on extreme aspect ratios.
  while (span / step > MAX_LINES_PER_AXIS) {
    const nextIdx = DEGREE_STEPS.findIndex((s) => s === step) - 1;
    if (nextIdx < 0) break;
    step = DEGREE_STEPS[nextIdx]!;
  }

  const features: Feature<LineString | Point>[] = [];
  const startLon = Math.ceil(west / step) * step;
  const startLat = Math.ceil(south / step) * step;
  const labelLat = north - (north - south) * 0.06;
  const labelLon = west + (east - west) * 0.06;

  for (let lon = startLon, n = 0; lon <= east + step * 1e-6 && n < MAX_LINES_PER_AXIS; lon += step, n++) {
    const cleanLon = Number(lon.toFixed(7));
    const label = formatGeographicTick(cleanLon, "lon", crs, step);
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [cleanLon, south],
          [cleanLon, north],
        ],
      },
      properties: { axis: "x", label },
    });
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [cleanLon, labelLat] },
      properties: { axis: "x", label },
    });
  }

  for (let lat = startLat, n = 0; lat <= north + step * 1e-6 && n < MAX_LINES_PER_AXIS; lat += step, n++) {
    const cleanLat = Number(lat.toFixed(7));
    const label = formatGeographicTick(cleanLat, "lat", crs, step);
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [west, cleanLat],
          [east, cleanLat],
        ],
      },
      properties: { axis: "y", label },
    });
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [labelLon, cleanLat] },
      properties: { axis: "y", label },
    });
  }

  return {
    collection: { type: "FeatureCollection", features },
    step,
    unit: "deg",
  };
}

function buildProjectedGrid(
  bounds: GridBounds,
  crs: Exclude<SupportedCrs, "EPSG:4326">,
): CoordGridResult {
  const [west, south, east, north] = bounds;
  const midLon = (west + east) / 2;
  const midLat = (south + north) / 2;
  const sampleWgs: CoordPair[] = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [midLon, south],
    [midLon, north],
    [west, midLat],
    [east, midLat],
  ];

  const projected = sampleWgs.map((pt) => fromWgs84(pt, crs));
  const minX = Math.min(...projected.map((p) => p[0]));
  const maxX = Math.max(...projected.map((p) => p[0]));
  const minY = Math.min(...projected.map((p) => p[1]));
  const maxY = Math.max(...projected.map((p) => p[1]));

  const span = Math.max(maxX - minX, maxY - minY);
  let step = pickStep(span, METRIC_STEPS, 6);
  while (span / step > MAX_LINES_PER_AXIS) {
    const nextIdx = METRIC_STEPS.findIndex((s) => s === step) - 1;
    if (nextIdx < 0) break;
    step = METRIC_STEPS[nextIdx]!;
  }

  const xAxis = crs === "EPSG:32637" ? "E" : "X";
  const yAxis = crs === "EPSG:32637" ? "N" : "Y";
  const features: Feature<LineString | Point>[] = [];

  const startX = Math.ceil(minX / step) * step;
  const startY = Math.ceil(minY / step) * step;
  const labelY = maxY - (maxY - minY) * 0.08;
  const labelX = minX + (maxX - minX) * 0.08;

  for (let x = startX, n = 0; x <= maxX + 1e-3 && n < MAX_LINES_PER_AXIS; x += step, n++) {
    const coords: CoordPair[] = [];
    for (let i = 0; i <= PROJECTED_SAMPLES; i++) {
      const y = minY + ((maxY - minY) * i) / PROJECTED_SAMPLES;
      try {
        coords.push(toWgs84([x, y], crs));
      } catch {
        // Ignore out-of-domain sample points.
      }
    }
    if (coords.length < 2) continue;
    const label = formatMetricTick(xAxis, x);
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: coords },
      properties: { axis: "x", label },
    });
    try {
      const labelPt = toWgs84([x, labelY], crs);
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: labelPt },
        properties: { axis: "x", label },
      });
    } catch {
      // Skip label if projection fails.
    }
  }

  for (let y = startY, n = 0; y <= maxY + 1e-3 && n < MAX_LINES_PER_AXIS; y += step, n++) {
    const coords: CoordPair[] = [];
    for (let i = 0; i <= PROJECTED_SAMPLES; i++) {
      const x = minX + ((maxX - minX) * i) / PROJECTED_SAMPLES;
      try {
        coords.push(toWgs84([x, y], crs));
      } catch {
        // Ignore out-of-domain sample points.
      }
    }
    if (coords.length < 2) continue;
    const label = formatMetricTick(yAxis, y);
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: coords },
      properties: { axis: "y", label },
    });
    try {
      const labelPt = toWgs84([labelX, y], crs);
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: labelPt },
        properties: { axis: "y", label },
      });
    } catch {
      // Skip label if projection fails.
    }
  }

  return {
    collection: { type: "FeatureCollection", features },
    step,
    unit: "m",
  };
}

/**
 * Generates an auto-stepped coordinate grid overlay (metric grid in projected CRS or lat/lng
 * graticule in WGS84) for the visible viewport bounds.
 */
export function buildCoordGrid(bounds: GridBounds, crs: DisplayCrs): CoordGridResult {
  const safe = clampBounds(bounds);
  if (!safe) {
    return {
      collection: { type: "FeatureCollection", features: [] },
      step: 0,
      unit: crs === "EPSG:4326" || crs === "WGS84_DMS" ? "deg" : "m",
    };
  }
  if (crs === "EPSG:4326" || crs === "WGS84_DMS") {
    return buildGeographicGrid(safe, crs);
  }
  return buildProjectedGrid(safe, crs);
}
