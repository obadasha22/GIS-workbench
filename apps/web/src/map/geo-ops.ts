import * as polygonClippingMod from "polygon-clipping";
import type {
  MultiPolygon as PcMultiPolygon,
  Pair as PcPair,
  Polygon as PcPolygon,
  Ring as PcRing,
} from "polygon-clipping";
import type {
  Geometry,
  LineString,
  MultiLineString,
  MultiPoint,
  MultiPolygon,
  Point,
  Polygon,
  Position,
} from "geojson";
import { fromWgs84, toWgs84, type CoordPair } from "@damascus/shared";

type PcGeom = PcPolygon | PcMultiPolygon;

type PolygonClippingApi = {
  union: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
  intersection: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
  difference: (subjectGeom: PcGeom, ...clipGeoms: PcGeom[]) => PcMultiPolygon;
  xor: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
};

// polygon-clipping ships a CJS/ESM default object at runtime while its .d.ts declares named exports.
const pc: PolygonClippingApi =
  (polygonClippingMod as unknown as { default?: PolygonClippingApi }).default ??
  (polygonClippingMod as unknown as PolygonClippingApi);

const METRIC_CRS = "EPSG:32637" as const;

/** Minimum polygon area in square metres retained by `splitPolygonByLine` (drops degenerate slivers). */
const MIN_SPLIT_PART_AREA_SQM = 0.05;

/** Minimum polygon area in square metres retained by boolean ops (merge, clip, erase, hole). */
const MIN_BOOLEAN_AREA_SQM = 1e-4;

/** Integer grid scale for polygon-clipping inputs (1e5 units/m = 10 µm resolution). */
const PC_QUANT_SCALE = 1e5;

/** Half-width of the metric split ribbon in metres (0.5 mm -> 1 mm kerf before cut-line re-snapping). */
const SPLIT_RIBBON_HALF_WIDTH_M = 5e-4;

/** Maximum distance (m) from a cut-line endpoint to a polygon boundary to trigger boundary piercing. */
const BOUNDARY_PIERCE_TOLERANCE_M = 5e-3;

/** Distance (m) within which vertices produced along the ribbon edge are snapped back onto the cut line. */
const CUT_LINE_RESNAP_TOLERANCE_M = 2e-3;

/** Distance (m) below which consecutive ring vertices are treated as duplicates. */
const DEDUP_EPSILON_M = 1e-7;

export interface TransformGeometryOptions {
  /** Eastward translation in projected metres (EPSG:32637). */
  moveDxMeters?: number;
  /** Northward translation in projected metres (EPSG:32637). */
  moveDyMeters?: number;
  /** Clockwise rotation angle in degrees around the pivot. */
  rotateDeg?: number;
  /** Uniform positive scale factor around the pivot (default 1). */
  scaleFactor?: number;
  /** Optional pivot in WGS84 `[lng, lat]`. Defaults to the geometry's metric centroid. */
  pivotLngLat?: CoordPair;
}

export interface BatchTransformOptions extends TransformGeometryOptions {
  /**
   * When true, rotate/scale each geometry around its own centroid instead of the
   * combined multi-selection centroid (ignored when `pivotLngLat` is provided).
   */
  perFeaturePivot?: boolean;
}

function toCoordPair(pos: Position): CoordPair {
  const lon = pos[0];
  const lat = pos[1];
  if (
    typeof lon !== "number" ||
    typeof lat !== "number" ||
    !Number.isFinite(lon) ||
    !Number.isFinite(lat)
  ) {
    throw new RangeError("Non-finite coordinate in geometry");
  }
  return [lon, lat];
}

function projectToUtm(pos: Position): CoordPair {
  return fromWgs84(toCoordPair(pos), METRIC_CRS);
}

function unprojectFromUtm(pt: CoordPair): CoordPair {
  return toWgs84(pt, METRIC_CRS);
}

