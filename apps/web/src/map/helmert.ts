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
import {
  detectDamascusCrs,
  fromWgs84,
  toWgs84,
  type CoordPair,
  type SupportedCrs,
} from "@damascus/shared";

const METRIC_CRS = "EPSG:32637" as const;
const DEGENERATE_EPS = 1e-12;
const COLLINEAR_RATIO_EPS = 1e-10;

export type TransformCoordSpace = SupportedCrs | "local";

export interface ControlPointPair {
  source: CoordPair;
  target: CoordPair;
}

export interface ControlPointResidual {
  index: number;
  dxMeters: number;
  dyMeters: number;
  errorMeters: number;
}

export interface SolveTransformOptions {
  /** Coordinate space of `source` points. Auto-detected (Damascus CRS vs `"local"` metres) if omitted. */
  sourceCrs?: TransformCoordSpace;
  /** Coordinate space of `target` points. Auto-detected (Damascus CRS vs `"local"` metres) if omitted. */
  targetCrs?: TransformCoordSpace;
}

/**
 * 2D 4-parameter similarity (Helmert) transform in projected metres (`EPSG:32637` or local metres):
 *   `X = a * x + b * y + dx`
 *   `Y = -b * x + a * y + dy`
 * where `a = scale * cos(theta)`, `b = scale * sin(theta)`, and `rotationDeg` is clockwise degrees.
 */
export interface HelmertTransform {
  kind: "helmert";
  dx: number;
  dy: number;
  scale: number;
  /** Clockwise rotation angle in degrees, in `(-180, 180]`. */
  rotationDeg: number;
  a: number;
  b: number;
  rmsErrorMeters: number;
  residuals: ControlPointResidual[];
  sourceCrs: TransformCoordSpace;
  targetCrs: TransformCoordSpace;
}

/**
 * 2D 6-parameter affine transform in projected metres (`EPSG:32637` or local metres):
 *   `X = a11 * x + a12 * y + tx`
 *   `Y = a21 * x + a22 * y + ty`
 */
export interface AffineTransform {
  kind: "affine";
  a11: number;
  a12: number;
  a21: number;
  a22: number;
  tx: number;
  ty: number;
  scaleX: number;
  scaleY: number;
  determinant: number;
  rmsErrorMeters: number;
  residuals: ControlPointResidual[];
  sourceCrs: TransformCoordSpace;
  targetCrs: TransformCoordSpace;
}

export type AlignmentTransform = HelmertTransform | AffineTransform;

function assertFinitePair(pt: Position, label: string): CoordPair {
  const x = pt[0];
  const y = pt[1];
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError(`Non-finite coordinate in ${label}`);
  }
  return [x, y];
}

function resolveCoordSpace(
  points: readonly CoordPair[],
  explicit?: TransformCoordSpace,
): TransformCoordSpace {
  if (explicit) return explicit;
  return detectDamascusCrs([...points]).crs;
}

function toWorkingMeters(pt: CoordPair, crs: TransformCoordSpace): CoordPair {
  switch (crs) {
    case "local":
    case "EPSG:32637":
      return [pt[0], pt[1]];
    case "EPSG:4326":
      return fromWgs84(pt, METRIC_CRS);
    case "EPSG:22780":
    case "EPSG:22770":
      return fromWgs84(toWgs84(pt, crs), METRIC_CRS);
  }
}

function fromWorkingMeters(pt: CoordPair, crs: TransformCoordSpace): CoordPair {
  switch (crs) {
    case "local":
    case "EPSG:32637":
      return [pt[0], pt[1]];
    case "EPSG:4326":
      return toWgs84(pt, METRIC_CRS);
    case "EPSG:22780":
    case "EPSG:22770":
      return fromWgs84(toWgs84(pt, METRIC_CRS), crs);
  }
}

function normalizeSignedZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Solve an exact 2-point or least-squares N-point (`N >= 2`) 2D similarity (Helmert) transform
 * in projected metres (`EPSG:32637`, or local metres for unreferenced CAD drawings).
 */
