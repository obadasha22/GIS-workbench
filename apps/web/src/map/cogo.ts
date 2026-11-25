import {
  fromWgs84,
  geodesicDestination,
  geodesicDistance,
  geodesicPolygonArea,
  toWgs84,
  type CoordPair,
  type Geometry,
  type SupportedCrs,
} from "@damascus/shared";
import type { Position } from "geojson";

export type CogoLineString = Extract<Geometry, { type: "LineString" }>;
export type CogoPolygon = Extract<Geometry, { type: "Polygon" }>;

export const COGO_CRS_LIST: readonly SupportedCrs[] = [
  "EPSG:4326",
  "EPSG:32637",
  "EPSG:22780",
  "EPSG:22770",
] as const;

export interface TraverseLeg {
  distanceMeters: number;
  bearingDeg: number;
}

export interface VertexTableRow {
  index: number;
  x: string;
  y: string;
}

export interface VertexTableRowInput {
  x: string | number;
  y: string | number;
}

export interface OrientedDimensions {
  widthMeters: number;
  heightMeters: number;
  rotationDeg: number;
}

function assertFinitePair(coord: CoordPair, label: string): void {
  if (
    !Array.isArray(coord) ||
    coord.length < 2 ||
    !Number.isFinite(coord[0]) ||
    !Number.isFinite(coord[1]) ||
    coord[0] < -180 ||
    coord[0] > 180 ||
    coord[1] < -90 ||
    coord[1] > 90
  ) {
    throw new Error(`invalid_${label}`);
  }
}

function closeRing(ring: CoordPair[]): CoordPair[] {
  if (ring.length === 0) return [];
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  if (Math.abs(first[0] - last[0]) < 1e-12 && Math.abs(first[1] - last[1]) < 1e-12) {
    return [...ring.slice(0, -1), [first[0], first[1]]];
  }
  return [...ring, [first[0], first[1]]];
}

function openRing(ring: Position[]): CoordPair[] {
  const pts: CoordPair[] = [];
  for (const pos of ring) {
    if (
      typeof pos[0] === "number" &&
      typeof pos[1] === "number" &&
      Number.isFinite(pos[0]) &&
      Number.isFinite(pos[1])
    ) {
      pts.push([pos[0], pos[1]]);
    }
  }
  if (pts.length >= 2) {
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    if (Math.abs(first[0] - last[0]) < 1e-12 && Math.abs(first[1] - last[1]) < 1e-12) {
      pts.pop();
    }
  }
  return pts;
}

/**
 * Computes the exact WGS84 Karney destination coordinate from a start point,
 * distance in metres, and clockwise azimuth bearing from true North in degrees.
 */
export function stepByDistanceBearing(
  startLngLat: CoordPair,
  distanceMeters: number,
  bearingDeg: number,
): CoordPair {
  assertFinitePair(startLngLat, "start");
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
    throw new Error("invalid_distance");
  }
  if (!Number.isFinite(bearingDeg)) {
    throw new Error("invalid_bearing");
  }
  if (distanceMeters === 0) {
    return [startLngLat[0], startLngLat[1]];
  }
  return geodesicDestination(startLngLat, distanceMeters, bearingDeg);
}

/**
 * Constructs a LineString or closed Polygon from a start point and sequential distance+bearing legs.
 */
export function buildTraverse(
  startLngLat: CoordPair,
  legs: TraverseLeg[],
  closeAsPolygon: boolean,
): CogoLineString | CogoPolygon {
  assertFinitePair(startLngLat, "start");
  const points: CoordPair[] = [[startLngLat[0], startLngLat[1]]];
  let current: CoordPair = [startLngLat[0], startLngLat[1]];
  for (const leg of legs) {
    if (!Number.isFinite(leg.distanceMeters) || leg.distanceMeters <= 0) continue;
    if (!Number.isFinite(leg.bearingDeg)) continue;
    current = stepByDistanceBearing(current, leg.distanceMeters, leg.bearingDeg);
    points.push(current);
  }
  if (closeAsPolygon && points.length >= 3) {
    return {
      type: "Polygon",
      coordinates: [closeRing(points)],
    };
  }
  return {
    type: "LineString",
    coordinates: points,
  };
}

/**
 * Builds an exact metric rectangle as a closed GeoJSON Polygon using WGS84 Karney geodesics.
 * `rotationDeg` is clockwise rotation from North/East axes.
 */
