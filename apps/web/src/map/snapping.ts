import {
  fromWgs84,
  geodesicDestination,
  geodesicDistance,
  toWgs84,
  type CoordPair,
  type Geometry,
} from "@damascus/shared";
import type { Feature, FeatureCollection, Point, Position } from "geojson";

export type SnapTargetKind = "vertex" | "midpoint" | "edge" | "ortho";

export interface SnapConfig {
  enabled: boolean;
  tolerancePx: number;
  vertices: boolean;
  midpoints: boolean;
  edges: boolean;
  basemapBuildings: boolean;
}

export const DEFAULT_SNAP_CONFIG: SnapConfig = {
  enabled: true,
  tolerancePx: 12,
  vertices: true,
  midpoints: true,
  edges: true,
  basemapBuildings: true,
};

export interface OrthoConfig {
  enabled: boolean;
  stepDeg: 45 | 90;
}

export const DEFAULT_ORTHO_CONFIG: OrthoConfig = {
  enabled: false,
  stepDeg: 90,
};

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface SnapCandidate {
  id?: string;
  source?: "layer" | "basemap";
  geometry: Geometry | GeoJSON.Geometry;
}

export interface SnapOptions {
  project: (lng: number, lat: number) => ScreenPoint;
  unproject: (x: number, y: number) => { lng: number; lat: number };
  tolerancePx?: number;
  targets?: {
    vertex?: boolean;
    midpoint?: boolean;
    edge?: boolean;
  };
  excludeFeatureId?: string;
}

export interface SnapResult {
  lngLat: CoordPair;
  kind: SnapTargetKind;
  distancePx: number;
  source?: "layer" | "basemap";
  featureId?: string;
}

export interface OrthoResult {
  snappedLngLat: CoordPair;
  guideLine: [Position, Position];
  angleDeg: number;
  relativeAngleDeg: number | null;
  distanceM: number;
}

export interface LiveEdgeLabelProperties {
  kind: "edge" | "angle";
  label: string;
  meters?: number;
  angleDeg?: number;
  index: number;
}

interface ExtractedPrimitives {
  vertices: Array<{ coord: CoordPair; source?: "layer" | "basemap"; featureId?: string }>;
  segments: Array<{
    a: CoordPair;
    b: CoordPair;
    source?: "layer" | "basemap";
    featureId?: string;
  }>;
}

function toValidPair(pos: Position | undefined): CoordPair | null {
  if (!pos || pos.length < 2) return null;
  const lng = pos[0];
  const lat = pos[1];
  if (
    typeof lng !== "number" ||
    typeof lat !== "number" ||
    !Number.isFinite(lng) ||
    !Number.isFinite(lat) ||
    lng < -180 ||
    lng > 180 ||
    lat < -90 ||
    lat > 90
  ) {
    return null;
  }
  return [lng, lat];
}

function samePair(a: CoordPair, b: CoordPair): boolean {
  return Math.abs(a[0] - b[0]) < 1e-11 && Math.abs(a[1] - b[1]) < 1e-11;
}

function extractLine(
  positions: Position[],
  closed: boolean,
  out: ExtractedPrimitives,
  source?: "layer" | "basemap",
  featureId?: string,
) {
  const pts: CoordPair[] = [];
  for (const pos of positions) {
    const pair = toValidPair(pos);
    if (!pair) continue;
    if (pts.length > 0 && samePair(pts[pts.length - 1]!, pair)) continue;
    pts.push(pair);
  }
  if (closed && pts.length >= 2 && samePair(pts[0]!, pts[pts.length - 1]!)) {
    pts.pop();
  }
  for (const pt of pts) {
    out.vertices.push({ coord: pt, source, featureId });
  }
  const edgeCount = closed ? pts.length : Math.max(0, pts.length - 1);
  if (closed && pts.length < 2) return;
  for (let i = 0; i < edgeCount; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    if (!samePair(a, b)) {
      out.segments.push({ a, b, source, featureId });
    }
  }
}

