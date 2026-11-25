import type { CoordPair } from "@damascus/shared";
import type { ImportedGeometry } from "./types";

/**
 * Standard AutoCAD Color Index (ACI) 1..9 palette + sensible fallback.
 * Negative ACI codes in DXF LAYER tables indicate the layer is OFF; callers should pass `Math.abs`.
 */
const ACI_BASE: Record<number, string> = {
  1: "#FF0000",
  2: "#FFFF00",
  3: "#00FF00",
  4: "#00FFFF",
  5: "#0000FF",
  6: "#FF00FF",
  7: "#334155",
  8: "#808080",
  9: "#C0C0C0",
};

const ACI_HUE_RING = [
  "#FF0000",
  "#FF3F00",
  "#FF7F00",
  "#FFBF00",
  "#FFFF00",
  "#BFFF00",
  "#7FFF00",
  "#3FFF00",
  "#00FF00",
  "#00FF3F",
  "#00FF7F",
  "#00FFBF",
  "#00FFFF",
  "#00BFFF",
  "#007FFF",
  "#003FFF",
  "#0000FF",
  "#3F00FF",
  "#7F00FF",
  "#BF00FF",
  "#FF00FF",
  "#FF00BF",
  "#FF007F",
  "#FF003F",
];

/** Convert AutoCAD Color Index (ACI 1..255) to a CSS `#RRGGBB` hex string. */
export function aciToHex(aci?: number | null): string {
  if (aci === undefined || aci === null || !Number.isFinite(aci)) {
    return "#4A7BB7";
  }
  const idx = Math.abs(Math.trunc(aci));
  if (idx === 0 || idx >= 256) return "#4A7BB7";
  const base = ACI_BASE[idx];
  if (base) return base;
  if (idx >= 250 && idx <= 255) {
    const shade = Math.round(((idx - 250) / 5) * 204 + 51);
    const hex = shade.toString(16).padStart(2, "0").toUpperCase();
    return `#${hex}${hex}${hex}`;
  }
  if (idx >= 10 && idx <= 249) {
    const hueIdx = Math.floor((idx - 10) / 10) % ACI_HUE_RING.length;
    return ACI_HUE_RING[hueIdx] ?? "#4A7BB7";
  }
  return "#4A7BB7";
}

/** Convert AutoCAD 24-bit TrueColor integer (DXF group 420) to `#RRGGBB`. */
export function trueColorToHex(value: number): string {
  const clamped = Math.max(0, Math.min(0xffffff, Math.trunc(value)));
  return `#${clamped.toString(16).padStart(6, "0").toUpperCase()}`;
}

/**
 * Decode UTF-8 bytes strictly first; if invalid UTF-8 byte sequences are present
 * (common in Syrian AutoCAD DXF files or legacy Shapefile DBF tables), fall back to Windows-1256 (Arabic).
 */
export function decodeBytesWithFallback(bytes: Uint8Array, preferredEncoding?: string): string {
  // Strip UTF-8 BOM if present
  const hasUtf8Bom =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const view = hasUtf8Bom ? bytes.subarray(3) : bytes;

  if (preferredEncoding && preferredEncoding.toLowerCase() !== "utf-8" && preferredEncoding.toLowerCase() !== "utf8") {
    try {
      return new TextDecoder(preferredEncoding).decode(view);
    } catch {
      // Fall through to UTF-8 / Windows-1256 detection.
    }
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(view);
  } catch {
    try {
      return new TextDecoder("windows-1256").decode(view);
    } catch {
      return new TextDecoder("latin1").decode(view);
    }
  }
}

/** Decode AutoCAD DXF `\U+XXXX` Unicode escapes and classic `%%` symbols. */
export function decodeDxfUnicodeEscapes(input: string): string {
  if (!input) return "";
  return input
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_match, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/%%[dD]/g, "°")
    .replace(/%%[pP]/g, "±")
    .replace(/%%[cC]/g, "Ø")
    .replace(/%%[uUoO]/g, "")
    .replace(/%%%/g, "%");
}

/**
 * Strip AutoCAD MTEXT formatting codes (e.g. `{\fArial|b0|i0|c178;text}`, `\P`, `\C1;`, `\H2.5x;`, `\S1^2;`)
 * while preserving Arabic & Latin text and Unicode escapes.
 */
