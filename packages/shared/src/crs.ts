import proj4 from "proj4";
import * as geographiclib from "geographiclib-geodesic";

export type SupportedCrs = "EPSG:4326" | "EPSG:32637" | "EPSG:22770" | "EPSG:22780";
export type DisplayCrs = SupportedCrs | "WGS84_DMS";
export type CoordPair = [number, number]; // [x/lon, y/lat]

export type GeoJsonPoint = { type: "Point"; coordinates: CoordPair };
export type GeoJsonLineString = { type: "LineString"; coordinates: CoordPair[] };
export type GeoJsonPolygon = { type: "Polygon"; coordinates: CoordPair[][] };
export type GeoJsonMultiLineString = { type: "MultiLineString"; coordinates: CoordPair[][] };
export type GeoJsonMultiPolygon = { type: "MultiPolygon"; coordinates: CoordPair[][][] };
export type GeoJsonGeometry =
  GeoJsonPoint | GeoJsonLineString | GeoJsonPolygon | GeoJsonMultiLineString | GeoJsonMultiPolygon;

export const SUPPORTED_CRS = [
  "EPSG:4326",
  "EPSG:32637",
  "EPSG:22780",
  "EPSG:22770",
] as const satisfies readonly SupportedCrs[];

/**
 * Official PROJ definitions for Damascus & Syria survey coordinate systems:
 * - EPSG:4326: WGS84 Geographic [lon, lat] degrees
 * - EPSG:32637: WGS84 / UTM Zone 37N (metres)
 * - EPSG:22780: Deir ez-Zor / Syria Levant Stereographic (Clarke 1880 IGN, Marota Plan 101 frame)
 * - EPSG:22770: Deir ez-Zor / Syria Lambert (Clarke 1880 IGN)
 */
export const CRS_DEFINITIONS: Record<SupportedCrs, string> = {
  "EPSG:4326": "+proj=longlat +datum=WGS84 +no_defs +type=crs",
  "EPSG:32637": "+proj=utm +zone=37 +datum=WGS84 +units=m +no_defs +type=crs",
  "EPSG:22780":
    "+proj=sterea +lat_0=34.2 +lon_0=39.15 +k=0.9995341 +x_0=0 +y_0=0 +a=6378249.2 +b=6356515 +towgs84=-190.421,8.532,238.69,0,0,0,0 +units=m +no_defs +type=crs",
  "EPSG:22770":
    "+proj=lcc +lat_1=34.65 +lat_0=34.65 +lon_0=37.35 +k_0=0.9996256 +x_0=300000 +y_0=300000 +a=6378249.2 +b=6356515 +towgs84=-190.421,8.532,238.69,0,0,0,0 +units=m +no_defs +type=crs",
};

proj4.defs([
  ["EPSG:4326", CRS_DEFINITIONS["EPSG:4326"]],
  ["EPSG:32637", CRS_DEFINITIONS["EPSG:32637"]],
  ["EPSG:22780", CRS_DEFINITIONS["EPSG:22780"]],
  ["EPSG:22770", CRS_DEFINITIONS["EPSG:22770"]],
]);

const geodesicModule =
  (geographiclib as unknown as { default?: typeof geographiclib }).default ?? geographiclib;
const WGS84_GEOD = geodesicModule.Geodesic.WGS84;
const WGS84_SEMI_MAJOR_M = 6_378_137;
const WGS84_EQUATORIAL_CIRCUMFERENCE_M = 2 * Math.PI * WGS84_SEMI_MAJOR_M;
const MAPLIBRE_TILE_PX = 512;
const METERS_PER_INCH = 0.0254;
const SQM_PER_DUNUM = 1_000;
const SQM_PER_HECTARE = 10_000;

function assertFinitePair(point: CoordPair, label: string): void {
  if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
    throw new RangeError(`Non-finite coordinate pair in ${label}`);
  }
}

function assertValidWgs84(point: CoordPair, label: string): void {
  assertFinitePair(point, label);
  if (point[0] < -180 || point[0] > 180 || point[1] < -90 || point[1] > 90) {
    throw new RangeError(`WGS84 coordinate out of bounds in ${label}`);
  }
}