export function buildExactRectangle(
  centerOrCornerLngLat: CoordPair,
  widthMeters: number,
  heightMeters: number,
  rotationDeg = 0,
  anchor: "center" | "corner" = "center",
): CogoPolygon {
  assertFinitePair(centerOrCornerLngLat, "anchor");
  if (!Number.isFinite(widthMeters) || widthMeters <= 0) {
    throw new Error("invalid_width");
  }
  if (!Number.isFinite(heightMeters) || heightMeters <= 0) {
    throw new Error("invalid_height");
  }
  const rot = Number.isFinite(rotationDeg) ? rotationDeg : 0;
  const widthAxisBearing = rot + 90;
  const heightAxisBearing = rot;

  let sw: CoordPair;
  if (anchor === "center") {
    const southMid = geodesicDestination(centerOrCornerLngLat, heightMeters / 2, rot + 180);
    sw = geodesicDestination(southMid, widthMeters / 2, rot + 270);
  } else {
    sw = [centerOrCornerLngLat[0], centerOrCornerLngLat[1]];
  }

  const se = geodesicDestination(sw, widthMeters, widthAxisBearing);
  const ne = geodesicDestination(se, heightMeters, heightAxisBearing);
  const nw = geodesicDestination(sw, heightMeters, heightAxisBearing);

  return {
    type: "Polygon",
    coordinates: [[sw, se, ne, nw, sw]],
  };
}

/**
 * Builds an exact metric circle approximation as a closed CCW GeoJSON Polygon.
 */
export function buildExactCircle(
  centerLngLat: CoordPair,
  radiusMeters: number,
  segments = 64,
): CogoPolygon {
  assertFinitePair(centerLngLat, "center");
  if (!Number.isFinite(radiusMeters) || radiusMeters <= 0) {
    throw new Error("invalid_radius");
  }
  const count = Math.max(8, Math.min(360, Math.round(segments)));
  const ring: CoordPair[] = [];
  for (let i = 0; i < count; i++) {
    // Counter-clockwise azimuth progression starting East (90° -> 0° -> 270° -> 180°).
    const bearing = ((90 - (i * 360) / count) % 360 + 360) % 360;
    ring.push(geodesicDestination(centerLngLat, radiusMeters, bearing));
  }
  ring.push([ring[0]![0], ring[0]![1]]);
  return {
    type: "Polygon",
    coordinates: [ring],
  };
}

function polygonCentroid2D(pts: CoordPair[]): CoordPair {
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const cross = a[0] * b[1] - b[0] * a[1];
    twiceArea += cross;
    cx += (a[0] + b[0]) * cross;
    cy += (a[1] + b[1]) * cross;
  }
  if (Math.abs(twiceArea) < 1e-9) {
    const sumX = pts.reduce((acc, p) => acc + p[0], 0);
    const sumY = pts.reduce((acc, p) => acc + p[1], 0);
    return [sumX / pts.length, sumY / pts.length];
  }
  return [cx / (3 * twiceArea), cy / (3 * twiceArea)];
}

/**
 * Proportionally scales a polygon's outer ring and any interior holes around its centroid
 * until its exact Karney ellipsoidal area matches `targetSqM` (within < 0.01%).
 */
export function resizePolygonToArea(
  polygon: GeoJSON.Polygon | CogoPolygon,
  targetSqM: number,
): CogoPolygon {
  if (!Number.isFinite(targetSqM) || targetSqM <= 0) {
    throw new Error("invalid_target_area");
  }
  const ringsOpen = polygon.coordinates.map(openRing);
  const outer = ringsOpen[0];
  if (!outer || outer.length < 3) {
    throw new Error("invalid_polygon");
  }

  const baseRingsClosed = ringsOpen.map(closeRing);
  const currentArea = geodesicPolygonArea(baseRingsClosed).areaSqM;
  if (!Number.isFinite(currentArea) || currentArea <= 0) {
    throw new Error("invalid_polygon");
  }

  const ringsUtm = ringsOpen.map((ring) => ring.map((pt) => fromWgs84(pt, "EPSG:32637")));
  const centroidUtm = polygonCentroid2D(ringsUtm[0]!);

  let scale = Math.sqrt(targetSqM / currentArea);
  let scaledRingsWgs: CoordPair[][] = baseRingsClosed;

  for (let iter = 0; iter < 3; iter++) {
    scaledRingsWgs = ringsUtm.map((ring) =>
      closeRing(
        ring.map(([x, y]) =>
          toWgs84(
            [centroidUtm[0] + (x - centroidUtm[0]) * scale, centroidUtm[1] + (y - centroidUtm[1]) * scale],
            "EPSG:32637",
          ),
        ),
      ),
    );
    const achievedArea = geodesicPolygonArea(scaledRingsWgs).areaSqM;
    if (!Number.isFinite(achievedArea) || achievedArea <= 0) break;
    const relErr = Math.abs(achievedArea - targetSqM) / targetSqM;
    if (relErr < 1e-6) break;
    scale *= Math.sqrt(targetSqM / achievedArea);
  }

  return {
    type: "Polygon",
    coordinates: scaledRingsWgs,
  };
}

