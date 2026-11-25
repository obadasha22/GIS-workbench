import { parseCsv } from "./csv";
import { parseDwgInWorker } from "./dwg-adapter";
import { parseDxf } from "./dxf";
import { parseGeoJson } from "./geojson";
import { parseKml, parseKmz } from "./kml";
import { postprocessDocument } from "./postprocess";
import { parseShapefileZip } from "./shapefile";
import type {
  BinaryInput,
  CadDocument,
  ImportFormat,
  ParseSpatialOptions,
} from "./types";

export * from "./types";
export { parseDxf } from "./dxf";
export {
  mapLibreDwgToCadDocument,
  parseDwgInWorker,
  type DwgEntityLike,
  type DwgLayerLike,
  type LibreDwgDatabaseLike,
} from "./dwg-adapter";
export {
  detectCrsFromPrj,
  parseDbfBinary,
  parseShapefileZip,
  parseShpBinary,
} from "./shapefile";
export { parseKml, parseKmz } from "./kml";
export { parseGeoJson } from "./geojson";
export { parseCsv, parseWktGeometry } from "./csv";
export { DAMASCUS_REGION_BBOX, postprocessDocument } from "./postprocess";
export { exportCsv, exportDxf, exportGeoJson, exportKml } from "./exporters";

/** Detect the spatial file format from its filename extension. */
export function detectImportFormat(fileName: string): ImportFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".dwg")) return "dwg";
  if (lower.endsWith(".dxf")) return "dxf";
  if (lower.endsWith(".zip") || lower.endsWith(".shp")) return "shp";
  if (lower.endsWith(".kml")) return "kml";
  if (lower.endsWith(".kmz")) return "kmz";
  if (lower.endsWith(".geojson") || lower.endsWith(".json")) return "geojson";
  if (lower.endsWith(".csv") || lower.endsWith(".tsv")) return "csv";
  return null;
}

async function toArrayBuffer(input: BinaryInput): Promise<ArrayBuffer> {
  if (typeof input === "string") {
    const encoded = new TextEncoder().encode(input);
    return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  }
  if (input instanceof ArrayBuffer) {
    return input;
  }
  if (input instanceof Uint8Array) {
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    return copy.buffer;
  }
  // File or Blob
  return input.arrayBuffer();
}

/**
 * Unified spatial file parser dispatcher supporting `.dwg` (lazy isolated Web Worker),
 * `.dxf`, Shapefile `.zip`, `.kml`, `.kmz`, `.geojson`, and `.csv`/`.tsv`.
 */
export async function parseSpatialFile(
  fileOrBuffer: BinaryInput,
  fileName: string,
  options: ParseSpatialOptions = {},
): Promise<CadDocument> {
  const format = detectImportFormat(fileName);
  if (!format) {
    throw new Error(`Unsupported spatial file format: ${fileName}`);
  }

  let doc: CadDocument;

  switch (format) {
    case "dwg": {
      const buf = await toArrayBuffer(fileOrBuffer);
      doc = options.dwgParser
        ? await options.dwgParser(buf, fileName, options)
        : await parseDwgInWorker(buf, fileName, options);
      break;
    }
    case "dxf": {
      const payload = typeof fileOrBuffer === "string" ? fileOrBuffer : await toArrayBuffer(fileOrBuffer);
      doc = parseDxf(payload, fileName, options);
      break;
    }
    case "shp": {
      const buf = await toArrayBuffer(fileOrBuffer);
      doc = parseShapefileZip(buf, fileName, options);
      break;
    }
    case "kml": {
      const payload = typeof fileOrBuffer === "string" ? fileOrBuffer : await toArrayBuffer(fileOrBuffer);
      doc = parseKml(payload, fileName, options);
      break;
    }
    case "kmz": {
      const buf = await toArrayBuffer(fileOrBuffer);
      doc = parseKmz(buf, fileName, options);
      break;
    }
    case "geojson": {
      const payload = typeof fileOrBuffer === "string" ? fileOrBuffer : await toArrayBuffer(fileOrBuffer);
      doc = parseGeoJson(payload, fileName, options);
      break;
    }
    case "csv": {
      const payload = typeof fileOrBuffer === "string" ? fileOrBuffer : await toArrayBuffer(fileOrBuffer);
      doc = parseCsv(payload, fileName, options);
      break;
    }
  }

  if (options.postprocess) {
    const postOpts = options.postprocess === true ? {} : options.postprocess;
    return postprocessDocument(doc, {
      sourceCrs: options.sourceCrs,
      ...postOpts,
    });
  }

  return doc;
}