export function solveHelmert2D(
  pairs: readonly ControlPointPair[],
  options: SolveTransformOptions = {},
): HelmertTransform {
  if (pairs.length < 2) {
    throw new RangeError("solveHelmert2D requires at least 2 control point pairs");
  }

  const rawSources = pairs.map((p, i) => assertFinitePair(p.source, `pairs[${i}].source`));
  const rawTargets = pairs.map((p, i) => assertFinitePair(p.target, `pairs[${i}].target`));

  const sourceCrs = resolveCoordSpace(rawSources, options.sourceCrs);
  const targetCrs = resolveCoordSpace(rawTargets, options.targetCrs);

  const src = rawSources.map((pt) => toWorkingMeters(pt, sourceCrs));
  const dst = rawTargets.map((pt) => toWorkingMeters(pt, targetCrs));
  const n = src.length;

  let sxMean = 0;
  let syMean = 0;
  let txMean = 0;
  let tyMean = 0;
  for (let i = 0; i < n; i++) {
    sxMean += src[i]![0];
    syMean += src[i]![1];
    txMean += dst[i]![0];
    tyMean += dst[i]![1];
  }
  sxMean /= n;
  syMean /= n;
  txMean /= n;
  tyMean /= n;

  let denom = 0;
  let numA = 0;
  let numB = 0;
  for (let i = 0; i < n; i++) {
    const u = src[i]![0] - sxMean;
    const v = src[i]![1] - syMean;
    const U = dst[i]![0] - txMean;
    const V = dst[i]![1] - tyMean;
    denom += u * u + v * v;
    numA += u * U + v * V;
    numB += v * U - u * V;
  }

  if (denom <= DEGENERATE_EPS) {
    throw new Error("Degenerate source control points: points coincide with zero baseline");
  }

  const a = numA / denom;
  const b = numB / denom;
  const scale = Math.hypot(a, b);
  if (scale <= DEGENERATE_EPS) {
    throw new Error("Degenerate target control points: solved Helmert scale is zero");
  }

  const dx = txMean - (a * sxMean + b * syMean);
  const dy = tyMean - (-b * sxMean + a * syMean);
  const rotationDeg = normalizeSignedZero((Math.atan2(b, a) * 180) / Math.PI);

  let sumSqErr = 0;
  const residuals: ControlPointResidual[] = [];
  for (let i = 0; i < n; i++) {
    const [x, y] = src[i]!;
    const [X, Y] = dst[i]!;
    const predX = a * x + b * y + dx;
    const predY = -b * x + a * y + dy;
    const rx = predX - X;
    const ry = predY - Y;
    const err = Math.hypot(rx, ry);
    sumSqErr += rx * rx + ry * ry;
    residuals.push({ index: i, dxMeters: rx, dyMeters: ry, errorMeters: err });
  }

  return {
    kind: "helmert",
    dx: normalizeSignedZero(dx),
    dy: normalizeSignedZero(dy),
    scale,
    rotationDeg,
    a: normalizeSignedZero(a),
    b: normalizeSignedZero(b),
    rmsErrorMeters: Math.sqrt(sumSqErr / n),
    residuals,
    sourceCrs,
    targetCrs,
  };
}

/**
 * Solve an exact 3-point or least-squares N-point (`N >= 3`) full 6-parameter 2D affine transform
 * with per-point residuals and RMS error. Rejects under-determined or collinear control point sets.
 */
export function solveAffine2D(
  pairs: readonly ControlPointPair[],
  options: SolveTransformOptions = {},
): AffineTransform {
  if (pairs.length < 3) {
    throw new RangeError("solveAffine2D requires at least 3 control point pairs");
  }

  const rawSources = pairs.map((p, i) => assertFinitePair(p.source, `pairs[${i}].source`));
  const rawTargets = pairs.map((p, i) => assertFinitePair(p.target, `pairs[${i}].target`));

  const sourceCrs = resolveCoordSpace(rawSources, options.sourceCrs);
  const targetCrs = resolveCoordSpace(rawTargets, options.targetCrs);

  const src = rawSources.map((pt) => toWorkingMeters(pt, sourceCrs));
  const dst = rawTargets.map((pt) => toWorkingMeters(pt, targetCrs));
  const n = src.length;

  let sxMean = 0;
  let syMean = 0;
  let txMean = 0;
  let tyMean = 0;
  for (let i = 0; i < n; i++) {
    sxMean += src[i]![0];
    syMean += src[i]![1];
    txMean += dst[i]![0];
    tyMean += dst[i]![1];
  }
  sxMean /= n;
  syMean /= n;
  txMean /= n;
  tyMean /= n;

  // Centered 2x2 normal matrix M = [[Suu, Suv], [Suv, Svv]].
  let suu = 0;
  let suv = 0;
  let svv = 0;
  let suU = 0;
  let svU = 0;
  let suV = 0;
  let svV = 0;

  for (let i = 0; i < n; i++) {
    const u = src[i]![0] - sxMean;
    const v = src[i]![1] - syMean;
    const U = dst[i]![0] - txMean;
    const V = dst[i]![1] - tyMean;
    suu += u * u;
    suv += u * v;
    svv += v * v;
    suU += u * U;
    svU += v * U;
    suV += u * V;
    svV += v * V;
  }

  const trace = suu + svv;
  const detM = suu * svv - suv * suv;
  if (trace <= DEGENERATE_EPS || detM <= trace * trace * COLLINEAR_RATIO_EPS) {
    throw new Error("Source control points are collinear or degenerate; cannot solve 2D affine transform");
  }

  const a11 = (svv * suU - suv * svU) / detM;
  const a12 = (-suv * suU + suu * svU) / detM;
  const a21 = (svv * suV - suv * svV) / detM;
  const a22 = (-suv * suV + suu * svV) / detM;

  const determinant = a11 * a22 - a12 * a21;
  if (Math.abs(determinant) <= DEGENERATE_EPS) {
    throw new Error("Target control points are collinear or degenerate; affine transform is singular");
  }

  const tx = txMean - (a11 * sxMean + a12 * syMean);
  const ty = tyMean - (a21 * sxMean + a22 * syMean);

  let sumSqErr = 0;
  const residuals: ControlPointResidual[] = [];
  for (let i = 0; i < n; i++) {
    const [x, y] = src[i]!;
    const [X, Y] = dst[i]!;
    const predX = a11 * x + a12 * y + tx;
    const predY = a21 * x + a22 * y + ty;
    const rx = predX - X;
    const ry = predY - Y;
    const err = Math.hypot(rx, ry);
    sumSqErr += rx * rx + ry * ry;
    residuals.push({ index: i, dxMeters: rx, dyMeters: ry, errorMeters: err });
  }

  return {
    kind: "affine",
    a11: normalizeSignedZero(a11),
    a12: normalizeSignedZero(a12),
    a21: normalizeSignedZero(a21),
    a22: normalizeSignedZero(a22),
    tx: normalizeSignedZero(tx),
    ty: normalizeSignedZero(ty),
    scaleX: Math.hypot(a11, a21),
    scaleY: Math.hypot(a12, a22),
    determinant,
    rmsErrorMeters: Math.sqrt(sumSqErr / n),
    residuals,
    sourceCrs,
    targetCrs,
  };
}

