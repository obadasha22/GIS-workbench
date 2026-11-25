import { unzipSync } from "fflate";
import { detectDamascusCrs, type CoordPair, type SupportedCrs } from "@damascus/shared";
import {
  classifyRingsIntoPolygons,
  decodeBytesWithFallback,
  removeConsecutiveDuplicates,
} from "./geometry-utils";
import type {
  CadDocument,
  CadLayerInfo,
  ImportedFeature,
  ImportedGeometry,
  ParseSpatialOptions,
} from "./types";

/** Detect supported Damascus/Syria CRS from an ESRI `.prj` WKT string. */
export function detectCrsFromPrj(prjText: string): SupportedCrs | null {
  const upper = prjText.toUpperCase();
  if (!upper.trim()) return null;

  // Explicit EPSG authority codes
  if (/AUTHORITY\["EPSG"\s*,\s*"32637"\]/.test(upper)) return "EPSG:32637";
  if (/AUTHORITY\["EPSG"\s*,\s*"22780"\]/.test(upper)) return "EPSG:22780";
  if (/AUTHORITY\["EPSG"\s*,\s*"22770"\]/.test(upper)) return "EPSG:22770";
  if (/AUTHORITY\["EPSG"\s*,\s*"4326"\]/.test(upper) && !upper.includes("PROJCS[")) {
    return "EPSG:4326";
  }

  // Projected systems
  if (upper.includes("PROJCS[")) {
    if (
      upper.includes("UTM_ZONE_37N") ||
      upper.includes("UTM ZONE 37N") ||
      (upper.includes("TRANSVERSE_MERCATOR") && /CENTRAL_MERIDIAN["\s,]+39\b/.test(upper))
    ) {
      return "EPSG:32637";
    }
    if (
      upper.includes("STEREOGRAPHIC") ||
      upper.includes("LEVANT") ||
      (/LATITUDE_OF_ORIGIN["\s,]+34\.2\b/.test(upper) && /CENTRAL_MERIDIAN["\s,]+39\.15\b/.test(upper))
    ) {
      return "EPSG:22780";
    }
    if (
      upper.includes("LAMBERT") ||
      (/STANDARD_PARALLEL_1["\s,]+34\.65\b/.test(upper) && /CENTRAL_MERIDIAN["\s,]+37\.35\b/.test(upper))
    ) {
      return "EPSG:22770";
    }
    return null;
  }

  // Geographic WGS84
  if (upper.includes("GEOGCS[") && (upper.includes("WGS_1984") || upper.includes("WGS 84"))) {
    return "EPSG:4326";
  }

  return null;
}

/** Parse binary ESRI `.shp` file into an array of geometries (`null` for null-shape records). */
export function parseShpBinary(bytes: Uint8Array): Array<ImportedGeometry | null> {
  if (bytes.byteLength < 100) {
    throw new Error("Invalid Shapefile: .shp header is shorter than 100 bytes");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fileCode = view.getInt32(0, false);
  if (fileCode !== 9994) {
    throw new Error(`Invalid Shapefile header code: expected 9994, got ${fileCode}`);
  }

  const geometries: Array<ImportedGeometry | null> = [];
  let offset = 100;

  while (offset + 8 <= bytes.byteLength) {
    // Record header: record number (BE), content length in 16-bit words (BE)
    const contentWords = view.getInt32(offset + 4, false);
    const contentBytes = contentWords * 2;
    offset += 8;
    if (contentBytes < 4 || offset + contentBytes > bytes.byteLength) break;

    const shapeType = view.getInt32(offset, true);

    if (shapeType === 0) {
      geometries.push(null);
    } else if (shapeType === 1 || shapeType === 11 || shapeType === 21) {
      // Point / PointZ / PointM
      const x = view.getFloat64(offset + 4, true);
      const y = view.getFloat64(offset + 12, true);
      geometries.push(
        Number.isFinite(x) && Number.isFinite(y) ? { type: "Point", coordinates: [x, y] } : null,
      );
    } else if (shapeType === 8 || shapeType === 18 || shapeType === 28) {
      // MultiPoint / MultiPointZ / MultiPointM
      const numPoints = view.getInt32(offset + 36, true);
      const pts: CoordPair[] = [];
      let pOff = offset + 40;
      for (let i = 0; i < numPoints && pOff + 16 <= offset + contentBytes; i++) {
        const x = view.getFloat64(pOff, true);
        const y = view.getFloat64(pOff + 8, true);
        if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
        pOff += 16;
      }
      geometries.push(pts.length > 0 ? { type: "MultiPoint", coordinates: pts } : null);
    } else if (
      shapeType === 3 ||
      shapeType === 13 ||
      shapeType === 23 ||
      shapeType === 5 ||
      shapeType === 15 ||
      shapeType === 25
    ) {
      // PolyLine (3/13/23) or Polygon (5/15/25)
      const isPolygon = shapeType === 5 || shapeType === 15 || shapeType === 25;
      const numParts = view.getInt32(offset + 36, true);
      const numPoints = view.getInt32(offset + 40, true);
      const partsStart = offset + 44;
      const pointsStart = partsStart + numParts * 4;

      const partIndices: number[] = [];
      for (let p = 0; p < numParts; p++) {
        partIndices.push(view.getInt32(partsStart + p * 4, true));
      }

      const allPoints: CoordPair[] = [];
      for (let i = 0; i < numPoints; i++) {
        const pOff = pointsStart + i * 16;
        if (pOff + 16 > offset + contentBytes) break;
        const x = view.getFloat64(pOff, true);
        const y = view.getFloat64(pOff + 8, true);
        allPoints.push([x, y]);
      }

      const parts: CoordPair[][] = [];
      for (let p = 0; p < partIndices.length; p++) {
        const start = partIndices[p]!;
        const end = p + 1 < partIndices.length ? partIndices[p + 1]! : allPoints.length;
        const slice = removeConsecutiveDuplicates(allPoints.slice(start, end));
        if (slice.length >= 2) parts.push(slice);
      }

      if (isPolygon) {
        const polygons = classifyRingsIntoPolygons(parts);
        if (polygons.length === 1) {
          geometries.push({ type: "Polygon", coordinates: polygons[0]! });
        } else if (polygons.length > 1) {
          geometries.push({ type: "MultiPolygon", coordinates: polygons });
        } else {
          geometries.push(null);
        }
      } else {
        if (parts.length === 1) {
          geometries.push({ type: "LineString", coordinates: parts[0]! });
        } else if (parts.length > 1) {
          geometries.push({ type: "MultiLineString", coordinates: parts });
        } else {
          geometries.push(null);
        }
      }
    } else {
      geometries.push(null);
    }

    offset += contentBytes;
  }

  return geometries;
}

interface DbfField {
  name: string;
  type: string;
  length: number;
}

function resolveDbfEncoding(cpgText?: string, ldid?: number): string | undefined {
  if (cpgText) {
    const clean = cpgText.trim().toLowerCase();
    if (clean.includes("1256") || clean.includes("arabic")) return "windows-1256";
    if (clean.includes("utf-8") || clean.includes("utf8")) return "utf-8";
    if (clean.includes("1252")) return "windows-1252";
  }
  // dBASE LDID 0xC8 / 0x7E / 0x38 hints Arabic Windows-1256; otherwise let UTF-8->Windows-1256 fallback decide
  if (ldid === 0xc8 || ldid === 0x7e) return "windows-1256";
  return undefined;
}

/** Parse binary dBASE `.dbf` table with UTF-8 / Windows-1256 Arabic decoding. */
export function parseDbfBinary(
  bytes: Uint8Array,
  cpgText?: string,
  preferredEncoding?: string,
): Array<Record<string, unknown> | null> {
  if (bytes.byteLength < 32) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const recordCount = view.getUint32(4, true);
  const headerLength = view.getUint16(8, true);
  const recordLength = view.getUint16(10, true);
  const ldid = bytes[29] ?? 0;
  const encoding = preferredEncoding ?? resolveDbfEncoding(cpgText, ldid);

  const fields: DbfField[] = [];
  let fOff = 32;
  while (fOff + 32 <= headerLength && bytes[fOff] !== 0x0d) {
    const rawNameBytes = bytes.subarray(fOff, fOff + 11);
    const zeroIdx = rawNameBytes.indexOf(0);
    const nameSlice = zeroIdx >= 0 ? rawNameBytes.subarray(0, zeroIdx) : rawNameBytes;
    const name = decodeBytesWithFallback(nameSlice, encoding).trim();
    const type = String.fromCharCode(bytes[fOff + 11] ?? 0x43);
    const length = bytes[fOff + 16] ?? 0;
    if (name && length > 0) {
      fields.push({ name, type, length });
    }
    fOff += 32;
  }

  const rows: Array<Record<string, unknown> | null> = [];
  let rOff = headerLength;
  for (let r = 0; r < recordCount && rOff + recordLength <= bytes.byteLength; r++) {
    const deleteFlag = bytes[rOff]!;
    if (deleteFlag === 0x2a) {
      // Deleted record marker '*'
      rows.push(null);
      rOff += recordLength;
      continue;
    }

    const row: Record<string, unknown> = {};
    let cur = rOff + 1;
    for (const field of fields) {
      const slice = bytes.subarray(cur, cur + field.length);
      const rawStr = decodeBytesWithFallback(slice, encoding).replace(/\0/g, "").trim();
      cur += field.length;

      if (field.type === "N" || field.type === "F") {
        if (rawStr === "") {
          row[field.name] = null;
        } else {
          const n = Number(rawStr);
          row[field.name] = Number.isFinite(n) ? n : rawStr;
        }
      } else if (field.type === "L") {
        const up = rawStr.toUpperCase();
        row[field.name] = up === "T" || up === "Y" || up === "1";
      } else {
        row[field.name] = rawStr;
      }
    }

    rows.push(row);
    rOff += recordLength;
  }

  return rows;
}

function fileStem(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

function fileExt(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot >= 0 ? path.slice(dot + 1).toLowerCase() : "";
}

/**
 * Parse a zipped ESRI Shapefile (`.zip` containing `.shp` + optional `.dbf`, `.prj`, `.cpg`).
 */
export function parseShapefileZip(
  input: ArrayBuffer | Uint8Array,
  fileName = "layer.zip",
  options: ParseSpatialOptions = {},
): CadDocument {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const warnings: string[] = [];

  // Allow raw `.shp` binary if not starting with ZIP signature 'PK'
  const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;

  interface ShpGroup {
    layerName: string;
    shp: Uint8Array;
    dbf?: Uint8Array;
    prj?: Uint8Array;
    cpg?: Uint8Array;
  }

  const groups = new Map<string, Partial<ShpGroup> & { layerName: string }>();

  if (isZip) {
    const entries = unzipSync(bytes);
    for (const [entryPath, data] of Object.entries(entries)) {
      if (entryPath.startsWith("__MACOSX/") || entryPath.endsWith("/")) continue;
      const ext = fileExt(entryPath);
      if (ext !== "shp" && ext !== "dbf" && ext !== "prj" && ext !== "cpg") continue;
      const key = entryPath.slice(0, -(ext.length + 1)).toLowerCase();
      const stem = fileStem(entryPath);
      let g = groups.get(key);
      if (!g) {
        g = { layerName: stem };
        groups.set(key, g);
      }
      g[ext] = data;
    }
  } else {
    groups.set("root", { layerName: fileStem(fileName), shp: bytes });
  }

  const shpGroups = [...groups.values()].filter((g): g is ShpGroup => g.shp !== undefined);
  if (shpGroups.length === 0) {
    throw new Error(`No .shp file found inside ${fileName}`);
  }

  const features: ImportedFeature[] = [];
  const layers: CadLayerInfo[] = [];
  const crsSamples: CoordPair[] = [];
  let prjCrs: SupportedCrs | null = null;
  let counter = 0;

  for (const group of shpGroups) {
    const geoms = parseShpBinary(group.shp);
    const cpgText = group.cpg ? decodeBytesWithFallback(group.cpg) : undefined;
    const attrs = group.dbf ? parseDbfBinary(group.dbf, cpgText, options.encoding) : [];

    if (group.prj && !prjCrs) {
      const prjText = decodeBytesWithFallback(group.prj);
      prjCrs = detectCrsFromPrj(prjText);
      if (!prjCrs) {
        warnings.push(`Unrecognized .prj definition for layer "${group.layerName}"; using coordinate auto-detection.`);
      }
    }

    let layerCount = 0;
    for (let i = 0; i < geoms.length; i++) {
      const geom = geoms[i];
      if (!geom) continue;
      const row = attrs[i] ?? {};
      if (attrs.length > i && attrs[i] === null) continue; // deleted DBF row

      counter += 1;
      layerCount += 1;

      // Capture sample coordinate for fallback CRS auto-detection
      if (geom.type === "Point") {
        crsSamples.push([geom.coordinates[0]!, geom.coordinates[1]!]);
      } else if (geom.type === "LineString" && geom.coordinates[0]) {
        crsSamples.push([geom.coordinates[0][0]!, geom.coordinates[0][1]!]);
      } else if (geom.type === "Polygon" && geom.coordinates[0]?.[0]) {
        crsSamples.push([geom.coordinates[0][0][0]!, geom.coordinates[0][0][1]!]);
      } else if (geom.type === "MultiPolygon" && geom.coordinates[0]?.[0]?.[0]) {
        crsSamples.push([geom.coordinates[0][0][0][0]!, geom.coordinates[0][0][0][1]!]);
      } else if (geom.type === "MultiLineString" && geom.coordinates[0]?.[0]) {
        crsSamples.push([geom.coordinates[0][0][0]!, geom.coordinates[0][0][1]!]);
      } else if (geom.type === "MultiPoint" && geom.coordinates[0]) {
        crsSamples.push([geom.coordinates[0][0]!, geom.coordinates[0][1]!]);
      }

      features.push({
        id: `shp-${counter}`,
        sourceLayer: group.layerName,
        geometry: geom,
        properties: { ...row },
        entityType: geom.type.toUpperCase(),
      });
    }

    layers.push({
      name: group.layerName,
      color: "#037E87",
      frozen: false,
      off: false,
      entityCount: layerCount,
      defaultSelected: true,
    });
  }

  const detectedCrs = prjCrs
    ? { crs: prjCrs, confidence: "high" as const }
    : detectDamascusCrs(crsSamples);

  return {
    format: "shp",
    fileName,
    layers,
    features,
    textEntities: [],
    detectedCrs,
    currentCrs: detectedCrs.crs,
    outOfRegionCount: 0,
    warnings,
  };
}