export function stripMtextFormatting(raw: string): string {
  if (!raw) return "";
  let s = decodeDxfUnicodeEscapes(raw);

  // Protect escaped literals temporarily with private-use markers
  s = s
    .replace(/\\\\/g, "\uE000")
    .replace(/\\\{/g, "\uE001")
    .replace(/\\\}/g, "\uE002");

  // Paragraph breaks and non-breaking spaces
  s = s.replace(/\\P/g, " ").replace(/\\~/g, " ");

  // Stacked text: \Snum^den; or \Snum/den; or \Snum#den;
  s = s.replace(/\\S([^;]*?)[/#^]([^;]*?);/g, "$1/$2");

  // Parameterized inline formatting commands ending with ';'
  // Covers \f...\F...\C...\H...\W...\T...\Q...\A...\p...
  s = s.replace(/\\[fFCHWTQApc][^;]*;/g, "");

  // Single-character formatting switches (\L, \l, \O, \o, \K, \k, \X)
  s = s.replace(/\\[LlOoKkX]/g, "");

  // Remove unescaped grouping braces
  s = s.replace(/[{}]/g, "");

  // Restore escaped literals
  s = s
    .replace(/\uE000/g, "\\")
    .replace(/\uE001/g, "{")
    .replace(/\uE002/g, "}");

  return s.replace(/\s+/g, " ").trim();
}

export function coordsEqual(a: CoordPair, b: CoordPair, eps = 1e-9): boolean {
  return Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;
}

export function removeConsecutiveDuplicates(coords: readonly CoordPair[], eps = 1e-9): CoordPair[] {
  const out: CoordPair[] = [];
  for (const pt of coords) {
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
    const prev = out[out.length - 1];
    if (!prev || !coordsEqual(prev, pt, eps)) {
      out.push([pt[0], pt[1]]);
    }
  }
  return out;
}

export function closeRing(coords: readonly CoordPair[], eps = 1e-9): CoordPair[] {
  const cleaned = removeConsecutiveDuplicates(coords, eps);
  if (cleaned.length < 3) return cleaned;
  const first = cleaned[0]!;
  const last = cleaned[cleaned.length - 1]!;
  if (!coordsEqual(first, last, eps)) {
    cleaned.push([first[0], first[1]]);
  } else if (cleaned.length >= 4) {
    // Snap exact closing coordinate
    cleaned[cleaned.length - 1] = [first[0], first[1]];
  }
  return cleaned;
}

/** Shoelace signed area (positive for CCW ring, negative for CW ring). */
export function signedRingArea(ring: readonly CoordPair[]): number {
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

/** Ensure a closed ring has the requested winding (`ccw = true` for RFC 7946 exterior rings, `false` for holes). */
export function ensureRingWinding(ring: readonly CoordPair[], ccw: boolean): CoordPair[] {
  const closed = closeRing(ring);
  if (closed.length < 4) return closed;
  const open = closed.slice(0, -1);
  const area = signedRingArea(open);
  if (area !== 0 && (area > 0) !== ccw) {
    open.reverse();
  }
  const first = open[0]!;
  return [...open, [first[0], first[1]]];
}

/**
 * Tessellate a DXF/DWG LWPOLYLINE bulge segment from `p1` to `p2`.
 * Returns intermediate points PLUS `p2` (does NOT duplicate `p1`).
 */
export function tessellateBulge(
  p1: CoordPair,
  p2: CoordPair,
  bulge: number,
  segmentsPerCircle = 32,
): CoordPair[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-7 || coordsEqual(p1, p2, 1e-9)) {
    return [[p2[0], p2[1]]];
  }

  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) return [[p2[0], p2[1]]];

  const theta = 4 * Math.atan(bulge); // signed included angle (+ CCW, - CW)
  const cotHalf = (1 - bulge * bulge) / (2 * bulge);
  const cx = (p1[0] + p2[0]) / 2 - (dy / 2) * cotHalf;
  const cy = (p1[1] + p2[1]) / 2 + (dx / 2) * cotHalf;
  const radius = Math.hypot(p1[0] - cx, p1[1] - cy);

  if (!Number.isFinite(radius) || radius <= 0) {
    return [[p2[0], p2[1]]];
  }

  const startAngle = Math.atan2(p1[1] - cy, p1[0] - cx);
  const steps = Math.max(2, Math.ceil((Math.abs(theta) / (2 * Math.PI)) * segmentsPerCircle));

  const out: CoordPair[] = [];
  for (let i = 1; i < steps; i++) {
    const angle = startAngle + (theta * i) / steps;
    out.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  out.push([p2[0], p2[1]]);
  return out;
}

/**
 * Tessellate an arc from `startAngleRad` to `endAngleRad` (counter-clockwise by default,
 * matching AutoCAD's ARC convention where angles sweep CCW from start to end).
 */
export function tessellateArc(
  cx: number,
  cy: number,
  radius: number,
  startAngleRad: number,
  endAngleRad: number,
  segmentsPerCircle = 32,
  ccw = true,
): CoordPair[] {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(radius) || radius <= 0) {
    return [];
  }

  let sweep = ccw ? endAngleRad - startAngleRad : startAngleRad - endAngleRad;
  while (sweep <= 0) sweep += 2 * Math.PI;
  if (sweep > 2 * Math.PI + 1e-6) {
    sweep = sweep % (2 * Math.PI);
    if (sweep <= 1e-6) sweep = 2 * Math.PI;
  }

  const dir = ccw ? 1 : -1;
  const steps = Math.max(2, Math.ceil((sweep / (2 * Math.PI)) * segmentsPerCircle));
  const out: CoordPair[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = startAngleRad + dir * ((sweep * i) / steps);
    out.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  return out;
}

/** Tessellate a full circle into a closed ring. */
export function tessellateCircle(
  cx: number,
  cy: number,
  radius: number,
  segments = 32,
): CoordPair[] {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(radius) || radius <= 0) {
    return [];
  }
  const steps = Math.max(8, Math.trunc(segments));
  const ring: CoordPair[] = [];
  for (let i = 0; i < steps; i++) {
    const angle = (2 * Math.PI * i) / steps;
    ring.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  ring.push([ring[0]![0], ring[0]![1]]);
  return ring;
}

/**
 * Tessellate an AutoCAD ELLIPSE defined by center `(cx, cy)`, major axis endpoint offset `(majorX, majorY)`,
 * minor/major ratio `axisRatio`, and parametric angles `[startParam, endParam]` in radians.
 */
export function tessellateEllipse(
  cx: number,
  cy: number,
  majorX: number,
  majorY: number,
  axisRatio: number,
  startParam = 0,
  endParam = 2 * Math.PI,
  segmentsPerCircle = 36,
): CoordPair[] {
  const a = Math.hypot(majorX, majorY);
  if (!Number.isFinite(a) || a <= 0 || !Number.isFinite(axisRatio) || axisRatio <= 0) {
    return [];
  }
  const b = a * axisRatio;
  const rot = Math.atan2(majorY, majorX);
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  let sweep = endParam - startParam;
  if (Math.abs(sweep) < 1e-6) {
    sweep = 2 * Math.PI;
  } else if (sweep < 0) {
    sweep += 2 * Math.PI;
  }
  const isFull = Math.abs(sweep - 2 * Math.PI) < 1e-4;
  const steps = Math.max(4, Math.ceil((sweep / (2 * Math.PI)) * segmentsPerCircle));

  const out: CoordPair[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = startParam + (sweep * i) / steps;
    const lx = a * Math.cos(t);
    const ly = b * Math.sin(t);
    out.push([cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR]);
  }
  if (isFull && out.length >= 4) {
    out[out.length - 1] = [out[0]![0], out[0]![1]];
  }
  return out;
}

function evaluateBSpline(
  degree: number,
  controlPoints: readonly CoordPair[],
  knots: readonly number[],
  t: number,
): CoordPair {
  const n = controlPoints.length - 1;
  // Find knot span k such that knots[k] <= t < knots[k + 1]
  let k = degree;
  for (let i = degree; i <= n; i++) {
    const ki = knots[i]!;
    const ki1 = knots[i + 1]!;
    if (t >= ki && (t < ki1 || (i === n && t <= ki1))) {
      k = i;
      break;
    }
  }

  const d: CoordPair[] = [];
  for (let j = 0; j <= degree; j++) {
    const idx = Math.max(0, Math.min(n, k - degree + j));
    const pt = controlPoints[idx]!;
    d.push([pt[0], pt[1]]);
  }

  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const i = k - degree + j;
      const denom = (knots[i + degree + 1 - r] ?? 0) - (knots[i] ?? 0);
      const alpha = Math.abs(denom) > 1e-12 ? (t - (knots[i] ?? 0)) / denom : 0;
      const prev = d[j - 1]!;
      const curr = d[j]!;
      d[j] = [
        (1 - alpha) * prev[0] + alpha * curr[0],
        (1 - alpha) * prev[1] + alpha * curr[1],
      ];
    }
  }
  return d[degree]!;
}