interface ObbFrame {
  ux: number;
  uy: number;
  vx: number;
  vy: number;
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
  centerUtm: CoordPair;
}

function computeOrientedBoundingFrame(outerUtm: CoordPair[]): ObbFrame {
  let bestArea = Infinity;
  let bestAngle = 0;

  for (let i = 0; i < outerUtm.length; i++) {
    const a = outerUtm[i]!;
    const b = outerUtm[(i + 1) % outerUtm.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    if (Math.hypot(dx, dy) < 1e-6) continue;
    const angle = Math.atan2(dy, dx);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of outerUtm) {
      const u = p[0] * cos + p[1] * sin;
      const v = -p[0] * sin + p[1] * cos;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea) {
      bestArea = area;
      bestAngle = angle;
    }
  }

  // Canonicalize axes: pick u as the axis closest to East (+X) with ux >= 0, and v = (-uy, ux) pointing mostly North (+Y).
  let ux = Math.cos(bestAngle);
  let uy = Math.sin(bestAngle);
  if (Math.abs(uy) > Math.abs(ux)) {
    const tmpX = -uy;
    const tmpY = ux;
    ux = tmpX;
    uy = tmpY;
  }
  if (ux < 0) {
    ux = -ux;
    uy = -uy;
  }
  const vx = -uy;
  const vy = ux;

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of outerUtm) {
    const u = p[0] * ux + p[1] * uy;
    const v = p[0] * vx + p[1] * vy;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const centerUtm = polygonCentroid2D(outerUtm);
  return { ux, uy, vx, vy, minU, maxU, minV, maxV, centerUtm };
}

/**
 * Measures the oriented bounding width, height (in ground metres), and clockwise rotation of a polygon.
 */
export function measureOrientedDimensions(
  polygon: GeoJSON.Polygon | CogoPolygon,
): OrientedDimensions | null {
  const outer = openRing(polygon.coordinates[0] ?? []);
  if (outer.length < 3) return null;
  const outerUtm = outer.map((pt) => fromWgs84(pt, "EPSG:32637"));
  const frame = computeOrientedBoundingFrame(outerUtm);
  const midU = (frame.minU + frame.maxU) / 2;
  const midV = (frame.minV + frame.maxV) / 2;
  const wStart = toWgs84([frame.minU * frame.ux + midV * frame.vx, frame.minU * frame.uy + midV * frame.vy], "EPSG:32637");
  const wEnd = toWgs84([frame.maxU * frame.ux + midV * frame.vx, frame.maxU * frame.uy + midV * frame.vy], "EPSG:32637");
  const hStart = toWgs84([midU * frame.ux + frame.minV * frame.vx, midU * frame.uy + frame.minV * frame.vy], "EPSG:32637");
  const hEnd = toWgs84([midU * frame.ux + frame.maxV * frame.vx, midU * frame.uy + frame.maxV * frame.vy], "EPSG:32637");

  const widthMeters = geodesicDistance(wStart, wEnd).meters;
  const heightMeters = geodesicDistance(hStart, hEnd).meters;
  const rotationDeg = ((Math.atan2(-frame.uy, frame.ux) * 180) / Math.PI + 360) % 360;
  return { widthMeters, heightMeters, rotationDeg };
}

/**
 * Resizes a polygon along its oriented bounding axes around its centroid to match
 * exact `widthMeters` × `heightMeters` in ground metres.
 */