/** Signed shoelace area of a 2D ring (> 0 for CCW, < 0 for CW). */
function signedRingArea(ring: readonly CoordPair[]): number {
  const n = ring.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

function stripClosingPoint(ring: readonly CoordPair[]): CoordPair[] {
  if (ring.length >= 2) {
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] === last[0] && first[1] === last[1]) {
      return ring.slice(0, -1);
    }
  }
  return [...ring];
}

function cleanProjectedRing(ring: readonly CoordPair[]): CoordPair[] {
  const open = stripClosingPoint(ring);
  const cleaned: CoordPair[] = [];
  for (const pt of open) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > DEDUP_EPSILON_M) {
      cleaned.push([pt[0], pt[1]]);
    }
  }
  while (cleaned.length >= 2) {
    const first = cleaned[0]!;
    const last = cleaned[cleaned.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= DEDUP_EPSILON_M) {
      cleaned.pop();
    } else {
      break;
    }
  }
  if (cleaned.length < 3) return [];
  const first = cleaned[0]!;
  cleaned.push([first[0], first[1]]);
  return cleaned;
}

/** Normalize a WGS84 ring: closed (`first === last`), >= 4 vertices, RFC 7946 winding (outer CCW, holes CW). */
function normalizeWgs84Ring(ring: readonly CoordPair[], wantCcw: boolean): CoordPair[] | null {
  const open = stripClosingPoint(ring);
  const deduped: CoordPair[] = [];
  for (const pt of open) {
    const prev = deduped[deduped.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
      deduped.push([pt[0], pt[1]]);
    }
  }
  while (deduped.length >= 2) {
    const first = deduped[0]!;
    const last = deduped[deduped.length - 1]!;
    if (first[0] === last[0] && first[1] === last[1]) {
      deduped.pop();
    } else {
      break;
    }
  }
  if (deduped.length < 3) return null;

  const area = signedRingArea(deduped);
  if (area === 0) return null;
  const isCcw = area > 0;
  if (isCcw !== wantCcw) {
    deduped.reverse();
  }
  const first = deduped[0]!;
  deduped.push([first[0], first[1]]);
  return deduped;
}

function polygonToUtmPolygons(geom: Polygon | MultiPolygon): PcPolygon[] {
  const rawPolys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  const result: PcPolygon[] = [];
  for (const poly of rawPolys) {
    const projectedRings: PcRing[] = [];
    for (const ring of poly) {
      const utmRing = cleanProjectedRing(ring.map(projectToUtm));
      if (utmRing.length >= 4) {
        projectedRings.push(utmRing);
      }
    }
    if (projectedRings.length > 0 && Math.abs(signedRingArea(projectedRings[0]!)) > 0) {
      result.push(projectedRings);
    }
  }
  return result;
}

function computeUtmOrigin(polys: readonly PcPolygon[], extraPoints: readonly CoordPair[] = []): CoordPair {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const visit = (pt: CoordPair) => {
    if (pt[0] < minX) minX = pt[0];
    if (pt[1] < minY) minY = pt[1];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] > maxY) maxY = pt[1];
  };

  for (const poly of polys) {
    for (const ring of poly) {
      for (const pt of ring) visit(pt);
    }
  }
  for (const pt of extraPoints) visit(pt);

  if (!Number.isFinite(minX)) return [0, 0];
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

function shiftPolygon(poly: PcPolygon, dx: number, dy: number): PcPolygon {
  return poly.map((ring) => ring.map(([x, y]): PcPair => [x + dx, y + dy]));
}

function shiftMultiPolygon(mp: PcMultiPolygon, dx: number, dy: number): PcMultiPolygon {
  return mp.map((poly) => shiftPolygon(poly, dx, dy));
}

function quantizePolygon(poly: PcPolygon): PcPolygon {
  return poly.map((ring) =>
    ring.map(([x, y]): PcPair => [Math.round(x * PC_QUANT_SCALE), Math.round(y * PC_QUANT_SCALE)]),
  );
}

function quantizeMultiPolygon(mp: PcMultiPolygon): PcMultiPolygon {
  return mp.map(quantizePolygon);
}