function normalizeBearing(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((deg % 360) + 360) % 360;
  return wrapped === 360 || Object.is(wrapped, -0) ? 0 : wrapped;
}

/** Project a coordinate pair from a supported CRS into WGS84 `[lon, lat]`. */
export function toWgs84(point: CoordPair, from: SupportedCrs): CoordPair {
  assertFinitePair(point, `toWgs84(${from})`);
  if (from === "EPSG:4326") {
    const out: CoordPair = [point[0], point[1]];
    assertFinitePair(out, "toWgs84(EPSG:4326)");
    return out;
  }
  const result = proj4(from, "EPSG:4326", [point[0], point[1]]);
  const out: CoordPair = [result[0] ?? Number.NaN, result[1] ?? Number.NaN];
  assertFinitePair(out, `toWgs84(${from})`);
  return out;
}

/** Project a WGS84 `[lon, lat]` coordinate pair into a supported target CRS. */
export function fromWgs84(point: CoordPair, to: SupportedCrs): CoordPair {
  assertFinitePair(point, `fromWgs84(${to})`);
  if (to === "EPSG:4326") {
    return [point[0], point[1]];
  }
  const result = proj4("EPSG:4326", to, [point[0], point[1]]);
  const out: CoordPair = [result[0] ?? Number.NaN, result[1] ?? Number.NaN];
  assertFinitePair(out, `fromWgs84(${to})`);
  return out;
}

function transformPair(point: CoordPair, from: SupportedCrs, to: SupportedCrs): CoordPair {
  assertFinitePair(point, `reprojectGeometry(${from} -> ${to})`);
  if (from === to) return [point[0], point[1]];
  if (from === "EPSG:4326") return fromWgs84(point, to);
  if (to === "EPSG:4326") return toWgs84(point, from);
  const result = proj4(from, to, [point[0], point[1]]);
  const out: CoordPair = [result[0] ?? Number.NaN, result[1] ?? Number.NaN];
  assertFinitePair(out, `reprojectGeometry(${from} -> ${to})`);
  return out;
}

/** Reproject a GeoJSON geometry cleanly across Point, LineString, Polygon, MultiLineString, and MultiPolygon. */
export function reprojectGeometry<T extends GeoJsonGeometry>(
  geometry: T,
  from: SupportedCrs,
  to: SupportedCrs,
): T {
  const mapPoint = (pt: CoordPair): CoordPair => transformPair(pt, from, to);
  const mapLine = (line: CoordPair[]): CoordPair[] => line.map(mapPoint);
  const mapRings = (rings: CoordPair[][]): CoordPair[][] => rings.map(mapLine);

  switch (geometry.type) {
    case "Point":
      return { ...geometry, coordinates: mapPoint(geometry.coordinates) };
    case "LineString":
      return { ...geometry, coordinates: mapLine(geometry.coordinates) };
    case "Polygon":
      return { ...geometry, coordinates: mapRings(geometry.coordinates) };
    case "MultiLineString":
      return { ...geometry, coordinates: mapRings(geometry.coordinates) };
    case "MultiPolygon":
      return { ...geometry, coordinates: geometry.coordinates.map(mapRings) };
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid]!;
  }
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function inDamascusWgs84LonLat(x: number, y: number): boolean {
  return x >= 35.5 && x <= 37.6 && y >= 32.5 && y <= 34.5;
}

function inDamascusUtm37N(x: number, y: number): boolean {
  return x >= 180_000 && x <= 380_000 && y >= 3_600_000 && y <= 3_820_000;
}

function inDamascusStereographic22780(x: number, y: number): boolean {
  return x >= -350_000 && x <= -150_000 && y >= -160_000 && y <= 30_000;
}

function inDamascusLambert22770(x: number, y: number): boolean {
  return x >= 140_000 && x <= 340_000 && y >= 100_000 && y <= 290_000;
}

/**
 * Auto-detect Damascus/Syria CRS from raw coordinate samples using median coordinates
 * of non-zero finite points so floating CAD origin legends at (0, 0) never skew detection.
 */
