import { detectDamascusCrs, toWgs84, type CoordPair, type SupportedCrs } from "@damascus/shared";
import {
  collectGeometryCoords,
  decodeBytesWithFallback,
  ensureRingWinding,
  mapGeometryCoords,
  removeConsecutiveDuplicates,
} from "./geometry-utils";
import type {
  CadDocument,
  CadLayerInfo,
  ImportedFeature,
  ImportedGeometry,
  ParseSpatialOptions,
} from "./types";

const X_COLUMN_NAMES = new Set([
  "lng",
  "lon",
  "long",
  "longitude",
  "x",
  "easting",
  "east",
  "x_coord",
  "coord_x",
  "utm_e",
  "utm_x",
  "خط_الطول",
  "خط الطول",
  "س",
]);

const Y_COLUMN_NAMES = new Set([
  "lat",
  "latitude",
  "y",
  "northing",
  "north",
  "y_coord",
  "coord_y",
  "utm_n",
  "utm_y",
  "خط_العرض",
  "خط العرض",
  "ص",
]);

const WKT_COLUMN_NAMES = new Set(["geometry", "wkt", "geom", "the_geom", "shape"]);

function detectDelimiter(headerLine: string): string {
  // Count delimiter occurrences outside quotes
  const counts: Record<string, number> = { ",": 0, "\t": 0, ";": 0 };
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i]!;
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch in counts) counts[ch] = (counts[ch] ?? 0) + 1;
  }
  if ((counts["\t"] ?? 0) > (counts[","] ?? 0) && (counts["\t"] ?? 0) >= (counts[";"] ?? 0)) {
    return "\t";
  }
  if ((counts[";"] ?? 0) > (counts[","] ?? 0)) {
    return ";";
  }
  return ",";
}

/** RFC 4180 CSV/TSV parser supporting quoted fields, embedded newlines, and escaped `""`. */
function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function parseCoordTupleList(segment: string): CoordPair[] {
  const out: CoordPair[] = [];
  for (const part of segment.split(",")) {
    const nums = part
      .trim()
      .split(/\s+/)
      .map((s) => Number.parseFloat(s));
    if (nums.length >= 2 && Number.isFinite(nums[0]) && Number.isFinite(nums[1])) {
      out.push([nums[0]!, nums[1]!]);
    }
  }
  return out;
}

function splitTopLevelGroups(body: string): string[] {
  const groups: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch === "(") {
      if (depth === 0) start = i + 1;
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        groups.push(body.slice(start, i));
        start = -1;
      }
    }
  }
  return groups;
}

/** Pure TypeScript WKT geometry parser (POINT, MULTIPOINT, LINESTRING, MULTILINESTRING, POLYGON, MULTIPOLYGON). */
export function parseWktGeometry(wktRaw: string): ImportedGeometry | null {
  const trimmed = wktRaw.trim().replace(/^SRID=\d+;\s*/i, "");
  const match = trimmed.match(
    /^(POINT|MULTIPOINT|LINESTRING|MULTILINESTRING|POLYGON|MULTIPOLYGON)(?:\s+(?:ZM|Z|M))?\s*\(([\s\S]*)\)$/i,
  );
  if (!match) return null;

  const type = match[1]!.toUpperCase();
  const body = match[2]!.trim();

  if (type === "POINT") {
    const pts = parseCoordTupleList(body);
    return pts[0] ? { type: "Point", coordinates: pts[0] } : null;
  }

  if (type === "MULTIPOINT") {
    const cleaned = body.replace(/[()]/g, "");
    const pts = parseCoordTupleList(cleaned);
    return pts.length > 0 ? { type: "MultiPoint", coordinates: pts } : null;
  }

  if (type === "LINESTRING") {
    const pts = removeConsecutiveDuplicates(parseCoordTupleList(body));
    return pts.length >= 2 ? { type: "LineString", coordinates: pts } : null;
  }

  if (type === "MULTILINESTRING") {
    const lines = splitTopLevelGroups(body)
      .map((g) => removeConsecutiveDuplicates(parseCoordTupleList(g)))
      .filter((l) => l.length >= 2);
    return lines.length > 0 ? { type: "MultiLineString", coordinates: lines } : null;
  }

  if (type === "POLYGON") {
    const rings = splitTopLevelGroups(body)
      .map((g, idx) => ensureRingWinding(parseCoordTupleList(g), idx === 0))
      .filter((r) => r.length >= 4);
    return rings.length > 0 ? { type: "Polygon", coordinates: rings } : null;
  }

  if (type === "MULTIPOLYGON") {
    const polys = splitTopLevelGroups(body)
      .map((polyBody) =>
        splitTopLevelGroups(polyBody)
          .map((g, idx) => ensureRingWinding(parseCoordTupleList(g), idx === 0))
          .filter((r) => r.length >= 4),
      )
      .filter((p) => p.length > 0);
    return polys.length > 0 ? { type: "MultiPolygon", coordinates: polys } : null;
  }

  return null;
}

function fileStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

function parseArabicNumericString(val: string): number {
  const normalized = val
    .trim()
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".");
  return Number.parseFloat(normalized);
}