function dequantizeMultiPolygon(mp: PcMultiPolygon): PcMultiPolygon {
  return mp.map((poly) =>
    poly.map((ring) =>
      ring.map(([x, y]): PcPair => [x / PC_QUANT_SCALE, y / PC_QUANT_SCALE]),
    ),
  );
}

function projectedPolygonArea(poly: PcPolygon): number {
  if (poly.length === 0) return 0;
  let area = Math.abs(signedRingArea(poly[0]!));
  for (let i = 1; i < poly.length; i++) {
    area -= Math.abs(signedRingArea(poly[i]!));
  }
  return Math.max(0, area);
}

/** Convert local-shifted UTM MultiPolygon back to normalized WGS84 Polygon array, dropping slivers. */
function localMultiPolygonToWgs84Polygons(
  localMp: PcMultiPolygon,
  origin: CoordPair,
  minAreaSqM: number,
): Polygon[] {
  const out: Polygon[] = [];
  for (const localPoly of localMp) {
    const cleanedLocal: PcPolygon = [];
    for (let r = 0; r < localPoly.length; r++) {
      const ring = cleanProjectedRing(localPoly[r]!);
      if (ring.length < 4) continue;
      const ringArea = Math.abs(signedRingArea(ring));
      if (r === 0) {
        if (ringArea < minAreaSqM) break;
        cleanedLocal.push(ring);
      } else if (ringArea >= minAreaSqM) {
        cleanedLocal.push(ring);
      }
    }
    if (cleanedLocal.length === 0) continue;
    if (projectedPolygonArea(cleanedLocal) < minAreaSqM) continue;

    const wgsRings: CoordPair[][] = [];
    for (let r = 0; r < cleanedLocal.length; r++) {
      const utmRing = cleanedLocal[r]!.map(([x, y]): CoordPair => [x + origin[0], y + origin[1]]);
      const wgsRing = normalizeWgs84Ring(utmRing.map(unprojectFromUtm), r === 0);
      if (r === 0) {
        if (!wgsRing) break;
        wgsRings.push(wgsRing);
      } else if (wgsRing) {
        wgsRings.push(wgsRing);
      }
    }
    if (wgsRings.length > 0) {
      out.push({ type: "Polygon", coordinates: wgsRings });
    }
  }
  return out;
}

function polygonsToGeoJson(polygons: Polygon[]): Polygon | MultiPolygon | null {
  if (polygons.length === 0) return null;
  if (polygons.length === 1) return polygons[0]!;
  return {
    type: "MultiPolygon",
    coordinates: polygons.map((p) => p.coordinates),
  };
}

/** Closest point on segment AB to point P, returning the point and squared distance. */
function projectPointToSegment(
  p: CoordPair,
  a: CoordPair,
  b: CoordPair,
): { point: CoordPair; distSq: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = p[0] - a[0];
    const ey = p[1] - a[1];
    return { point: [a[0], a[1]], distSq: ex * ex + ey * ey };
  }
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = a[0] + t * dx;
  const cy = a[1] + t * dy;
  const ex = p[0] - cx;
  const ey = p[1] - cy;
  return { point: [cx, cy], distSq: ex * ex + ey * ey };
}

function closestPointOnPolyline(
  p: CoordPair,
  line: readonly CoordPair[],
): { point: CoordPair; dist: number } {
  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestPt: CoordPair = line[0]!;
  for (let i = 0; i < line.length - 1; i++) {
    const res = projectPointToSegment(p, line[i]!, line[i + 1]!);
    if (res.distSq < bestDistSq) {
      bestDistSq = res.distSq;
      bestPt = res.point;
    }
  }
  return { point: bestPt, dist: Math.sqrt(bestDistSq) };
}

function minDistanceToPolygonRings(p: CoordPair, poly: PcPolygon): number {
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const ring of poly) {
    for (let i = 0; i < ring.length - 1; i++) {
      const res = projectPointToSegment(p, ring[i]!, ring[i + 1]!);
      if (res.distSq < bestDistSq) bestDistSq = res.distSq;
    }
  }
  return Math.sqrt(bestDistSq);
}