/** Apply a solved Helmert or Affine alignment transform to a single coordinate pair. */
export function applyTransformToPoint(
  point: CoordPair,
  transform: AlignmentTransform,
): CoordPair {
  const [x, y] = toWorkingMeters(assertFinitePair(point, "applyTransformToPoint"), transform.sourceCrs);
  let X: number;
  let Y: number;
  if (transform.kind === "helmert") {
    X = transform.a * x + transform.b * y + transform.dx;
    Y = -transform.b * x + transform.a * y + transform.dy;
  } else {
    X = transform.a11 * x + transform.a12 * y + transform.tx;
    Y = transform.a21 * x + transform.a22 * y + transform.ty;
  }
  return fromWorkingMeters([X, Y], transform.targetCrs);
}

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

function transformRing(
  ring: Position[],
  transform: AlignmentTransform,
  isOuter: boolean,
): CoordPair[] {
  if (ring.length === 0) return [];
  const isClosed =
    ring.length >= 2 &&
    ring[0]![0] === ring[ring.length - 1]![0] &&
    ring[0]![1] === ring[ring.length - 1]![1];
  const open = isClosed ? ring.slice(0, -1) : ring;
  const mapped = open.map((pos) =>
    applyTransformToPoint(assertFinitePair(pos, "applyTransformToGeometry"), transform),
  );
  if (mapped.length >= 3) {
    const area = signedRingArea(mapped);
    if (area !== 0 && (area > 0) !== isOuter) {
      mapped.reverse();
    }
  }
  if (mapped.length > 0) {
    const first = mapped[0]!;
    mapped.push([first[0], first[1]]);
  }
  return mapped;
}

/**
 * Apply a solved Helmert or Affine alignment transform to any GeoJSON `Geometry`
 * (`Point`, `MultiPoint`, `LineString`, `MultiLineString`, `Polygon`, `MultiPolygon`, `GeometryCollection`),
 * preserving ring closure and RFC 7946 right-hand winding.
 */
export function applyTransformToGeometry<T extends Geometry>(
  geom: T,
  transform: AlignmentTransform,
): T {
  const mapPos = (pos: Position): CoordPair =>
    applyTransformToPoint(assertFinitePair(pos, "applyTransformToGeometry"), transform);

  switch (geom.type) {
    case "Point": {
      const out: Point = { type: "Point", coordinates: mapPos(geom.coordinates) };
      return out as T;
    }
    case "MultiPoint": {
      const out: MultiPoint = {
        type: "MultiPoint",
        coordinates: geom.coordinates.map(mapPos),
      };
      return out as T;
    }
    case "LineString": {
      const out: LineString = {
        type: "LineString",
        coordinates: geom.coordinates.map(mapPos),
      };
      return out as T;
    }
    case "MultiLineString": {
      const out: MultiLineString = {
        type: "MultiLineString",
        coordinates: geom.coordinates.map((line) => line.map(mapPos)),
      };
      return out as T;
    }
    case "Polygon": {
      const out: Polygon = {
        type: "Polygon",
        coordinates: geom.coordinates.map((ring, idx) => transformRing(ring, transform, idx === 0)),
      };
      return out as T;
    }
    case "MultiPolygon": {
      const out: MultiPolygon = {
        type: "MultiPolygon",
        coordinates: geom.coordinates.map((poly) =>
          poly.map((ring, idx) => transformRing(ring, transform, idx === 0)),
        ),
      };
      return out as T;
    }
    case "GeometryCollection": {
      return {
        type: "GeometryCollection",
        geometries: geom.geometries.map((child) => applyTransformToGeometry(child, transform)),
      } as T;
    }
  }
}