/**
 * Sample an AutoCAD SPLINE entity via De Boor B-spline evaluation,
 * falling back cleanly to fit points or control points when knot vectors are absent.
 */
export function tessellateSpline(
  controlPoints: readonly CoordPair[],
  knots: readonly number[] = [],
  degree = 3,
  fitPoints: readonly CoordPair[] = [],
  closed = false,
  segments = 32,
): CoordPair[] {
  const pts = controlPoints.length >= 2 ? controlPoints : fitPoints;
  if (pts.length < 2) return [];

  const deg = Math.max(1, Math.min(degree, pts.length - 1));
  const expectedKnots = pts.length + deg + 1;

  let knotVec: number[];
  if (knots.length === expectedKnots) {
    knotVec = [...knots];
  } else if (controlPoints.length >= 2) {
    // Construct a clamped uniform knot vector
    knotVec = [];
    for (let i = 0; i < expectedKnots; i++) {
      if (i <= deg) {
        knotVec.push(0);
      } else if (i >= expectedKnots - deg - 1) {
        knotVec.push(1);
      } else {
        knotVec.push((i - deg) / (pts.length - deg));
      }
    }
  } else {
    // Only fit points available: return fit points directly
    const out = removeConsecutiveDuplicates(fitPoints);
    return closed ? closeRing(out) : out;
  }

  const tStart = knotVec[deg]!;
  const tEnd = knotVec[pts.length]!;
  if (!Number.isFinite(tStart) || !Number.isFinite(tEnd) || tEnd <= tStart) {
    const fallback = removeConsecutiveDuplicates(pts);
    return closed ? closeRing(fallback) : fallback;
  }

  const samples = Math.max(8, Math.min(256, Math.max(segments, pts.length * 4)));
  const out: CoordPair[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i === samples ? tEnd : tStart + ((tEnd - tStart) * i) / samples;
    const p = evaluateBSpline(deg, pts, knotVec, t);
    if (Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      out.push(p);
    }
  }
  const cleaned = removeConsecutiveDuplicates(out);
  return closed ? closeRing(cleaned) : cleaned;
}