/** Build a clean integer-quantized metric ribbon MultiPolygon for a local-metric cut polyline. */
function buildQuantizedCutRibbon(
  localLine: readonly CoordPair[],
  subjectPoly: PcPolygon,
  halfWidth: number,
): PcMultiPolygon {
  const n = localLine.length;
  if (n < 2) return [];

  // Slightly extend endpoints that lie right on (within 5 mm of) the polygon boundary so snapped cuts pierce cleanly.
  const pts: CoordPair[] = localLine.map(([x, y]) => [x, y]);
  const pierceExtend = BOUNDARY_PIERCE_TOLERANCE_M * 2;

  if (minDistanceToPolygonRings(pts[0]!, subjectPoly) <= BOUNDARY_PIERCE_TOLERANCE_M) {
    const dx = pts[0]![0] - pts[1]![0];
    const dy = pts[0]![1] - pts[1]![1];
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      pts[0] = [pts[0]![0] + (dx / len) * pierceExtend, pts[0]![1] + (dy / len) * pierceExtend];
    }
  }
  const lastIdx = n - 1;
  if (minDistanceToPolygonRings(pts[lastIdx]!, subjectPoly) <= BOUNDARY_PIERCE_TOLERANCE_M) {
    const dx = pts[lastIdx]![0] - pts[lastIdx - 1]![0];
    const dy = pts[lastIdx]![1] - pts[lastIdx - 1]![1];
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      pts[lastIdx] = [
        pts[lastIdx]![0] + (dx / len) * pierceExtend,
        pts[lastIdx]![1] + (dy / len) * pierceExtend,
      ];
    }
  }

  const segmentRects: PcPolygon[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len <= DEDUP_EPSILON_M) continue;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy * halfWidth;
    const ny = ux * halfWidth;

    // Extend interior bend ends by halfWidth so consecutive rectangles overlap cleanly with no gap.
    const extStart = i > 0 ? halfWidth : 0;
    const extEnd = i < n - 2 ? halfWidth : 0;
    const ax = a[0] - ux * extStart;
    const ay = a[1] - uy * extStart;
    const bx = b[0] + ux * extEnd;
    const by = b[1] + uy * extEnd;

    const ring: PcRing = [
      [ax + nx, ay + ny],
      [bx + nx, by + ny],
      [bx - nx, by - ny],
      [ax - nx, ay - ny],
      [ax + nx, ay + ny],
    ];
    segmentRects.push(quantizePolygon([ring]));
  }

  if (segmentRects.length === 0) return [];
  if (segmentRects.length === 1) return [segmentRects[0]!];
  const [first, ...rest] = segmentRects;
  return pc.union(first!, ...rest);
}

/** Snap ribbon-edge vertices of a split piece back onto the exact cut line to eliminate the micro-kerf. */
function resnapPolygonToCutLine(poly: PcPolygon, localLine: readonly CoordPair[]): PcPolygon {
  return poly.map((ring) => {
    const open = stripClosingPoint(ring);
    const snapped = open.map((pt): PcPair => {
      const nearest = closestPointOnPolyline(pt, localLine);
      if (nearest.dist <= CUT_LINE_RESNAP_TOLERANCE_M) {
        return nearest.point;
      }
      return pt;
    });
    return cleanProjectedRing(snapped);
  });
}

/**
 * Split a convex or concave Polygon (including courtyard holes) or MultiPolygon along a drawn cut polyline.
 * Uses a sub-millimetre metric split ribbon in `EPSG:32637` and snaps split vertices back onto the cut line
 * so area conservation holds well within `0.1%` while dropping degenerate slivers `< 0.05 m²`.
 * Returns `[]` cleanly if the cut line does not split any polygon into 2+ valid parts.
 */