/**
 * Parse UTF-8/BOM CSV or TSV with quoted fields, auto-detecting X/Y or WKT geometry columns,
 * and projecting from `options.sourceCrs` (or auto-detected Damascus CRS) into WGS84 (`EPSG:4326`).
 */
export function parseCsv(
  input: string | ArrayBuffer | Uint8Array,
  fileName = "data.csv",
  options: ParseSpatialOptions = {},
): CadDocument {
  const text =
    typeof input === "string"
      ? input.replace(/^\uFEFF/, "")
      : decodeBytesWithFallback(
          input instanceof Uint8Array ? input : new Uint8Array(input),
          options.encoding,
        );

  const firstNewline = text.search(/\r?\n/);
  const firstLine = firstNewline >= 0 ? text.slice(0, firstNewline) : text;
  const delimiter = detectDelimiter(firstLine);
  const rows = parseCsvRows(text, delimiter);

  if (rows.length < 2) {
    throw new Error("CSV file must include a header row and at least one data row");
  }

  const headers = rows[0]!.map((h) => h.trim());
  const normalizedHeaders = headers.map((h) => h.toLowerCase());

  const wktIdx = normalizedHeaders.findIndex((h) => WKT_COLUMN_NAMES.has(h));
  const xIdx = normalizedHeaders.findIndex((h) => X_COLUMN_NAMES.has(h));
  const yIdx = normalizedHeaders.findIndex((h) => Y_COLUMN_NAMES.has(h));

  if (wktIdx < 0 && (xIdx < 0 || yIdx < 0)) {
    throw new Error(
      "Could not detect coordinate columns (lng/lon/x/easting & lat/y/northing) or WKT geometry column in CSV",
    );
  }

  const layerName = fileStem(fileName) || "CSV";
  const warnings: string[] = [];
  const rawFeatures: Array<{
    id: string;
    geometry: ImportedGeometry;
    properties: Record<string, unknown>;
    textLabel?: string;
    rawCoords: CoordPair[];
  }> = [];
  const crsSamples: CoordPair[] = [];
  let skippedRows = 0;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    const props: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c]!;
      if (!key) continue;
      props[key] = (row[c] ?? "").trim();
    }

    let geom: ImportedGeometry | null = null;
    if (wktIdx >= 0 && row[wktIdx]?.trim()) {
      geom = parseWktGeometry(row[wktIdx]!);
    }
    if (!geom && xIdx >= 0 && yIdx >= 0) {
      const x = parseArabicNumericString(row[xIdx] ?? "");
      const y = parseArabicNumericString(row[yIdx] ?? "");
      if (Number.isFinite(x) && Number.isFinite(y)) {
        geom = { type: "Point", coordinates: [x, y] };
      }
    }

    if (!geom) {
      skippedRows += 1;
      continue;
    }

    const rawCoords = collectGeometryCoords(geom);
    if (rawCoords[0]) crsSamples.push(rawCoords[0]);

    const label =
      typeof props.name === "string" && props.name
        ? props.name
        : typeof props.parcelCode === "string" && props.parcelCode
          ? props.parcelCode
          : undefined;

    rawFeatures.push({
      id: `csv-${r}`,
      geometry: geom,
      properties: props,
      textLabel: label,
      rawCoords,
    });
  }

  if (skippedRows > 0) {
    warnings.push(`Skipped ${skippedRows} CSV rows with missing or invalid coordinates.`);
  }

  const explicitCrs: SupportedCrs | null =
    options.sourceCrs && options.sourceCrs !== "auto" ? options.sourceCrs : null;
  const autoDetected = detectDamascusCrs(crsSamples);
  const allLookGeographic =
    crsSamples.length > 0 &&
    crsSamples.every((pt) => Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90);
  const detectedCrs = explicitCrs
    ? { crs: explicitCrs, confidence: "high" as const }
    : autoDetected.crs !== "local"
      ? autoDetected
      : allLookGeographic
        ? { crs: "EPSG:4326" as const, confidence: "high" as const }
        : autoDetected;

  const projectFrom: SupportedCrs | null =
    detectedCrs.crs !== "local" ? detectedCrs.crs : null;

  const features: ImportedFeature[] = rawFeatures.map((rf) => {
    const geometry =
      projectFrom && projectFrom !== "EPSG:4326"
        ? mapGeometryCoords(rf.geometry, (pt) => toWgs84(pt, projectFrom))
        : rf.geometry;

    return {
      id: rf.id,
      sourceLayer: layerName,
      geometry,
      properties: rf.properties,
      textLabel: rf.textLabel,
      entityType: geometry.type.toUpperCase(),
      rawCoords: rf.rawCoords,
    };
  });

  const layers: CadLayerInfo[] = [
    {
      name: layerName,
      color: "#037E87",
      frozen: false,
      off: false,
      entityCount: features.length,
      defaultSelected: true,
    },
  ];

  return {
    format: "csv",
    fileName,
    layers,
    features,
    textEntities: [],
    detectedCrs,
    currentCrs: projectFrom ? "EPSG:4326" : detectedCrs.crs,
    outOfRegionCount: 0,
    warnings,
  };
}