/** Collect every 2D coordinate pair in an `ImportedGeometry`. */
export function collectGeometryCoords(geometry: ImportedGeometry): CoordPair[] {
  switch (geometry.type) {
    case "Point":
      return [[geometry.coordinates[0]!, geometry.coordinates[1]!]];
    case "MultiPoint":
      return geometry.coordinates.map((pt) => [pt[0]!, pt[1]!]);
    case "LineString":
      return geometry.coordinates.map((pt) => [pt[0]!, pt[1]!]);
    case "MultiLineString":
      return geometry.coordinates.flatMap((line) => line.map((pt) => [pt[0]!, pt[1]!] as CoordPair));
    case "Polygon":
      return geometry.coordinates.flatMap((ring) => ring.map((pt) => [pt[0]!, pt[1]!] as CoordPair));
    case "MultiPolygon":
      return geometry.coordinates.flatMap((poly) =>
        poly.flatMap((ring) => ring.map((pt) => [pt[0]!, pt[1]!] as CoordPair)),
      );
  }
}

/** Map every coordinate pair in an `ImportedGeometry`, returning a new geometry. */
export function mapGeometryCoords(
  geometry: ImportedGeometry,
  fn: (pt: CoordPair) => CoordPair,
): ImportedGeometry {
  const mapPos = (p: readonly number[]): CoordPair => fn([p[0]!, p[1]!]);
  const mapLine = (line: readonly (readonly number[])[]): CoordPair[] => line.map(mapPos);
  const mapRings = (rings: readonly (readonly (readonly number[])[])[]): CoordPair[][] =>
    rings.map((ring, idx) => ensureRingWinding(ring.map(mapPos), idx === 0));

  switch (geometry.type) {
    case "Point":
      return { type: "Point", coordinates: mapPos(geometry.coordinates) };
    case "MultiPoint":
      return { type: "MultiPoint", coordinates: geometry.coordinates.map(mapPos) };
    case "LineString":
      return { type: "LineString", coordinates: mapLine(geometry.coordinates) };
    case "MultiLineString":
      return {
        type: "MultiLineString",
        coordinates: geometry.coordinates.map(mapLine),
      };
    case "Polygon":
      return { type: "Polygon", coordinates: mapRings(geometry.coordinates) };
    case "MultiPolygon":
      return {
        type: "MultiPolygon",
        coordinates: geometry.coordinates.map(mapRings),
      };
  }
}