export function splitPolygonByLine(
  target: Polygon | MultiPolygon,
  cutLine: LineString,
): Polygon[] {
  const utmPolys = polygonToUtmPolygons(target);
  if (utmPolys.length === 0) return [];

  const rawLineUtm = cutLine.coordinates.map(projectToUtm);
  const lineUtm: CoordPair[] = [];
  for (const pt of rawLineUtm) {
    const prev = lineUtm[lineUtm.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-6) {
      lineUtm.push(pt);
    }
  }
  if (lineUtm.length < 2) return [];

  const origin = computeUtmOrigin(utmPolys, lineUtm);
  const localLine: CoordPair[] = lineUtm.map(([x, y]) => [x - origin[0], y - origin[1]]);

  let didSplitAny = false;
  const resultLocalPolys: PcPolygon[] = [];

  for (const utmPoly of utmPolys) {
    const localPoly = shiftPolygon(utmPoly, -origin[0], -origin[1]);
    const quantizedRibbon = buildQuantizedCutRibbon(localLine, localPoly, SPLIT_RIBBON_HALF_WIDTH_M);
    if (quantizedRibbon.length === 0) {
      resultLocalPolys.push(localPoly);
      continue;
    }

    const quantizedDiff = pc.difference(quantizePolygon(localPoly), quantizedRibbon);
    const diff = dequantizeMultiPolygon(quantizedDiff);
    const validParts = diff
      .map((part) => resnapPolygonToCutLine(part, localLine))
      .filter(
        (part) =>
          part.length > 0 &&
          part[0]!.length >= 4 &&
          projectedPolygonArea(part) >= MIN_SPLIT_PART_AREA_SQM,
      );

    if (validParts.length >= 2) {
      didSplitAny = true;
      resultLocalPolys.push(...validParts);
    } else {
      resultLocalPolys.push(localPoly);
    }
  }

  if (!didSplitAny) return [];
  return localMultiPolygonToWgs84Polygons(resultLocalPolys, origin, MIN_SPLIT_PART_AREA_SQM);
}

/**
 * Union 2+ adjacent or overlapping Polygons / MultiPolygons in `EPSG:32637`,
 * dissolving shared internal edges while preserving genuine courtyard holes.
 */
export function mergePolygons(targets: ReadonlyArray<Polygon | MultiPolygon>): Polygon | MultiPolygon | null {
  const utmPolys: PcPolygon[] = [];
  for (const target of targets) {
    utmPolys.push(...polygonToUtmPolygons(target));
  }
  if (utmPolys.length === 0) return null;

  const origin = computeUtmOrigin(utmPolys);
  const quantizedPolys = utmPolys.map((p) => quantizePolygon(shiftPolygon(p, -origin[0], -origin[1])));
  const [first, ...rest] = quantizedPolys;
  const mergedQuant: PcMultiPolygon = rest.length > 0 ? pc.union(first!, ...rest) : [first!];
  const merged = dequantizeMultiPolygon(mergedQuant);

  const wgsPolygons = localMultiPolygonToWgs84Polygons(merged, origin, MIN_BOOLEAN_AREA_SQM);
  return polygonsToGeoJson(wgsPolygons);
}

/**
 * Boolean clip (`target ∩ cutter`) or erase (`target \ cutter`) in `EPSG:32637` metres.
 * Returns `null` if the resulting geometry is empty.
 */
export function clipOrErasePolygon(
  target: Polygon | MultiPolygon,
  cutter: Polygon | MultiPolygon,
  mode: "clip" | "erase",
): Polygon | MultiPolygon | null {
  const targetUtm = polygonToUtmPolygons(target);
  if (targetUtm.length === 0) return null;

  const cutterUtm = polygonToUtmPolygons(cutter);
  if (cutterUtm.length === 0) {
    if (mode === "clip") return null;
    const origin = computeUtmOrigin(targetUtm);
    const localTarget = shiftMultiPolygon(targetUtm, -origin[0], -origin[1]);
    return polygonsToGeoJson(
      localMultiPolygonToWgs84Polygons(localTarget, origin, MIN_BOOLEAN_AREA_SQM),
    );
  }

  const origin = computeUtmOrigin([...targetUtm, ...cutterUtm]);
  const quantTarget = quantizeMultiPolygon(shiftMultiPolygon(targetUtm, -origin[0], -origin[1]));
  const quantCutter = quantizeMultiPolygon(shiftMultiPolygon(cutterUtm, -origin[0], -origin[1]));

  const rawResult = dequantizeMultiPolygon(
    mode === "clip"
      ? pc.intersection(quantTarget, quantCutter)
      : pc.difference(quantTarget, quantCutter),
  );

  const wgsPolygons = localMultiPolygonToWgs84Polygons(rawResult, origin, MIN_BOOLEAN_AREA_SQM);
  return polygonsToGeoJson(wgsPolygons);
}

