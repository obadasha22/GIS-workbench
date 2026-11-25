import { unzipSync } from "fflate";
import type { CoordPair } from "@damascus/shared";
import {
  decodeBytesWithFallback,
  ensureRingWinding,
  removeConsecutiveDuplicates,
} from "./geometry-utils";
import type {
  CadDocument,
  CadLayerInfo,
  ImportedFeature,
  ImportedGeometry,
  ParseSpatialOptions,
} from "./types";

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  text: string;
  children: XmlNode[];
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseAttributes(attrStr: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrStr)) !== null) {
    const key = m[1]!;
    const val = m[2] ?? m[3] ?? "";
    attrs[key] = decodeXmlEntities(val);
  }
  return attrs;
}

/**
 * Lightweight pure-TS XML parser for KML documents (works identically in Node and Browser).
 */
function parseXml(xml: string): XmlNode {
  const root: XmlNode = { tag: "__root__", attrs: {}, text: "", children: [] };
  const stack: XmlNode[] = [root];

  // Strip XML comments & processing instructions while keeping CDATA intact
  const cleaned = xml
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?[\s\S]*?\?>/g, "");

  const tokenRe = /<!\[CDATA\[[\s\S]*?\]\]>|<\/?[\w:-]+(?:\s+[^<>]*?)?\s*\/?>|[^<]+/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(cleaned)) !== null) {
    const token = match[0];
    const current = stack[stack.length - 1]!;

    if (token.startsWith("<![CDATA[")) {
      current.text += token.slice(9, -3);
      continue;
    }

    if (token.startsWith("</")) {
      const closingName = token.slice(2, -1).trim().split(":").pop()!.toLowerCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i]!.tag === closingName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    if (token.startsWith("<")) {
      const selfClosing = token.endsWith("/>");
      const inner = token.slice(1, selfClosing ? -2 : -1).trim();
      const spaceIdx = inner.search(/\s/);
      const rawTag = spaceIdx >= 0 ? inner.slice(0, spaceIdx) : inner;
      const attrStr = spaceIdx >= 0 ? inner.slice(spaceIdx + 1) : "";
      const tag = rawTag.split(":").pop()!.toLowerCase();

      const node: XmlNode = {
        tag,
        attrs: parseAttributes(attrStr),
        text: "",
        children: [],
      };
      current.children.push(node);
      if (!selfClosing) {
        stack.push(node);
      }
      continue;
    }

    current.text += decodeXmlEntities(token);
  }

  return root;
}

function findChild(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

function findChildren(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((c) => c.tag === tag);
}

function childText(node: XmlNode, tag: string): string {
  return (findChild(node, tag)?.text ?? "").trim();
}

function parseKmlCoordinates(coordText: string): CoordPair[] {
  const tuples = coordText.trim().split(/\s+/);
  const out: CoordPair[] = [];
  for (const tuple of tuples) {
    if (!tuple) continue;
    const parts = tuple.split(",");
    if (parts.length < 2) continue;
    const lon = Number.parseFloat(parts[0]!);
    const lat = Number.parseFloat(parts[1]!);
    if (Number.isFinite(lon) && Number.isFinite(lat)) {
      out.push([lon, lat]);
    }
  }
  return out;
}

function extractGeometries(node: XmlNode): ImportedGeometry[] {
  const out: ImportedGeometry[] = [];

  for (const child of node.children) {
    if (child.tag === "point") {
      const coords = parseKmlCoordinates(childText(child, "coordinates"));
      if (coords[0]) out.push({ type: "Point", coordinates: coords[0] });
    } else if (child.tag === "linestring") {
      const coords = removeConsecutiveDuplicates(parseKmlCoordinates(childText(child, "coordinates")));
      if (coords.length >= 2) out.push({ type: "LineString", coordinates: coords });
    } else if (child.tag === "polygon") {
      const outerNode = findChild(child, "outerboundaryis");
      const outerRingNode = outerNode ? findChild(outerNode, "linearring") : undefined;
      if (!outerRingNode) continue;
      const outerCoords = parseKmlCoordinates(childText(outerRingNode, "coordinates"));
      const outer = ensureRingWinding(outerCoords, true);
      if (outer.length < 4) continue;

      const rings: CoordPair[][] = [outer];
      for (const inner of findChildren(child, "innerboundaryis")) {
        const innerRingNode = findChild(inner, "linearring");
        if (!innerRingNode) continue;
        const innerCoords = parseKmlCoordinates(childText(innerRingNode, "coordinates"));
        const hole = ensureRingWinding(innerCoords, false);
        if (hole.length >= 4) rings.push(hole);
      }
      out.push({ type: "Polygon", coordinates: rings });
    } else if (child.tag === "multigeometry") {
      const parts = extractGeometries(child);
      if (parts.length === 0) continue;
      if (parts.every((g) => g.type === "Polygon")) {
        out.push({
          type: "MultiPolygon",
          coordinates: parts.map((g) => (g.type === "Polygon" ? g.coordinates : [])),
        });
      } else if (parts.every((g) => g.type === "LineString")) {
        out.push({
          type: "MultiLineString",
          coordinates: parts.map((g) => (g.type === "LineString" ? g.coordinates : [])),
        });
      } else if (parts.every((g) => g.type === "Point")) {
        out.push({
          type: "MultiPoint",
          coordinates: parts.map((g) => (g.type === "Point" ? g.coordinates : [0, 0])),
        });
      } else {
        out.push(...parts);
      }
    }
  }

  return out;
}

function extractExtendedData(placemark: XmlNode): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  const ext = findChild(placemark, "extendeddata");
  if (!ext) return props;

  for (const dataNode of findChildren(ext, "data")) {
    const key = dataNode.attrs.name?.trim();
    if (!key) continue;
    props[key] = childText(dataNode, "value");
  }

  for (const schemaData of findChildren(ext, "schemadata")) {
    for (const simple of findChildren(schemaData, "simpledata")) {
      const key = simple.attrs.name?.trim();
      if (!key) continue;
      props[key] = simple.text.trim();
    }
  }

  return props;
}

function fileStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/**
 * Parse a KML 2.2 XML string/buffer into a unified `CadDocument` (WGS84 `EPSG:4326`).
 */
export function parseKml(
  input: string | ArrayBuffer | Uint8Array,
  fileName = "layer.kml",
  options: ParseSpatialOptions = {},
): CadDocument {
  const xml =
    typeof input === "string"
      ? input
      : decodeBytesWithFallback(
          input instanceof Uint8Array ? input : new Uint8Array(input),
          options.encoding,
        );

  const root = parseXml(xml);
  const defaultLayer = fileStem(fileName) || "KML";
  const features: ImportedFeature[] = [];
  const layerCounts = new Map<string, number>();
  let counter = 0;

  const walk = (node: XmlNode, folderPath: string[]) => {
    for (const child of node.children) {
      if (child.tag === "kml" || child.tag === "document") {
        const docName = childText(child, "name");
        walk(child, docName && folderPath.length === 0 ? [docName] : folderPath);
      } else if (child.tag === "folder") {
        const folderName = childText(child, "name");
        const nextPath = folderName ? [...folderPath, folderName] : folderPath;
        walk(child, nextPath);
      } else if (child.tag === "placemark") {
        const name = childText(child, "name");
        const description = childText(child, "description");
        const extProps = extractExtendedData(child);
        const geoms = extractGeometries(child);
        const layerName =
          folderPath.length > 0 ? folderPath[folderPath.length - 1]! : defaultLayer;

        for (const geom of geoms) {
          counter += 1;
          layerCounts.set(layerName, (layerCounts.get(layerName) ?? 0) + 1);
          const props: Record<string, unknown> = { ...extProps };
          if (name) props.name = name;
          if (description) props.description = description;
          if (folderPath.length > 1) props.folderPath = folderPath.join(" / ");

          features.push({
            id: child.attrs.id || `kml-${counter}`,
            sourceLayer: layerName,
            geometry: geom,
            properties: props,
            textLabel: name || undefined,
            entityType: geom.type.toUpperCase(),
          });
        }
      }
    }
  };

  walk(root, []);

  const layers: CadLayerInfo[] = [...layerCounts.entries()].map(([name, entityCount]) => ({
    name,
    color: "#037E87",
    frozen: false,
    off: false,
    entityCount,
    defaultSelected: true,
  }));

  return {
    format: "kml",
    fileName,
    layers,
    features,
    textEntities: [],
    detectedCrs: { crs: "EPSG:4326", confidence: "high" },
    currentCrs: "EPSG:4326",
    outOfRegionCount: 0,
    warnings: [],
  };
}

/**
 * Parse a zipped KMZ archive (extracts `doc.kml` or first `.kml` entry via `fflate`).
 */
export function parseKmz(
  input: ArrayBuffer | Uint8Array,
  fileName = "layer.kmz",
  options: ParseSpatialOptions = {},
): CadDocument {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const entries = unzipSync(bytes);
  const kmlNames = Object.keys(entries)
    .filter((k) => !k.startsWith("__MACOSX/") && k.toLowerCase().endsWith(".kml"))
    .sort((a, b) => {
      if (a.toLowerCase() === "doc.kml") return -1;
      if (b.toLowerCase() === "doc.kml") return 1;
      return a.localeCompare(b);
    });

  if (kmlNames.length === 0) {
    throw new Error(`No .kml document found inside KMZ archive: ${fileName}`);
  }

  const primaryKml = entries[kmlNames[0]!]!;
  const doc = parseKml(primaryKml, fileName, options);
  return {
    ...doc,
    format: "kmz",
  };
}