/** Compute an interior/representative centroid for a single polygon's outer ring. */
export function polygonCentroid(rings: readonly (readonly (readonly number[])[])[]): CoordPair {
  const outer = rings[0];
  if (!outer || outer.length === 0) return [0, 0];
  let areaSum = 0;
  let cx = 0;
  let cy = 0;
  const n = outer.length;
  for (let i = 0; i < n; i++) {
    const p0 = outer[i]!;
    const p1 = outer[(i + 1) % n]!;
    const cross = p0[0]! * p1[1]! - p1[0]! * p0[1]!;
    areaSum += cross;
    cx += (p0[0]! + p1[0]!) * cross;
    cy += (p0[1]! + p1[1]!) * cross;
  }
  if (Math.abs(areaSum) > 1e-12) {
    return [cx / (3 * areaSum), cy / (3 * areaSum)];
  }
  // Fallback: vertex average
  let sx = 0;
  let sy = 0;
  for (const pt of outer) {
    sx += pt[0]!;
    sy += pt[1]!;
  }
  return [sx / outer.length, sy / outer.length];
}

/** Compute a representative centroid coordinate pair for any `ImportedGeometry`. */
export function geometryCentroid(geometry: ImportedGeometry): CoordPair {
  switch (geometry.type) {
    case "Point":
      return [geometry.coordinates[0]!, geometry.coordinates[1]!];
    case "Polygon":
      return polygonCentroid(geometry.coordinates);
    case "MultiPolygon": {
      if (geometry.coordinates.length === 0) return [0, 0];
      // Use the largest polygon ring by area
      let best = geometry.coordinates[0]!;
      let bestArea = -1;
      for (const poly of geometry.coordinates) {
        const ring = (poly[0] ?? []).map((p) => [p[0]!, p[1]!] as CoordPair);
        const a = Math.abs(signedRingArea(ring));
        if (a > bestArea) {
          bestArea = a;
          best = poly;
        }
      }
      return polygonCentroid(best);
    }
    case "LineString":
    case "MultiLineString":
    case "MultiPoint": {
      const pts = collectGeometryCoords(geometry);
      if (pts.length === 0) return [0, 0];
      let sx = 0;
      let sy = 0;
      for (const pt of pts) {
        sx += pt[0];
        sy += pt[1];
      }
      return [sx / pts.length, sy / pts.length];
    }
  }
}

/**
 * Simple ray-casting point-in-ring test in arbitrary 2D coordinates (works for raw projected or WGS84).
 */
export function pointInRing2D(pt: CoordPair, ring: readonly (readonly number[])[]): boolean {
  const x = pt[0];
  const y = pt[1];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0]!;
    const yi = ring[i]![1]!;
    const xj = ring[j]![0]!;
    const yj = ring[j]![1]!;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Group multiple closed 2D rings into Polygon / MultiPolygon with exterior + hole classification.
 * Used by HATCH multi-loop boundaries and multi-part Shapefile polygons.
 */
export function classifyRingsIntoPolygons(rings: readonly CoordPair[][]): CoordPair[][][] {
  const valid = rings
    .map((r) => closeRing(r))
    .filter((r) => r.length >= 4 && Math.abs(signedRingArea(r.slice(0, -1))) > 1e-12);
  if (valid.length === 0) return [];
  if (valid.length === 1) {
    return [[ensureRingWinding(valid[0]!, true)]];
  }

  // Sort rings by descending absolute area so enclosing exteriors come before enclosed holes
  const items = valid
    .map((ring) => ({
      ring,
      absArea: Math.abs(signedRingArea(ring.slice(0, -1))),
      sample: ring[0]!,
      depth: 0,
      parentIdx: -1,
    }))
    .sort((a, b) => b.absArea - a.absArea);

  for (let i = 0; i < items.length; i++) {
    const curr = items[i]!;
    // Find smallest enclosing ring (largest index < i that contains curr.sample)
    for (let j = i - 1; j >= 0; j--) {
      if (pointInRing2D(curr.sample, items[j]!.ring)) {
        curr.parentIdx = j;
        curr.depth = items[j]!.depth + 1;
        break;
      }
    }
  }

  const polygons: CoordPair[][][] = [];
  const exteriorIndexToPoly = new Map<number, CoordPair[][]>();

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (item.depth % 2 === 0) {
      const poly: CoordPair[][] = [ensureRingWinding(item.ring, true)];
      exteriorIndexToPoly.set(i, poly);
      polygons.push(poly);
    } else {
      const parentPoly = exteriorIndexToPoly.get(item.parentIdx);
      if (parentPoly) {
        parentPoly.push(ensureRingWinding(item.ring, false));
      } else {
        polygons.push([ensureRingWinding(item.ring, true)]);
      }
    }
  }

  return polygons;
}