/**
 * Subtract a courtyard hole polygon from a target Polygon or MultiPolygon.
 * Handles both strictly interior courtyard holes and edge-touching notches cleanly via boolean difference.
 */
export function cutCourtyardHole(
  target: Polygon | MultiPolygon,
  hole: Polygon,
): Polygon | MultiPolygon | null {
  return clipOrErasePolygon(target, hole, "erase");
}

/** Compute area-weighted centroid of a closed 2D ring; falls back to vertex mean if degenerate. */
function ringCentroidAndArea(ring: readonly CoordPair[]): { cx: number; cy: number; signedArea: number } {
  const open = stripClosingPoint(ring);
  const n = open.length;
  if (n === 0) return { cx: 0, cy: 0, signedArea: 0 };
  let crossSum = 0;
  let cxSum = 0;
  let cySum = 0;
  for (let i = 0; i < n; i++) {
    const a = open[i]!;
    const b = open[(i + 1) % n]!;
    const cross = a[0] * b[1] - b[0] * a[1];
    crossSum += cross;
    cxSum += (a[0] + b[0]) * cross;
    cySum += (a[1] + b[1]) * cross;
  }
  const signedArea = crossSum / 2;
  if (Math.abs(signedArea) > 1e-12) {
    return {
      cx: cxSum / (6 * signedArea),
      cy: cySum / (6 * signedArea),
      signedArea,
    };
  }
  let sx = 0;
  let sy = 0;
  for (const pt of open) {
    sx += pt[0];
    sy += pt[1];
  }
  return { cx: sx / n, cy: sy / n, signedArea: 0 };
}

/** Accumulate weighted metric centroid contribution for a GeoJSON geometry in EPSG:32637. */
function accumulateUtmCentroid(
  geom: Geometry,
  acc: {
    areaWeight: number;
    areaX: number;
    areaY: number;
    lenWeight: number;
    lenX: number;
    lenY: number;
    ptCount: number;
    ptX: number;
    ptY: number;
  },
): void {
  const addPoly = (rings: Position[][]) => {
    if (rings.length === 0) return;
    const outerUtm = rings[0]!.map(projectToUtm);
    const outer = ringCentroidAndArea(outerUtm);
    const outerAbs = Math.abs(outer.signedArea);
    if (outerAbs > 1e-12) {
      acc.areaWeight += outerAbs;
      acc.areaX += outer.cx * outerAbs;
      acc.areaY += outer.cy * outerAbs;
      for (let i = 1; i < rings.length; i++) {
        const holeUtm = rings[i]!.map(projectToUtm);
        const hole = ringCentroidAndArea(holeUtm);
        const holeAbs = Math.abs(hole.signedArea);
        if (holeAbs > 1e-12) {
          acc.areaWeight -= holeAbs;
          acc.areaX -= hole.cx * holeAbs;
          acc.areaY -= hole.cy * holeAbs;
        }
      }
    }
    const open = stripClosingPoint(outerUtm);
    for (const pt of open) {
      acc.ptCount += 1;
      acc.ptX += pt[0];
      acc.ptY += pt[1];
    }
  };

  const addLine = (coords: Position[]) => {
    const utm = coords.map(projectToUtm);
    for (let i = 0; i < utm.length - 1; i++) {
      const a = utm[i]!;
      const b = utm[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > 0) {
        acc.lenWeight += len;
        acc.lenX += ((a[0] + b[0]) / 2) * len;
        acc.lenY += ((a[1] + b[1]) / 2) * len;
      }
    }
    for (const pt of utm) {
      acc.ptCount += 1;
      acc.ptX += pt[0];
      acc.ptY += pt[1];
    }
  };

  switch (geom.type) {
    case "Point": {
      const pt = projectToUtm(geom.coordinates);
      acc.ptCount += 1;
      acc.ptX += pt[0];
      acc.ptY += pt[1];
      break;
    }
    case "MultiPoint": {
      for (const pos of geom.coordinates) {
        const pt = projectToUtm(pos);
        acc.ptCount += 1;
        acc.ptX += pt[0];
        acc.ptY += pt[1];
      }
      break;
    }
    case "LineString":
      addLine(geom.coordinates);
      break;
    case "MultiLineString":
      for (const line of geom.coordinates) addLine(line);
      break;
    case "Polygon":
      addPoly(geom.coordinates);
      break;
    case "MultiPolygon":
      for (const poly of geom.coordinates) addPoly(poly);
      break;
    case "GeometryCollection":
      for (const child of geom.geometries) accumulateUtmCentroid(child, acc);
      break;
  }
}