export function detectDamascusCrs(samples: CoordPair[]): {
  crs: SupportedCrs | "local";
  confidence: "high" | "medium" | "low";
} {
  const filtered = samples.filter(
    (pt) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]) && !(pt[0] === 0 && pt[1] === 0),
  );
  if (filtered.length === 0) {
    return { crs: "local", confidence: "low" };
  }

  const xMed = median(filtered.map((pt) => pt[0]));
  const yMed = median(filtered.map((pt) => pt[1]));

  if (inDamascusWgs84LonLat(xMed, yMed)) {
    return { crs: "EPSG:4326", confidence: "high" };
  }
  if (inDamascusUtm37N(xMed, yMed)) {
    return { crs: "EPSG:32637", confidence: "high" };
  }
  if (inDamascusStereographic22780(xMed, yMed)) {
    return { crs: "EPSG:22780", confidence: "high" };
  }
  if (inDamascusLambert22770(xMed, yMed)) {
    return { crs: "EPSG:22770", confidence: "medium" };
  }
  return { crs: "local", confidence: "low" };
}

/** Format a decimal latitude or longitude as Degrees°Minutes'Seconds"Hemisphere. */
export function formatDms(decimal: number, axis: "lat" | "lon", precision = 2): string {
  if (!Number.isFinite(decimal)) {
    throw new RangeError("Non-finite degree value in formatDms");
  }
  const safePrecision = Math.max(0, Math.min(6, Math.trunc(precision)));
  const hemi = axis === "lat" ? (decimal < 0 ? "S" : "N") : decimal < 0 ? "W" : "E";
  const abs = Math.abs(decimal);

  let deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  let min = Math.floor(minFloat);
  const scale = 10 ** safePrecision;
  let sec = Math.round((minFloat - min) * 60 * scale) / scale;

  if (sec >= 60) {
    sec = 0;
    min += 1;
  }
  if (min >= 60) {
    min = 0;
    deg += 1;
  }

  const minStr = String(min).padStart(2, "0");
  const secFixed = sec.toFixed(safePrecision);
  const secIntLen = safePrecision > 0 ? secFixed.indexOf(".") : secFixed.length;
  const secStr = secIntLen < 2 ? `0${secFixed}` : secFixed;

  return `${deg}°${minStr}'${secStr}"${hemi}`;
}

/** Format a WGS84 `[lon, lat]` pair for display in any supported CRS or DMS format. */
export function formatCoord(
  wgs84: CoordPair,
  crs: DisplayCrs,
): { primary: string; xLabel: string; yLabel: string; x: string; y: string } {
  assertValidWgs84(wgs84, `formatCoord(${crs})`);
  const [lon, lat] = wgs84;

  switch (crs) {
    case "EPSG:4326": {
      const latStr = lat.toFixed(6);
      const lonStr = lon.toFixed(6);
      return {
        primary: `${latStr}, ${lonStr}`,
        xLabel: "Lon",
        yLabel: "Lat",
        x: lonStr,
        y: latStr,
      };
    }
    case "WGS84_DMS": {
      const latStr = formatDms(lat, "lat");
      const lonStr = formatDms(lon, "lon");
      return {
        primary: `${latStr} ${lonStr}`,
        xLabel: "Lon",
        yLabel: "Lat",
        x: lonStr,
        y: latStr,
      };
    }
    case "EPSG:32637": {
      const [easting, northing] = fromWgs84(wgs84, "EPSG:32637");
      const x = easting.toFixed(2);
      const y = northing.toFixed(2);
      return {
        primary: `E ${x} m, N ${y} m`,
        xLabel: "E",
        yLabel: "N",
        x,
        y,
      };
    }
    case "EPSG:22780":
    case "EPSG:22770": {
      const [px, py] = fromWgs84(wgs84, crs);
      const x = px.toFixed(2);
      const y = py.toFixed(2);
      return {
        primary: `X ${x} m, Y ${y} m`,
        xLabel: "X",
        yLabel: "Y",
        x,
        y,
      };
    }
  }
}