export function resizePolygonDimensions(
  polygon: GeoJSON.Polygon | CogoPolygon,
  widthMeters: number,
  heightMeters: number,
): CogoPolygon {
  if (!Number.isFinite(widthMeters) || widthMeters <= 0) {
    throw new Error("invalid_width");
  }
  if (!Number.isFinite(heightMeters) || heightMeters <= 0) {
    throw new Error("invalid_height");
  }
  const ringsOpen = polygon.coordinates.map(openRing);
  const outer = ringsOpen[0];
  if (!outer || outer.length < 3) {
    throw new Error("invalid_polygon");
  }

  const ringsUtm = ringsOpen.map((ring) => ring.map((pt) => fromWgs84(pt, "EPSG:32637")));
  const frame = computeOrientedBoundingFrame(ringsUtm[0]!);
  const curUtmW = frame.maxU - frame.minU;
  const curUtmH = frame.maxV - frame.minV;
  if (curUtmW < 1e-6 || curUtmH < 1e-6) {
    throw new Error("invalid_polygon");
  }

  const measured = measureOrientedDimensions(polygon);
  const sx = widthMeters / (measured && measured.widthMeters > 0 ? measured.widthMeters : curUtmW);
  const sy = heightMeters / (measured && measured.heightMeters > 0 ? measured.heightMeters : curUtmH);

  const [cx, cy] = frame.centerUtm;
  const scaledRingsWgs = ringsUtm.map((ring) =>
    closeRing(
      ring.map(([x, y]) => {
        const dx = x - cx;
        const dy = y - cy;
        const localU = (dx * frame.ux + dy * frame.uy) * sx;
        const localV = (dx * frame.vx + dy * frame.vy) * sy;
        const nx = cx + localU * frame.ux + localV * frame.vx;
        const ny = cy + localU * frame.uy + localV * frame.vy;
        return toWgs84([nx, ny], "EPSG:32637");
      }),
    ),
  );

  return {
    type: "Polygon",
    coordinates: scaledRingsWgs,
  };
}

/**
 * Formats WGS84 vertex coordinates into an editable table in the chosen CRS
 * (`EPSG:4326`, `EPSG:32637`, `EPSG:22770`, or `EPSG:22780`).
 */
export function formatVertexTable(coords: CoordPair[], crs: SupportedCrs): VertexTableRow[] {
  const decimals = crs === "EPSG:4326" ? 6 : 2;
  return coords.map((coord, index) => {
    const projected = fromWgs84(coord, crs);
    return {
      index,
      x: projected[0].toFixed(decimals),
      y: projected[1].toFixed(decimals),
    };
  });
}

function parseNumericCell(value: string | number): number {
  if (typeof value === "number") return value;
  const cleaned = value.trim().replace(/,/g, "");
  if (!cleaned) return Number.NaN;
  return Number(cleaned);
}

/**
 * Parses an edited vertex coordinate table from the given CRS back to WGS84 `[lng, lat]` pairs.
 */
export function parseVertexTable(rows: VertexTableRowInput[], crs: SupportedCrs): CoordPair[] {
  return rows.map((row, idx) => {
    const x = parseNumericCell(row.x);
    const y = parseNumericCell(row.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error(`invalid_vertex_${idx}`);
    }
    const wgs = toWgs84([x, y], crs);
    if (
      !Number.isFinite(wgs[0]) ||
      !Number.isFinite(wgs[1]) ||
      wgs[0] < -180 ||
      wgs[0] > 180 ||
      wgs[1] < -90 ||
      wgs[1] > 90
    ) {
      throw new Error(`invalid_vertex_${idx}`);
    }
    return wgs;
  });
}

/**
 * Extracts editable vertices for the Vertex Editor tab (Point, LineString, or Polygon outer ring).
 */
export function extractEditableVertices(geometry: Geometry): {
  coords: CoordPair[];
  editable: boolean;
  minVertices: number;
} {
  switch (geometry.type) {
    case "Point":
      return { coords: [[geometry.coordinates[0], geometry.coordinates[1]]], editable: true, minVertices: 1 };
    case "LineString":
      return {
        coords: geometry.coordinates.map((p) => [p[0], p[1]] as CoordPair),
        editable: true,
        minVertices: 2,
      };
    case "Polygon":
      return {
        coords: openRing(geometry.coordinates[0] ?? []),
        editable: true,
        minVertices: 3,
      };
    default:
      return { coords: [], editable: false, minVertices: 0 };
  }
}

/**
 * Rebuilds a Geometry after editing its vertices in the Vertex Editor tab.
 */
export function applyEditedVertices(geometry: Geometry, coords: CoordPair[]): Geometry | null {
  switch (geometry.type) {
    case "Point": {
      if (coords.length < 1) return null;
      return { type: "Point", coordinates: [coords[0]![0], coords[0]![1]] };
    }
    case "LineString": {
      if (coords.length < 2) return null;
      return { type: "LineString", coordinates: coords.map((p) => [p[0], p[1]]) };
    }
    case "Polygon": {
      if (coords.length < 3) return null;
      const holes = geometry.coordinates.slice(1);
      return {
        type: "Polygon",
        coordinates: [closeRing(coords), ...holes],
      };
    }
    default:
      return null;
  }
}