function computeUtmCentroid(geoms: readonly Geometry[]): CoordPair {
  const acc = {
    areaWeight: 0,
    areaX: 0,
    areaY: 0,
    lenWeight: 0,
    lenX: 0,
    lenY: 0,
    ptCount: 0,
    ptX: 0,
    ptY: 0,
  };
  for (const g of geoms) accumulateUtmCentroid(g, acc);

  if (acc.areaWeight > 1e-12) {
    return [acc.areaX / acc.areaWeight, acc.areaY / acc.areaWeight];
  }
  if (acc.lenWeight > 1e-12) {
    return [acc.lenX / acc.lenWeight, acc.lenY / acc.lenWeight];
  }
  if (acc.ptCount > 0) {
    return [acc.ptX / acc.ptCount, acc.ptY / acc.ptCount];
  }
  return [0, 0];
}

function applyMetricAffineToGeometry<T extends Geometry>(
  geom: T,
  pivotUtm: CoordPair,
  dx: number,
  dy: number,
  cosTheta: number,
  sinTheta: number,
  scale: number,
): T {
  const transformPos = (pos: Position): CoordPair => {
    const [x, y] = projectToUtm(pos);
    const sx = (x - pivotUtm[0]) * scale;
    const sy = (y - pivotUtm[1]) * scale;
    // Clockwise rotation in (East, North) coordinates.
    const rx = sx * cosTheta + sy * sinTheta;
    const ry = -sx * sinTheta + sy * cosTheta;
    return unprojectFromUtm([pivotUtm[0] + rx + dx, pivotUtm[1] + ry + dy]);
  };

  const transformRing = (ring: Position[], isOuter: boolean): CoordPair[] => {
    const open = ring.length >= 2 &&
      ring[0]![0] === ring[ring.length - 1]![0] &&
      ring[0]![1] === ring[ring.length - 1]![1]
      ? ring.slice(0, -1)
      : ring;
    const mapped = open.map(transformPos);
    const normalized = normalizeWgs84Ring(mapped, isOuter);
    if (normalized) return normalized;
    if (mapped.length === 0) return [];
    const first = mapped[0]!;
    return [...mapped, [first[0], first[1]]];
  };

  switch (geom.type) {
    case "Point": {
      const out: Point = { type: "Point", coordinates: transformPos(geom.coordinates) };
      return out as T;
    }
    case "MultiPoint": {
      const out: MultiPoint = {
        type: "MultiPoint",
        coordinates: geom.coordinates.map(transformPos),
      };
      return out as T;
    }
    case "LineString": {
      const out: LineString = {
        type: "LineString",
        coordinates: geom.coordinates.map(transformPos),
      };
      return out as T;
    }
    case "MultiLineString": {
      const out: MultiLineString = {
        type: "MultiLineString",
        coordinates: geom.coordinates.map((line) => line.map(transformPos)),
      };
      return out as T;
    }
    case "Polygon": {
      const out: Polygon = {
        type: "Polygon",
        coordinates: geom.coordinates.map((ring, idx) => transformRing(ring, idx === 0)),
      };
      return out as T;
    }
    case "MultiPolygon": {
      const out: MultiPolygon = {
        type: "MultiPolygon",
        coordinates: geom.coordinates.map((poly) =>
          poly.map((ring, idx) => transformRing(ring, idx === 0)),
        ),
      };
      return out as T;
    }
    case "GeometryCollection": {
      return {
        type: "GeometryCollection",
        geometries: geom.geometries.map((child) =>
          applyMetricAffineToGeometry(child, pivotUtm, dx, dy, cosTheta, sinTheta, scale),
        ),
      } as T;
    }
  }
}