function normalizeCoordText(raw: string): string {
  return raw
    .trim()
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/[٬،]/g, ",")
    .replace(/[−–—]/g, "-")
    .replace(/[′’`]/g, "'")
    .replace(/[″“”]/g, '"');
}

function parseDmsPair(text: string): CoordPair | null {
  // Matches two DMS or DM tokens with N/S and E/W hemispheres in either order.
  const tokenPattern =
    /([NSEW])?\s*(\d{1,3})\s*°\s*(\d{1,2}(?:\.\d+)?)\s*'?(?:\s*(\d{1,2}(?:\.\d+)?)\s*"?)?\s*([NSEW])?/gi;
  const matches = [...text.matchAll(tokenPattern)];
  if (matches.length !== 2) return null;

  const remainder = text.replace(tokenPattern, "").replace(/[\s,;]+/g, "");
  if (remainder.length > 0) return null;

  let lat: number | null = null;
  let lon: number | null = null;

  for (const m of matches) {
    const pre = m[1]?.toUpperCase();
    const post = m[5]?.toUpperCase();
    if (pre && post) return null;
    const hemi = pre ?? post;
    if (!hemi) return null;

    const deg = Number(m[2]);
    const min = Number(m[3]);
    const sec = m[4] !== undefined ? Number(m[4]) : 0;
    if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
    if (min >= 60 || sec >= 60) return null;

    const sign = hemi === "S" || hemi === "W" ? -1 : 1;
    const value = sign * (deg + min / 60 + sec / 3600);

    if (hemi === "N" || hemi === "S") {
      if (lat !== null || Math.abs(value) > 90) return null;
      lat = value;
    } else {
      if (lon !== null || Math.abs(value) > 180) return null;
      lon = value;
    }
  }

  if (lat === null || lon === null) return null;
  return [lon, lat];
}

function safeProjectedToWgs84(
  pair: CoordPair,
  crs: Exclude<SupportedCrs, "EPSG:4326">,
): { point: CoordPair; detectedCrs: DisplayCrs } | null {
  try {
    const wgs84 = toWgs84(pair, crs);
    if (
      !Number.isFinite(wgs84[0]) ||
      !Number.isFinite(wgs84[1]) ||
      wgs84[0] < -180 ||
      wgs84[0] > 180 ||
      wgs84[1] < -90 ||
      wgs84[1] > 90
    ) {
      return null;
    }
    return { point: wgs84, detectedCrs: crs };
  } catch {
    return null;
  }
}

/**
 * Parse a user-typed coordinate string in WGS84 decimal, DMS, UTM 37N, EPSG:22780, or EPSG:22770.
 * Always returns WGS84 `[lon, lat]` along with the detected display CRS, or `null` if invalid.
 */
export function parseCoordInput(
  text: string,
  hintCrs?: DisplayCrs,
): { point: CoordPair; detectedCrs: DisplayCrs } | null {
  const normalized = normalizeCoordText(text);
  if (!normalized) return null;

  // 1. Degrees-Minutes-Seconds (e.g. 33°30'49.7"N 36°16'35.4"E)
  const dms = parseDmsPair(normalized);
  if (dms) {
    return { point: dms, detectedCrs: "WGS84_DMS" };
  }

  // 2. Explicit EPSG prefix (e.g. "EPSG:22780 -268157.33, -74178.12")
  let explicitCrs: SupportedCrs | undefined;
  let body = normalized;
  const epsgPrefix = body.match(/^EPSG:(4326|32637|22780|22770)\b[\s:,-]*/i);
  if (epsgPrefix) {
    explicitCrs = `EPSG:${epsgPrefix[1]}` as SupportedCrs;
    body = body.slice(epsgPrefix[0].length).trim();
  }

  // 3. Explicit UTM 37N prefix (e.g. "37N 247228 3711750" or "UTM 37N 247228.45, 3711750.12")
  const utmPrefix = body.match(/^(?:UTM\s*)?37N\b[\s:,-]*/i);
  if (utmPrefix) {
    explicitCrs = "EPSG:32637";
    body = body.slice(utmPrefix[0].length).trim();
  }

  // 4. Labeled E/N or X/Y formats (e.g. "E 247228.45 m, N 3711750.12 m" or "X -268157.33 m, Y -74178.12 m")
  const enMatch = body.match(
    /^E\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*m?\s*[,;\s]+\s*N\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*m?$/i,
  );
  if (enMatch) {
    const easting = Number(enMatch[1]);
    const northing = Number(enMatch[2]);
    const targetCrs =
      explicitCrs && explicitCrs !== "EPSG:4326" ? explicitCrs : ("EPSG:32637" as const);
    return safeProjectedToWgs84([easting, northing], targetCrs);
  }

  const xyMatch = body.match(
    /^X\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*m?\s*[,;\s]+\s*Y\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*m?$/i,
  );
  if (xyMatch) {
    const x = Number(xyMatch[1]);
    const y = Number(xyMatch[2]);
    if (explicitCrs && explicitCrs !== "EPSG:4326") {
      return safeProjectedToWgs84([x, y], explicitCrs);
    }
    if (inDamascusStereographic22780(x, y)) return safeProjectedToWgs84([x, y], "EPSG:22780");
    if (inDamascusLambert22770(x, y)) return safeProjectedToWgs84([x, y], "EPSG:22770");
    if (inDamascusUtm37N(x, y)) return safeProjectedToWgs84([x, y], "EPSG:32637");
    if (hintCrs === "EPSG:22780" || hintCrs === "EPSG:22770" || hintCrs === "EPSG:32637") {
      return safeProjectedToWgs84([x, y], hintCrs);
    }
    return null;
  }

  // 5. Bare numeric pair (comma, semicolon, or whitespace separated)
  const pairMatch = body.match(/^(-?\d+(?:\.\d+)?)\s*m?\s*[,;\s]+\s*(-?\d+(?:\.\d+)?)\s*m?$/i);
  if (!pairMatch) return null;

  const a = Number(pairMatch[1]);
  const b = Number(pairMatch[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;

  if (explicitCrs) {
    if (explicitCrs === "EPSG:4326") {
      if (inDamascusWgs84LonLat(a, b)) return { point: [a, b], detectedCrs: "EPSG:4326" };
      if (Math.abs(a) <= 90 && Math.abs(b) <= 180) {
        return { point: [b, a], detectedCrs: "EPSG:4326" };
      }
      if (Math.abs(a) <= 180 && Math.abs(b) <= 90) {
        return { point: [a, b], detectedCrs: "EPSG:4326" };
      }
      return null;
    }
    return safeProjectedToWgs84([a, b], explicitCrs);
  }

  // Projected ranges checked before degree fallback
  if (inDamascusUtm37N(a, b)) return safeProjectedToWgs84([a, b], "EPSG:32637");
  if (inDamascusStereographic22780(a, b)) return safeProjectedToWgs84([a, b], "EPSG:22780");
  if (inDamascusLambert22770(a, b)) return safeProjectedToWgs84([a, b], "EPSG:22770");

  // Degree range: default to human "lat, lon", with Damascus disjoint lon/lat auto-disambiguation
  if (Math.abs(a) <= 180 && Math.abs(b) <= 180) {
    if (inDamascusWgs84LonLat(a, b)) {
      return { point: [a, b], detectedCrs: "EPSG:4326" };
    }
    if (Math.abs(a) <= 90 && Math.abs(b) <= 180) {
      return { point: [b, a], detectedCrs: "EPSG:4326" };
    }
    if (Math.abs(a) <= 180 && Math.abs(b) <= 90) {
      return { point: [a, b], detectedCrs: "EPSG:4326" };
    }
    return null;
  }

  // Fallback to projected hintCrs for valid coordinates outside Damascus bounding heuristics
  if (hintCrs === "EPSG:32637" || hintCrs === "EPSG:22780" || hintCrs === "EPSG:22770") {
    return safeProjectedToWgs84([a, b], hintCrs);
  }

  return null;
}

/**
 * Exact WGS84 ellipsoidal inverse geodesic (Karney algorithm).
 * Bearings are clockwise from true North in `[0, 360)`.
 * `backBearingDeg` is the reverse azimuth looking back from `b` toward `a`.
 */
export function geodesicDistance(
  a: CoordPair,
  b: CoordPair,
): { meters: number; bearingDeg: number; backBearingDeg: number } {
  assertValidWgs84(a, "geodesicDistance(a)");
  assertValidWgs84(b, "geodesicDistance(b)");

  if (a[0] === b[0] && a[1] === b[1]) {
    return { meters: 0, bearingDeg: 0, backBearingDeg: 0 };
  }

  const r = WGS84_GEOD.Inverse(a[1], a[0], b[1], b[0]);
  const meters = r.s12 ?? 0;
  if (meters === 0) {
    return { meters: 0, bearingDeg: 0, backBearingDeg: 0 };
  }
  const bearingDeg = normalizeBearing(r.azi1 ?? 0);
  const backBearingDeg = normalizeBearing((r.azi2 ?? 0) + 180);
  return { meters, bearingDeg, backBearingDeg };
}

/**
 * Exact WGS84 ellipsoidal direct geodesic (COGO point projection).
 * Projects from `from` `[lon, lat]` by `distanceMeters` along clockwise true-North `bearingDeg`.
 */
export function geodesicDestination(
  from: CoordPair,
  distanceMeters: number,
  bearingDeg: number,
): CoordPair {
  assertValidWgs84(from, "geodesicDestination(from)");
  if (!Number.isFinite(distanceMeters) || !Number.isFinite(bearingDeg)) {
    throw new RangeError("Non-finite distance or bearing in geodesicDestination");
  }
  const r = WGS84_GEOD.Direct(from[1], from[0], bearingDeg, distanceMeters);
  const out: CoordPair = [r.lon2 ?? Number.NaN, r.lat2 ?? Number.NaN];
  assertFinitePair(out, "geodesicDestination(result)");
  return out;
}

export interface GeodesicSegment {
  meters: number;
  bearingDeg: number;
  midpoint: CoordPair;
}

/** Exact WGS84 ellipsoidal length, bearings, and geodesic midpoints for a polyline. */
export function geodesicLineLength(coords: CoordPair[]): {
  totalMeters: number;
  segments: GeodesicSegment[];
} {
  if (coords.length < 2) {
    for (const pt of coords) assertValidWgs84(pt, "geodesicLineLength");
    return { totalMeters: 0, segments: [] };
  }

  let totalMeters = 0;
  const segments: GeodesicSegment[] = [];

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i]!;
    const b = coords[i + 1]!;
    const { meters, bearingDeg } = geodesicDistance(a, b);
    const midpoint =
      meters === 0 ? ([a[0], a[1]] as CoordPair) : geodesicDestination(a, meters / 2, bearingDeg);
    totalMeters += meters;
    segments.push({ meters, bearingDeg, midpoint });
  }

  return { totalMeters, segments };
}

function stripClosingVertex(ring: CoordPair[]): CoordPair[] {
  if (ring.length >= 2) {
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] === last[0] && first[1] === last[1]) {
      return ring.slice(0, -1);
    }
  }
  return ring;
}

function ensureClosedRing(ring: CoordPair[]): CoordPair[] {
  if (ring.length < 2) return ring;
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  if (first[0] === last[0] && first[1] === last[1]) {
    return ring;
  }
  return [...ring, first];
}

function ringEllipsoidalMetrics(ring: CoordPair[]): { areaSqM: number; perimeterMeters: number } {
  const open = stripClosingVertex(ring);
  for (const pt of open) assertValidWgs84(pt, "geodesicPolygonArea");
  if (open.length < 3) {
    return { areaSqM: 0, perimeterMeters: 0 };
  }

  const poly = WGS84_GEOD.Polygon(false);
  for (const pt of open) {
    poly.AddPoint(pt[1], pt[0]);
  }
  const res = poly.Compute(false, true);
  return {
    areaSqM: Math.abs(res.area ?? 0),
    perimeterMeters: res.perimeter ?? 0,
  };
}

/**
 * Exact WGS84 ellipsoidal polygon area and exterior perimeter via Karney's `PolygonArea`.
 * Interior hole rings (`rings[1..]`) are subtracted accurately from the exterior ring area;
 * `perimeterMeters` and `outerSegments` reflect the exterior parcel boundary.
 */
export function geodesicPolygonArea(rings: CoordPair[][]): {
  areaSqM: number;
  perimeterMeters: number;
  outerSegments: GeodesicSegment[];
} {
  if (rings.length === 0 || rings[0]!.length < 3) {
    return { areaSqM: 0, perimeterMeters: 0, outerSegments: [] };
  }

  const outerRing = rings[0]!;
  const outer = ringEllipsoidalMetrics(outerRing);
  let holesArea = 0;
  for (let i = 1; i < rings.length; i++) {
    holesArea += ringEllipsoidalMetrics(rings[i]!).areaSqM;
  }

  const closedOuter = ensureClosedRing(outerRing);
  const { segments: outerSegments } = geodesicLineLength(closedOuter);

  return {
    areaSqM: Math.max(0, outer.areaSqM - holesArea),
    perimeterMeters: outer.perimeterMeters,
    outerSegments,
  };
}

/** Exact WGS84 ellipsoidal metrics for any supported GeoJSON geometry (1 dunum = 1,000 m²). */
export function geodesicGeometryMetrics(geometry: GeoJsonGeometry): {
  areaSqM: number;
  perimeterMeters: number;
  lengthMeters: number;
  dunums: number;
  hectares: number;
} {
  switch (geometry.type) {
    case "Point": {
      assertValidWgs84(geometry.coordinates, "geodesicGeometryMetrics(Point)");
      return { areaSqM: 0, perimeterMeters: 0, lengthMeters: 0, dunums: 0, hectares: 0 };
    }
    case "LineString": {
      const { totalMeters } = geodesicLineLength(geometry.coordinates);
      return {
        areaSqM: 0,
        perimeterMeters: 0,
        lengthMeters: totalMeters,
        dunums: 0,
        hectares: 0,
      };
    }
    case "MultiLineString": {
      let lengthMeters = 0;
      for (const line of geometry.coordinates) {
        lengthMeters += geodesicLineLength(line).totalMeters;
      }
      return { areaSqM: 0, perimeterMeters: 0, lengthMeters, dunums: 0, hectares: 0 };
    }
    case "Polygon": {
      const { areaSqM, perimeterMeters } = geodesicPolygonArea(geometry.coordinates);
      return {
        areaSqM,
        perimeterMeters,
        lengthMeters: 0,
        dunums: areaSqM / SQM_PER_DUNUM,
        hectares: areaSqM / SQM_PER_HECTARE,
      };
    }
    case "MultiPolygon": {
      let areaSqM = 0;
      let perimeterMeters = 0;
      for (const polygon of geometry.coordinates) {
        const res = geodesicPolygonArea(polygon);
        areaSqM += res.areaSqM;
        perimeterMeters += res.perimeterMeters;
      }
      return {
        areaSqM,
        perimeterMeters,
        lengthMeters: 0,
        dunums: areaSqM / SQM_PER_DUNUM,
        hectares: areaSqM / SQM_PER_HECTARE,
      };
    }
  }
}

/**
 * Compute map scale denominator (e.g. `1000` for `1:1,000`) at a given latitude and
 * MapLibre GL JS 512 px tile zoom level.
 */
export function scaleRatioAt(lat: number, zoom: number, dpi = 96): number {
  if (
    !Number.isFinite(lat) ||
    Math.abs(lat) >= 90 ||
    !Number.isFinite(zoom) ||
    !Number.isFinite(dpi) ||
    dpi <= 0
  ) {
    throw new RangeError("Invalid arguments to scaleRatioAt");
  }
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const metersPerPixel =
    (WGS84_EQUATORIAL_CIRCUMFERENCE_M * cosLat) / (MAPLIBRE_TILE_PX * 2 ** zoom);
  const screenMetersPerPixel = METERS_PER_INCH / dpi;
  return metersPerPixel / screenMetersPerPixel;
}

/**
 * Compute MapLibre GL JS 512 px tile zoom level corresponding to a target map scale
 * denominator (e.g. `500` for `1:500`, `1000` for `1:1,000`) at a given latitude.
 */
export function zoomForScaleRatio(lat: number, denominator: number, dpi = 96): number {
  if (
    !Number.isFinite(lat) ||
    Math.abs(lat) >= 90 ||
    !Number.isFinite(denominator) ||
    denominator <= 0 ||
    !Number.isFinite(dpi) ||
    dpi <= 0
  ) {
    throw new RangeError("Invalid arguments to zoomForScaleRatio");
  }
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const metersPerPixel = denominator * (METERS_PER_INCH / dpi);
  return Math.log2(
    (WGS84_EQUATORIAL_CIRCUMFERENCE_M * cosLat) / (MAPLIBRE_TILE_PX * metersPerPixel),
  );
}