function extractGeometry(
  geometry: Geometry | GeoJSON.Geometry,
  out: ExtractedPrimitives,
  source?: "layer" | "basemap",
  featureId?: string,
) {
  switch (geometry.type) {
    case "Point": {
      const pair = toValidPair(geometry.coordinates);
      if (pair) out.vertices.push({ coord: pair, source, featureId });
      break;
    }
    case "MultiPoint": {
      for (const pos of geometry.coordinates) {
        const pair = toValidPair(pos);
        if (pair) out.vertices.push({ coord: pair, source, featureId });
      }
      break;
    }
    case "LineString":
      extractLine(geometry.coordinates, false, out, source, featureId);
      break;
    case "MultiLineString":
      for (const line of geometry.coordinates) {
        extractLine(line, false, out, source, featureId);
      }
      break;
    case "Polygon":
      for (const ring of geometry.coordinates) {
        extractLine(ring, true, out, source, featureId);
      }
      break;
    case "MultiPolygon":
      for (const poly of geometry.coordinates) {
        for (const ring of poly) {
          extractLine(ring, true, out, source, featureId);
        }
      }
      break;
    case "GeometryCollection":
      for (const child of geometry.geometries) {
        extractGeometry(child, out, source, featureId);
      }
      break;
  }
}

function distPx(a: ScreenPoint, b: ScreenPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Finds the highest-priority snap target within pixel tolerance of the cursor.
 * Priority order: vertex > midpoint > edge.
 */
export function findBestSnap(
  cursorLngLat: CoordPair,
  candidates: SnapCandidate[],
  opts: SnapOptions,
): SnapResult | null {
  const tolerancePx = opts.tolerancePx ?? DEFAULT_SNAP_CONFIG.tolerancePx;
  if (!Number.isFinite(tolerancePx) || tolerancePx <= 0 || candidates.length === 0) {
    return null;
  }

  const allowVertex = opts.targets?.vertex ?? true;
  const allowMidpoint = opts.targets?.midpoint ?? true;
  const allowEdge = opts.targets?.edge ?? true;
  if (!allowVertex && !allowMidpoint && !allowEdge) return null;

  const primitives: ExtractedPrimitives = { vertices: [], segments: [] };
  for (const candidate of candidates) {
    if (opts.excludeFeatureId && candidate.id && candidate.id === opts.excludeFeatureId) {
      continue;
    }
    extractGeometry(candidate.geometry, primitives, candidate.source, candidate.id);
  }

  const cursorPx = opts.project(cursorLngLat[0], cursorLngLat[1]);

  let bestVertex: SnapResult | null = null;
  if (allowVertex) {
    for (const v of primitives.vertices) {
      const vp = opts.project(v.coord[0], v.coord[1]);
      const d = distPx(cursorPx, vp);
      if (d <= tolerancePx && (!bestVertex || d < bestVertex.distancePx)) {
        bestVertex = {
          lngLat: v.coord,
          kind: "vertex",
          distancePx: d,
          source: v.source,
          featureId: v.featureId,
        };
      }
    }
    if (bestVertex) return bestVertex;
  }

  let bestMidpoint: SnapResult | null = null;
  let bestEdge: SnapResult | null = null;

  if (allowMidpoint || allowEdge) {
    for (const seg of primitives.segments) {
      const pa = opts.project(seg.a[0], seg.a[1]);
      const pb = opts.project(seg.b[0], seg.b[1]);

      if (allowMidpoint) {
        const aUtm = fromWgs84(seg.a, "EPSG:32637");
        const bUtm = fromWgs84(seg.b, "EPSG:32637");
        const mid = toWgs84([(aUtm[0] + bUtm[0]) / 2, (aUtm[1] + bUtm[1]) / 2], "EPSG:32637");
        const pm = opts.project(mid[0], mid[1]);
        const d = distPx(cursorPx, pm);
        if (d <= tolerancePx && (!bestMidpoint || d < bestMidpoint.distancePx)) {
          bestMidpoint = {
            lngLat: mid,
            kind: "midpoint",
            distancePx: d,
            source: seg.source,
            featureId: seg.featureId,
          };
        }
      }

      if (allowEdge) {
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const lenSq = dx * dx + dy * dy;
        if (lenSq < 1e-6) continue;
        const rawT = ((cursorPx.x - pa.x) * dx + (cursorPx.y - pa.y) * dy) / lenSq;
        const t = Math.max(0, Math.min(1, rawT));
        const projPx = { x: pa.x + t * dx, y: pa.y + t * dy };
        const d = distPx(cursorPx, projPx);
        if (d <= tolerancePx && (!bestEdge || d < bestEdge.distancePx)) {
          // Interpolate in UTM 37N so the snapped coordinate stays strictly collinear on ground.
          const aUtm = fromWgs84(seg.a, "EPSG:32637");
          const bUtm = fromWgs84(seg.b, "EPSG:32637");
          const snapped = toWgs84(
            [aUtm[0] + t * (bUtm[0] - aUtm[0]), aUtm[1] + t * (bUtm[1] - aUtm[1])],
            "EPSG:32637",
          );
          bestEdge = {
            lngLat: snapped,
            kind: "edge",
            distancePx: d,
            source: seg.source,
            featureId: seg.featureId,
          };
        }
      }
    }
  }

  return bestMidpoint ?? bestEdge;
}

function normalizeBearing(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function signedAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  let diff = normalizeBearing(toDeg - fromDeg);
  if (diff > 180) diff -= 360;
  return diff;
}

/**
 * Constrains a cursor position from an anchor point along 90° or 45° azimuth steps,
 * either relative to the previous edge bearing (perpendicular / parallel / 45°) or compass North.
 */
export function applyOrthoConstraint(
  anchorLngLat: CoordPair,
  cursorLngLat: CoordPair,
  prevEdgeBearingDeg?: number,
  stepDeg: 45 | 90 = 90,
): OrthoResult {
  const { meters, bearingDeg } = geodesicDistance(anchorLngLat, cursorLngLat);
  const hasPrev = typeof prevEdgeBearingDeg === "number" && Number.isFinite(prevEdgeBearingDeg);
  const baseBearing = hasPrev ? normalizeBearing(prevEdgeBearingDeg) : 0;

  if (!Number.isFinite(meters) || meters < 1e-4) {
    return {
      snappedLngLat: anchorLngLat,
      guideLine: [anchorLngLat, anchorLngLat],
      angleDeg: baseBearing,
      relativeAngleDeg: hasPrev ? 0 : null,
      distanceM: 0,
    };
  }

  const rel = normalizeBearing(bearingDeg - baseBearing);
  const snappedRel = normalizeBearing(Math.round(rel / stepDeg) * stepDeg);
  const snappedBearing = normalizeBearing(baseBearing + snappedRel);

  const deltaDeg = signedAngleDeltaDeg(snappedBearing, bearingDeg);
  const projectedMeters = Math.max(0, meters * Math.cos((deltaDeg * Math.PI) / 180));
  const snappedLngLat =
    projectedMeters > 1e-4
      ? geodesicDestination(anchorLngLat, projectedMeters, snappedBearing)
      : anchorLngLat;

  return {
    snappedLngLat,
    guideLine: [anchorLngLat, snappedLngLat],
    angleDeg: snappedBearing,
    relativeAngleDeg: hasPrev ? snappedRel : null,
    distanceM: projectedMeters,
  };
}

/**
 * Formats an ellipsoidal distance in metres using Western digits (`14.2 m` / `1.25 km`).
 */
export function formatEdgeLength(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return "0.0 m";
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${meters.toFixed(1)} m`;
}

function signedPolygonArea2D(pts: CoordPair[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

/**
 * Computes live per-edge ellipsoidal length labels and interior vertex angle labels
 * as a GeoJSON FeatureCollection for MapLibre symbol layers.
 */
export function buildLiveEdgeLabels(
  coords: Position[],
  closed: boolean,
): FeatureCollection<Point, LiveEdgeLabelProperties> {
  const pts: CoordPair[] = [];
  for (const pos of coords) {
    const pair = toValidPair(pos);
    if (!pair) continue;
    if (pts.length > 0 && samePair(pts[pts.length - 1]!, pair)) continue;
    pts.push(pair);
  }
  if (closed && pts.length >= 2 && samePair(pts[0]!, pts[pts.length - 1]!)) {
    pts.pop();
  }

  const features: Feature<Point, LiveEdgeLabelProperties>[] = [];
  if (pts.length < 2) {
    return { type: "FeatureCollection", features };
  }

  const edgeCount = closed ? (pts.length >= 3 ? pts.length : 1) : pts.length - 1;
  for (let i = 0; i < edgeCount; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const { meters, bearingDeg } = geodesicDistance(a, b);
    if (!Number.isFinite(meters) || meters < 0.05) continue;
    const midpoint = geodesicDestination(a, meters / 2, bearingDeg);
    features.push({
      type: "Feature",
      properties: {
        kind: "edge",
        label: formatEdgeLength(meters),
        meters,
        index: i,
      },
      geometry: {
        type: "Point",
        coordinates: midpoint,
      },
    });
  }

  if (pts.length >= 3) {
    const utmPts = pts.map((pt) => fromWgs84(pt, "EPSG:32637"));
    const isCcw = closed ? signedPolygonArea2D(utmPts) >= 0 : true;
    const startIdx = closed ? 0 : 1;
    const endIdx = closed ? pts.length : pts.length - 1;

    for (let i = startIdx; i < endIdx; i++) {
      const prev = utmPts[(i - 1 + pts.length) % pts.length]!;
      const curr = utmPts[i]!;
      const next = utmPts[(i + 1) % pts.length]!;

      const v1x = prev[0] - curr[0];
      const v1y = prev[1] - curr[1];
      const v2x = next[0] - curr[0];
      const v2y = next[1] - curr[1];
      const len1 = Math.hypot(v1x, v1y);
      const len2 = Math.hypot(v2x, v2y);
      if (len1 < 1e-4 || len2 < 1e-4) continue;

      let angleDeg: number;
      if (closed) {
        // Interior angle accounting for ring winding (CCW vs CW) so reflex angles are preserved.
        const cross = v1x * v2y - v1y * v2x;
        const dot = v1x * v2x + v1y * v2y;
        // For CCW ring, interior is to the left of (curr -> next), so turning from v2 to v1 is interior.
        let rad = isCcw ? Math.atan2(-cross, dot) : Math.atan2(cross, dot);
        if (rad < 0) rad += 2 * Math.PI;
        angleDeg = (rad * 180) / Math.PI;
      } else {
        const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (len1 * len2)));
        angleDeg = (Math.acos(cos) * 180) / Math.PI;
      }

      features.push({
        type: "Feature",
        properties: {
          kind: "angle",
          label: `${angleDeg.toFixed(1)}°`,
          angleDeg,
          index: i,
        },
        geometry: {
          type: "Point",
          coordinates: pts[i]!,
        },
      });
    }
  }

  return { type: "FeatureCollection", features };
}

/**
 * Extracts the anchor coordinate and previous edge bearing from an in-progress
 * TerraDraw geometry snapshot for applying Ortho constraints on the active segment.
 */
export function extractActiveDraftAnchor(
  snapshot: GeoJSON.Polygon | GeoJSON.LineString | null,
  currentCoordinate?: number,
): { anchor: CoordPair; prevBearingDeg?: number } | null {
  if (!snapshot) return null;
  const raw =
    snapshot.type === "Polygon" ? snapshot.coordinates[0] ?? [] : snapshot.coordinates;
  if (raw.length < 2) return null;

  // In TerraDraw polygon mode, coordinates are [v0, v1, ..., v_{k-1}, cursor, v0].
  // In linestring mode, coordinates are [v0, v1, ..., v_{k-1}, cursor].
  let pts: CoordPair[] = [];
  for (const pos of raw) {
    const pair = toValidPair(pos);
    if (pair) pts.push(pair);
  }
  if (snapshot.type === "Polygon" && pts.length >= 2 && samePair(pts[0]!, pts[pts.length - 1]!)) {
    pts = pts.slice(0, -1);
  }
  if (pts.length < 2) return null;

  // The moving coordinate is typically at index `currentCoordinate` (or the last element).
  const activeIdx =
    typeof currentCoordinate === "number" && currentCoordinate > 0 && currentCoordinate < pts.length
      ? currentCoordinate
      : pts.length - 1;
  const anchorIdx = activeIdx - 1;
  const anchor = pts[anchorIdx];
  if (!anchor) return null;

  if (anchorIdx >= 1) {
    const prev = pts[anchorIdx - 1]!;
    if (!samePair(prev, anchor)) {
      const { bearingDeg } = geodesicDistance(prev, anchor);
      return { anchor, prevBearingDeg: bearingDeg };
    }
  }
  return { anchor };
}