function validateTransformOpts(opts: TransformGeometryOptions): {
  dx: number;
  dy: number;
  rotateDeg: number;
  scale: number;
} {
  const dx = opts.moveDxMeters ?? 0;
  const dy = opts.moveDyMeters ?? 0;
  const rotateDeg = opts.rotateDeg ?? 0;
  const scale = opts.scaleFactor ?? 1;

  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    throw new RangeError("moveDxMeters and moveDyMeters must be finite numbers");
  }
  if (!Number.isFinite(rotateDeg)) {
    throw new RangeError("rotateDeg must be a finite number");
  }
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError("scaleFactor must be a finite positive number");
  }

  return { dx, dy, rotateDeg, scale };
}

/**
 * Apply exact metric translation (`ΔX` east, `ΔY` north), clockwise rotation (`rotateDeg`),
 * and uniform scaling (`scaleFactor`) in `EPSG:32637` UTM 37N, unprojecting cleanly back to WGS84.
 */
export function transformGeometry<T extends Geometry>(
  geom: T,
  opts: TransformGeometryOptions,
): T {
  const { dx, dy, rotateDeg, scale } = validateTransformOpts(opts);
  const pivotUtm = opts.pivotLngLat
    ? fromWgs84(opts.pivotLngLat, METRIC_CRS)
    : computeUtmCentroid([geom]);

  const rad = (rotateDeg * Math.PI) / 180;
  return applyMetricAffineToGeometry(geom, pivotUtm, dx, dy, Math.cos(rad), Math.sin(rad), scale);
}

function isGeometryObject(item: unknown): item is Geometry {
  return (
    typeof item === "object" &&
    item !== null &&
    "type" in item &&
    typeof (item as { type: unknown }).type === "string" &&
    ("coordinates" in item || "geometries" in item)
  );
}

/**
 * Apply metric move, rotate, and scale to a multi-selection of geometries or `{ geometry }` items.
 * Unless `pivotLngLat` or `perFeaturePivot: true` is provided, rotates/scales around the shared group centroid.
 */
export function batchTransformGeometries<T extends Geometry>(
  items: readonly T[],
  opts: BatchTransformOptions,
): T[];
export function batchTransformGeometries<T extends { geometry: Geometry }>(
  items: readonly T[],
  opts: BatchTransformOptions,
): T[];
export function batchTransformGeometries(
  items: ReadonlyArray<Geometry | { geometry: Geometry }>,
  opts: BatchTransformOptions,
): Array<Geometry | { geometry: Geometry }> {
  if (items.length === 0) return [];
  const { dx, dy, rotateDeg, scale } = validateTransformOpts(opts);
  const rad = (rotateDeg * Math.PI) / 180;
  const cosTheta = Math.cos(rad);
  const sinTheta = Math.sin(rad);

  const geoms = items.map((item) => (isGeometryObject(item) ? item : item.geometry));
  const sharedPivotUtm =
    opts.pivotLngLat !== undefined
      ? fromWgs84(opts.pivotLngLat, METRIC_CRS)
      : opts.perFeaturePivot
        ? null
        : computeUtmCentroid(geoms);

  return items.map((item) => {
    const geom = isGeometryObject(item) ? item : item.geometry;
    const pivotUtm = sharedPivotUtm ?? computeUtmCentroid([geom]);
    const transformed = applyMetricAffineToGeometry(
      geom,
      pivotUtm,
      dx,
      dy,
      cosTheta,
      sinTheta,
      scale,
    );
    return isGeometryObject(item) ? transformed : { ...item, geometry: transformed };
  });
}
