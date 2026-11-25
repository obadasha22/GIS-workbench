import { fromWgs84, type CoordPair } from "@damascus/shared";
import { ensureRingWinding, geometryCentroid } from "./geometry-utils";
import type { ExportDxfOptions, ExportFeatureInput, ImportedGeometry } from "./types";

function normalizeForExport(geometry: ImportedGeometry): ImportedGeometry {
  switch (geometry.type) {
    case "Polygon":
      return {
        type: "Polygon",
        coordinates: geometry.coordinates.map((ring, idx) =>
          ensureRingWinding(
            ring.map((p) => [p[0]!, p[1]!] as CoordPair),
            idx === 0,
          ),
        ),
      };
    case "MultiPolygon":
      return {
        type: "MultiPolygon",
        coordinates: geometry.coordinates.map((poly) =>
          poly.map((ring, idx) =>
            ensureRingWinding(
              ring.map((p) => [p[0]!, p[1]!] as CoordPair),
              idx === 0,
            ),
          ),
        ),
      };
    default:
      return geometry;
  }
}

function resolveFeatureLabel(feature: ExportFeatureInput): string {
  if (feature.textLabel && feature.textLabel.trim()) return feature.textLabel.trim();
  const props = feature.properties ?? {};
  for (const key of ["parcelCode", "name", "title", "label", "code"]) {
    const val = props[key];
    if (typeof val === "string" && val.trim()) return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return "";
}

/**
 * Export features to an RFC 7946 GeoJSON `FeatureCollection` string.
 */
export function exportGeoJson(
  features: readonly ExportFeatureInput[],
  layerName?: string,
): string {
  const collection: Record<string, unknown> = {
    type: "FeatureCollection",
    ...(layerName ? { name: layerName } : {}),
    features: features.map((f, idx) => ({
      type: "Feature",
      id: f.id ?? `feature-${idx + 1}`,
      properties: {
        ...(f.properties ?? {}),
        ...(f.sourceLayer && !(f.properties && "layer" in f.properties)
          ? { layer: f.sourceLayer }
          : {}),
      },
      geometry: normalizeForExport(f.geometry),
    })),
  };

  return JSON.stringify(collection, null, 2);
}

function sanitizeDxfLayerName(name: string): string {
  const cleaned = name.replace(/[<>/\\":;?*|=`,]/g, "_").trim();
  return cleaned || "0";
}

function dxfPair(code: number, value: string | number): string {
  return `${code}\n${value}\n`;
}

function formatNum(n: number): string {
  return Number.isFinite(n) ? n.toFixed(4) : "0.0000";
}

function emitDxfPolyline(
  lines: string[],
  layer: string,
  pts: readonly CoordPair[],
  closed: boolean,
): void {
  const verts = closed && pts.length >= 2 && pts[0]![0] === pts[pts.length - 1]![0] && pts[0]![1] === pts[pts.length - 1]![1]
    ? pts.slice(0, -1)
    : pts;
  if (verts.length < 2) return;

  lines.push(dxfPair(0, "LWPOLYLINE"));
  lines.push(dxfPair(8, layer));
  lines.push(dxfPair(90, verts.length));
  lines.push(dxfPair(70, closed ? 1 : 0));
  for (const [x, y] of verts) {
    lines.push(dxfPair(10, formatNum(x)));
    lines.push(dxfPair(20, formatNum(y)));
  }
}

function emitDxfPoint(lines: string[], layer: string, pt: CoordPair): void {
  lines.push(dxfPair(0, "POINT"));
  lines.push(dxfPair(8, layer));
  lines.push(dxfPair(10, formatNum(pt[0])));
  lines.push(dxfPair(20, formatNum(pt[1])));
}

function emitDxfText(lines: string[], layer: string, pt: CoordPair, text: string): void {
  const clean = text.replace(/[\r\n]+/g, " ").trim();
  if (!clean) return;
  lines.push(dxfPair(0, "TEXT"));
  lines.push(dxfPair(8, layer));
  lines.push(dxfPair(10, formatNum(pt[0])));
  lines.push(dxfPair(20, formatNum(pt[1])));
  lines.push(dxfPair(40, "2.5"));
  lines.push(dxfPair(1, clean));
}

/**
 * Export WGS84 features to a valid ASCII DXF document projected into a metric Syrian CRS
 * (`EPSG:32637`, `EPSG:22770`, or `EPSG:22780`) with closed `LWPOLYLINE`, `POINT`, and `TEXT` labels.
 */
export function exportDxf(
  features: readonly ExportFeatureInput[],
  options: ExportDxfOptions,
): string {
  const defaultLayer = sanitizeDxfLayerName(options.layerName || "EXPORT");
  const layerNames = new Set<string>([defaultLayer]);
  const entities: string[] = [];

  const proj = (pt: readonly number[]): CoordPair =>
    fromWgs84([pt[0]!, pt[1]!], options.crs);

  for (const feature of features) {
    const layer = sanitizeDxfLayerName(feature.sourceLayer || defaultLayer);
    layerNames.add(layer);
    const label = resolveFeatureLabel(feature);
    const geom = feature.geometry;

    switch (geom.type) {
      case "Point": {
        const pt = proj(geom.coordinates);
        emitDxfPoint(entities, layer, pt);
        if (label) emitDxfText(entities, layer, pt, label);
        break;
      }
      case "MultiPoint": {
        for (const c of geom.coordinates) {
          const pt = proj(c);
          emitDxfPoint(entities, layer, pt);
        }
        if (label && geom.coordinates[0]) {
          emitDxfText(entities, layer, proj(geom.coordinates[0]), label);
        }
        break;
      }
      case "LineString": {
        const pts = geom.coordinates.map(proj);
        emitDxfPolyline(entities, layer, pts, false);
        if (label && pts.length > 0) {
          emitDxfText(entities, layer, pts[Math.floor(pts.length / 2)]!, label);
        }
        break;
      }
      case "MultiLineString": {
        for (const line of geom.coordinates) {
          emitDxfPolyline(entities, layer, line.map(proj), false);
        }
        if (label && geom.coordinates[0]?.[0]) {
          emitDxfText(entities, layer, proj(geom.coordinates[0][0]), label);
        }
        break;
      }
      case "Polygon": {
        for (const ring of geom.coordinates) {
          emitDxfPolyline(entities, layer, ring.map(proj), true);
        }
        if (label) {
          const centroid = proj(geometryCentroid(geom));
          emitDxfText(entities, layer, centroid, label);
        }
        break;
      }
      case "MultiPolygon": {
        for (const poly of geom.coordinates) {
          for (const ring of poly) {
            emitDxfPolyline(entities, layer, ring.map(proj), true);
          }
        }
        if (label) {
          const centroid = proj(geometryCentroid(geom));
          emitDxfText(entities, layer, centroid, label);
        }
        break;
      }
    }
  }

  const out: string[] = [];
  // HEADER section (AC1021 = AutoCAD 2007 UTF-8 native support)
  out.push(dxfPair(0, "SECTION"));
  out.push(dxfPair(2, "HEADER"));
  out.push(dxfPair(9, "$ACADVER"));
  out.push(dxfPair(1, "AC1021"));
  out.push(dxfPair(9, "$DWGCODEPAGE"));
  out.push(dxfPair(3, "UTF-8"));
  out.push(dxfPair(9, "$INSUNITS"));
  out.push(dxfPair(70, 6)); // Meters
  out.push(dxfPair(0, "ENDSEC"));

  // TABLES section -> LAYER table
  out.push(dxfPair(0, "SECTION"));
  out.push(dxfPair(2, "TABLES"));
  out.push(dxfPair(0, "TABLE"));
  out.push(dxfPair(2, "LAYER"));
  out.push(dxfPair(70, layerNames.size));
  for (const layerName of layerNames) {
    out.push(dxfPair(0, "LAYER"));
    out.push(dxfPair(2, layerName));
    out.push(dxfPair(70, 0));
    out.push(dxfPair(62, 7));
    out.push(dxfPair(6, "CONTINUOUS"));
  }
  out.push(dxfPair(0, "ENDTAB"));
  out.push(dxfPair(0, "ENDSEC"));

  // ENTITIES section
  out.push(dxfPair(0, "SECTION"));
  out.push(dxfPair(2, "ENTITIES"));
  out.push(...entities);
  out.push(dxfPair(0, "ENDSEC"));
  out.push(dxfPair(0, "EOF"));

  return out.join("");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatKmlCoords(coords: readonly (readonly number[])[]): string {
  return coords.map((p) => `${p[0]!},${p[1]!},0`).join(" ");
}

function geometryToKml(geom: ImportedGeometry): string {
  switch (geom.type) {
    case "Point":
      return `<Point><coordinates>${geom.coordinates[0]!},${geom.coordinates[1]!},0</coordinates></Point>`;
    case "MultiPoint":
      return `<MultiGeometry>${geom.coordinates
        .map((p) => `<Point><coordinates>${p[0]!},${p[1]!},0</coordinates></Point>`)
        .join("")}</MultiGeometry>`;
    case "LineString":
      return `<LineString><coordinates>${formatKmlCoords(geom.coordinates)}</coordinates></LineString>`;
    case "MultiLineString":
      return `<MultiGeometry>${geom.coordinates
        .map((line) => `<LineString><coordinates>${formatKmlCoords(line)}</coordinates></LineString>`)
        .join("")}</MultiGeometry>`;
    case "Polygon": {
      const outer = geom.coordinates[0];
      if (!outer) return "";
      const innerXml = geom.coordinates
        .slice(1)
        .map(
          (hole) =>
            `<innerBoundaryIs><LinearRing><coordinates>${formatKmlCoords(hole)}</coordinates></LinearRing></innerBoundaryIs>`,
        )
        .join("");
      return `<Polygon><outerBoundaryIs><LinearRing><coordinates>${formatKmlCoords(outer)}</coordinates></LinearRing></outerBoundaryIs>${innerXml}</Polygon>`;
    }
    case "MultiPolygon":
      return `<MultiGeometry>${geom.coordinates
        .map((poly) => geometryToKml({ type: "Polygon", coordinates: poly }))
        .join("")}</MultiGeometry>`;
  }
}

/**
 * Export WGS84 features to a valid KML 2.2 XML string with `<Placemark>` and `<ExtendedData>`.
 */
export function exportKml(
  features: readonly ExportFeatureInput[],
  documentName = "Damascus GIS Export",
): string {
  const placemarks: string[] = [];

  for (let i = 0; i < features.length; i++) {
    const f = features[i]!;
    const props = f.properties ?? {};
    const label = resolveFeatureLabel(f) || f.id || `Feature ${i + 1}`;
    const description = typeof props.description === "string" ? props.description : "";

    const dataEntries = Object.entries(props)
      .filter(([_k, v]) => v !== undefined && v !== null)
      .map(([k, v]) => {
        const strVal = typeof v === "object" ? JSON.stringify(v) : String(v);
        return `        <Data name="${escapeXml(k)}"><value>${escapeXml(strVal)}</value></Data>`;
      });

    const extXml =
      dataEntries.length > 0
        ? `\n      <ExtendedData>\n${dataEntries.join("\n")}\n      </ExtendedData>`
        : "";
    const descXml = description
      ? `\n      <description>${escapeXml(description)}</description>`
      : "";
    const geomXml = geometryToKml(normalizeForExport(f.geometry));

    placemarks.push(
      `    <Placemark id="${escapeXml(f.id ?? `pm-${i + 1}`)}">\n` +
        `      <name>${escapeXml(label)}</name>${descXml}${extXml}\n` +
        `      ${geomXml}\n` +
        `    </Placemark>`,
    );
  }

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<kml xmlns="http://www.opengis.net/kml/2.2">\n` +
    `  <Document>\n` +
    `    <name>${escapeXml(documentName)}</name>\n` +
    `${placemarks.join("\n")}\n` +
    `  </Document>\n` +
    `</kml>\n`
  );
}

function escapeCsvCell(value: unknown): string {
  if (value === undefined || value === null) return "";
  const str = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (str.includes('"') || str.includes(",") || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Export WGS84 features to a UTF-8 BOM (`\uFEFF`) CSV with centroid WGS84 (`lng`, `lat`)
 * and UTM 37N (`utm37n_e`, `utm37n_n`) coordinates plus all attribute columns
 * (opens cleanly in Arabic Microsoft Excel).
 */
export function exportCsv(
  features: readonly ExportFeatureInput[],
  columns?: readonly string[],
): string {
  const fixedCols = ["id", "layer", "geometry_type", "lng", "lat", "utm37n_e", "utm37n_n"];
  let attrCols: string[];

  if (columns && columns.length > 0) {
    attrCols = [...columns].filter((c) => !fixedCols.includes(c));
  } else {
    const discovered = new Set<string>();
    for (const f of features) {
      for (const key of Object.keys(f.properties ?? {})) {
        if (!fixedCols.includes(key)) discovered.add(key);
      }
    }
    attrCols = [...discovered];
  }

  const header = [...fixedCols, ...attrCols];
  const rows: string[] = [header.map(escapeCsvCell).join(",")];

  for (let i = 0; i < features.length; i++) {
    const f = features[i]!;
    const centroid = geometryCentroid(f.geometry);
    let utmE = "";
    let utmN = "";
    try {
      const [e, n] = fromWgs84(centroid, "EPSG:32637");
      utmE = e.toFixed(2);
      utmN = n.toFixed(2);
    } catch {
      // Leave UTM empty if centroid is out of range
    }

    const baseVals: unknown[] = [
      f.id ?? `feature-${i + 1}`,
      f.sourceLayer ?? (typeof f.properties?.layer === "string" ? f.properties.layer : ""),
      f.geometry.type,
      centroid[0].toFixed(7),
      centroid[1].toFixed(7),
      utmE,
      utmN,
    ];
    const attrVals = attrCols.map((col) => f.properties?.[col] ?? "");
    rows.push([...baseVals, ...attrVals].map(escapeCsvCell).join(","));
  }

  return `\uFEFF${rows.join("\r\n")}\r\n`;
}
