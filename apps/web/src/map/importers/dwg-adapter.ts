import { detectDamascusCrs, type CoordPair } from "@damascus/shared";
import {
  aciToHex,
  classifyRingsIntoPolygons,
  closeRing,
  coordsEqual,
  decodeDxfUnicodeEscapes,
  ensureRingWinding,
  removeConsecutiveDuplicates,
  signedRingArea,
  stripMtextFormatting,
  tessellateArc,
  tessellateBulge,
  tessellateCircle,
  tessellateEllipse,
  tessellateSpline,
  trueColorToHex,
} from "./geometry-utils";
import type {
  CadDocument,
  CadLayerInfo,
  CadTextEntity,
  ImportedFeature,
  ImportedGeometry,
  ParseSpatialOptions,
} from "./types";

/**
 * Structural subset of `@mlightcad/libredwg-web`'s `DwgDatabase` output.
 * Declared locally with ZERO imports from `@mlightcad/libredwg-web` so this adapter stays
 * 100% MIT/BSD, zero-WASM, and directly unit-testable in Node.
 */
export interface DwgPointLike {
  x: number;
  y: number;
  z?: number;
}

export interface DwgLayerLike {
  name: string;
  standardFlag?: number;
  colorIndex?: number;
  color?: number;
  frozen?: boolean;
  off?: boolean;
}

export interface DwgPolylineBoundaryPathLike {
  boundaryPathTypeFlag?: number;
  hasBulge?: boolean;
  isClosed?: boolean;
  vertices: Array<DwgPointLike & { bulge?: number }>;
}

export interface DwgEdgeLike {
  type: number; // 1 = Line, 2 = Circular, 3 = Elliptic, 4 = Spline
  start?: DwgPointLike;
  end?: DwgPointLike;
  center?: DwgPointLike;
  radius?: number;
  lengthOfMinorAxis?: number;
  startAngle?: number;
  endAngle?: number;
  isCCW?: boolean;
  degree?: number;
  knots?: number[];
  controlPoints?: DwgPointLike[];
  fitDatum?: DwgPointLike[];
}

export interface DwgEdgeBoundaryPathLike {
  boundaryPathTypeFlag?: number;
  edges: DwgEdgeLike[];
}

export interface DwgEntityLike {
  type: string;
  layer?: string;
  handle?: string | number;
  colorIndex?: number;
  color?: number;
  // LWPOLYLINE / POLYLINE2D / POLYLINE3D
  flag?: number;
  vertices?: Array<DwgPointLike & { bulge?: number }>;
  // LINE
  startPoint?: DwgPointLike;
  endPoint?: DwgPointLike;
  // ARC / CIRCLE / ELLIPSE
  center?: DwgPointLike;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  majorAxisEndPoint?: DwgPointLike;
  axisRatio?: number;
  // SPLINE
  degree?: number;
  knots?: number[];
  controlPoints?: DwgPointLike[];
  fitPoints?: DwgPointLike[];
  // HATCH
  patternName?: string;
  solidFill?: number;
  boundaryPaths?: Array<DwgPolylineBoundaryPathLike | DwgEdgeBoundaryPathLike>;
  // POINT
  position?: DwgPointLike;
  // TEXT / MTEXT
  text?: string;
  halign?: number;
  valign?: number;
  rotation?: number;
  textHeight?: number;
  insertionPoint?: DwgPointLike;
  // INSERT
  name?: string;
  xScale?: number;
  yScale?: number;
}

export interface LibreDwgDatabaseLike {
  tables?: {
    LAYER?: {
      entries?: DwgLayerLike[];
    };
  };
  entities?: DwgEntityLike[];
}

interface RawLayerMeta {
  name: string;
  color: string;
  frozen: boolean;
  off: boolean;
  entityCount: number;
}

function isPolylinePath(
  path: DwgPolylineBoundaryPathLike | DwgEdgeBoundaryPathLike,
): path is DwgPolylineBoundaryPathLike {
  return Array.isArray((path as DwgPolylineBoundaryPathLike).vertices);
}

function pt2(p: DwgPointLike | undefined): CoordPair | null {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  return [p.x, p.y];
}

function buildDwgPolylineGeometry(
  vertices: readonly (DwgPointLike & { bulge?: number })[],
  closed: boolean,
  curveSegments: number,
): ImportedGeometry | null {
  if (vertices.length < 2) return null;
  const firstPt = pt2(vertices[0]);
  if (!firstPt) return null;
  const coords: CoordPair[] = [firstPt];

  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i]!;
    const b = vertices[i + 1]!;
    const pa = pt2(a);
    const pb = pt2(b);
    if (!pa || !pb) continue;
    coords.push(...tessellateBulge(pa, pb, a.bulge ?? 0, curveSegments));
  }

  if (closed) {
    const last = vertices[vertices.length - 1]!;
    const pLast = pt2(last);
    if (pLast) {
      coords.push(...tessellateBulge(pLast, firstPt, last.bulge ?? 0, curveSegments));
    }
  }

  const cleaned = removeConsecutiveDuplicates(coords);
  if (cleaned.length < 2) return null;

  const isClosedLoop =
    closed ||
    (cleaned.length >= 4 && coordsEqual(cleaned[0]!, cleaned[cleaned.length - 1]!, 1e-6));

  if (isClosedLoop && cleaned.length >= 3) {
    const ring = ensureRingWinding(cleaned, true);
    if (ring.length >= 4 && Math.abs(signedRingArea(ring.slice(0, -1))) > 1e-12) {
      return { type: "Polygon", coordinates: [ring] };
    }
  }

  return { type: "LineString", coordinates: cleaned };
}

function extractHatchRings(
  paths: readonly (DwgPolylineBoundaryPathLike | DwgEdgeBoundaryPathLike)[],
  curveSegments: number,
): CoordPair[][] {
  const rings: CoordPair[][] = [];

  for (const path of paths) {
    if (isPolylinePath(path)) {
      const verts = path.vertices ?? [];
      if (verts.length < 3) continue;
      const first = pt2(verts[0]);
      if (!first) continue;
      const coords: CoordPair[] = [first];
      for (let i = 0; i < verts.length - 1; i++) {
        const a = pt2(verts[i]);
        const b = pt2(verts[i + 1]);
        if (a && b) {
          coords.push(...tessellateBulge(a, b, verts[i]!.bulge ?? 0, curveSegments));
        }
      }
      if (path.isClosed !== false) {
        const last = pt2(verts[verts.length - 1]);
        if (last) {
          coords.push(...tessellateBulge(last, first, verts[verts.length - 1]!.bulge ?? 0, curveSegments));
        }
      }
      const ring = closeRing(coords);
      if (ring.length >= 4) rings.push(ring);
    } else if (Array.isArray(path.edges)) {
      const loopCoords: CoordPair[] = [];
      for (const edge of path.edges) {
        if (edge.type === 1) {
          const s = pt2(edge.start);
          const e = pt2(edge.end);
          if (s && e) loopCoords.push(s, e);
        } else if (edge.type === 2) {
          const c = pt2(edge.center);
          if (c && edge.radius && edge.radius > 0) {
            loopCoords.push(
              ...tessellateArc(
                c[0],
                c[1],
                edge.radius,
                edge.startAngle ?? 0,
                edge.endAngle ?? 2 * Math.PI,
                curveSegments,
                edge.isCCW !== false,
              ),
            );
          }
        } else if (edge.type === 3) {
          const c = pt2(edge.center);
          const maj = pt2(edge.end);
          if (c && maj) {
            loopCoords.push(
              ...tessellateEllipse(
                c[0],
                c[1],
                maj[0],
                maj[1],
                edge.lengthOfMinorAxis ?? 1,
                edge.startAngle ?? 0,
                edge.endAngle ?? 2 * Math.PI,
                curveSegments,
              ),
            );
          }
        } else if (edge.type === 4) {
          const ctrl = (edge.controlPoints ?? []).map(pt2).filter((p): p is CoordPair => p !== null);
          const fit = (edge.fitDatum ?? []).map(pt2).filter((p): p is CoordPair => p !== null);
          loopCoords.push(
            ...tessellateSpline(ctrl, edge.knots ?? [], edge.degree ?? 3, fit, false, curveSegments),
          );
        }
      }
      const ring = closeRing(loopCoords);
      if (ring.length >= 4) rings.push(ring);
    }
  }

  return rings;
}

/**
 * Pure mapper from a LibreDWG `DwgDatabase` payload to our unified `CadDocument`.
 * Isolated from `@mlightcad/libredwg-web` so it runs cleanly in both Worker and Node test contexts.
 */
export function mapLibreDwgToCadDocument(
  database: LibreDwgDatabaseLike,
  fileName = "drawing.dwg",
  options: ParseSpatialOptions = {},
): CadDocument {
  const curveSegments = options.curveSegments ?? 32;
  const includeInserts = options.includeInserts ?? false;
  const warnings: string[] = [];

  const layerMap = new Map<string, RawLayerMeta>();
  for (const entry of database.tables?.LAYER?.entries ?? []) {
    const name = decodeDxfUnicodeEscapes((entry.name ?? "").trim());
    if (!name) continue;
    const frozen = Boolean(entry.frozen) || ((entry.standardFlag ?? 0) & 1) !== 0;
    const off = Boolean(entry.off) || (entry.colorIndex !== undefined && entry.colorIndex < 0);
    const color =
      entry.color !== undefined && entry.color > 0 && entry.colorIndex === undefined
        ? trueColorToHex(entry.color)
        : aciToHex(entry.colorIndex !== undefined ? Math.abs(entry.colorIndex) : undefined);
    layerMap.set(name, { name, color, frozen, off, entityCount: 0 });
  }

  const ensureLayer = (name: string): RawLayerMeta => {
    const clean = decodeDxfUnicodeEscapes(name.trim()) || "0";
    let existing = layerMap.get(clean);
    if (!existing) {
      existing = { name: clean, color: "#4A7BB7", frozen: false, off: false, entityCount: 0 };
      layerMap.set(clean, existing);
    }
    return existing;
  };

  const features: ImportedFeature[] = [];
  const textEntities: CadTextEntity[] = [];
  const crsSamples: CoordPair[] = [];
  let entityCounter = 0;
  let skippedInserts = 0;

  for (const entity of database.entities ?? []) {
    const rawType = (entity.type ?? "").toUpperCase();
    const layerName = decodeDxfUnicodeEscapes((entity.layer ?? "0").trim()) || "0";
    const layerMeta = ensureLayer(layerName);
    const handleId = entity.handle !== undefined ? String(entity.handle) : "";

    const colorProps: Record<string, unknown> =
      entity.colorIndex !== undefined && entity.colorIndex !== 0 && entity.colorIndex !== 256
        ? { color: aciToHex(entity.colorIndex) }
        : entity.color !== undefined && entity.color > 0
          ? { color: trueColorToHex(entity.color) }
          : {};

    switch (rawType) {
      case "LWPOLYLINE":
      case "POLYLINE2D":
      case "POLYLINE3D":
      case "POLYLINE": {
        const verts = entity.vertices ?? [];
        const closed = ((entity.flag ?? 0) & 1) !== 0;
        const geom = buildDwgPolylineGeometry(verts, closed, curveSegments);
        if (geom) {
          layerMeta.entityCount += 1;
          entityCounter += 1;
          const first = pt2(verts[0]);
          if (first) crsSamples.push(first);
          features.push({
            id: handleId || `dwg-${entityCounter}`,
            sourceLayer: layerName,
            geometry: geom,
            properties: { layer: layerName, entityType: rawType, ...colorProps },
            entityType: rawType,
          });
        }
        break;
      }

      case "LINE": {
        const s = pt2(entity.startPoint);
        const e = pt2(entity.endPoint);
        if (s && e && !coordsEqual(s, e, 1e-12)) {
          layerMeta.entityCount += 1;
          entityCounter += 1;
          crsSamples.push(s);
          features.push({
            id: handleId || `dwg-${entityCounter}`,
            sourceLayer: layerName,
            geometry: { type: "LineString", coordinates: [s, e] },
            properties: { layer: layerName, entityType: "LINE", ...colorProps },
            entityType: "LINE",
          });
        }
        break;
      }

      case "ARC": {
        const c = pt2(entity.center);
        const r = entity.radius ?? 0;
        if (c && r > 0) {
          const pts = tessellateArc(
            c[0],
            c[1],
            r,
            entity.startAngle ?? 0,
            entity.endAngle ?? 2 * Math.PI,
            curveSegments,
            true,
          );
          if (pts.length >= 2) {
            layerMeta.entityCount += 1;
            entityCounter += 1;
            crsSamples.push(c);
            features.push({
              id: handleId || `dwg-${entityCounter}`,
              sourceLayer: layerName,
              geometry: { type: "LineString", coordinates: pts },
              properties: { layer: layerName, entityType: "ARC", radius: r, ...colorProps },
              entityType: "ARC",
            });
          }
        }
        break;
      }

      case "CIRCLE": {
        const c = pt2(entity.center);
        const r = entity.radius ?? 0;
        if (c && r > 0) {
          const ring = tessellateCircle(c[0], c[1], r, curveSegments);
          if (ring.length >= 4) {
            layerMeta.entityCount += 1;
            entityCounter += 1;
            crsSamples.push(c);
            features.push({
              id: handleId || `dwg-${entityCounter}`,
              sourceLayer: layerName,
              geometry: { type: "Polygon", coordinates: [ensureRingWinding(ring, true)] },
              properties: { layer: layerName, entityType: "CIRCLE", radius: r, ...colorProps },
              entityType: "CIRCLE",
            });
          }
        }
        break;
      }

      case "ELLIPSE": {
        const c = pt2(entity.center);
        const maj = pt2(entity.majorAxisEndPoint);
        if (c && maj) {
          const pts = tessellateEllipse(
            c[0],
            c[1],
            maj[0],
            maj[1],
            entity.axisRatio ?? 1,
            entity.startAngle ?? 0,
            entity.endAngle ?? 2 * Math.PI,
            curveSegments,
          );
          if (pts.length >= 2) {
            const isFull =
              pts.length >= 4 && coordsEqual(pts[0]!, pts[pts.length - 1]!, 1e-6);
            const geom: ImportedGeometry = isFull
              ? { type: "Polygon", coordinates: [ensureRingWinding(pts, true)] }
              : { type: "LineString", coordinates: pts };
            layerMeta.entityCount += 1;
            entityCounter += 1;
            crsSamples.push(c);
            features.push({
              id: handleId || `dwg-${entityCounter}`,
              sourceLayer: layerName,
              geometry: geom,
              properties: { layer: layerName, entityType: "ELLIPSE", ...colorProps },
              entityType: "ELLIPSE",
            });
          }
        }
        break;
      }

      case "SPLINE": {
        const ctrl = (entity.controlPoints ?? []).map(pt2).filter((p): p is CoordPair => p !== null);
        const fit = (entity.fitPoints ?? []).map(pt2).filter((p): p is CoordPair => p !== null);
        const closed = ((entity.flag ?? 0) & 1) !== 0;
        const pts = tessellateSpline(
          ctrl,
          entity.knots ?? [],
          entity.degree ?? 3,
          fit,
          closed,
          curveSegments,
        );
        if (pts.length >= 2) {
          const geom: ImportedGeometry =
            closed && pts.length >= 4
              ? { type: "Polygon", coordinates: [ensureRingWinding(pts, true)] }
              : { type: "LineString", coordinates: pts };
          layerMeta.entityCount += 1;
          entityCounter += 1;
          crsSamples.push(pts[0]!);
          features.push({
            id: handleId || `dwg-${entityCounter}`,
            sourceLayer: layerName,
            geometry: geom,
            properties: { layer: layerName, entityType: "SPLINE", ...colorProps },
            entityType: "SPLINE",
          });
        }
        break;
      }

      case "HATCH": {
        const rings = extractHatchRings(entity.boundaryPaths ?? [], curveSegments);
        const polygons = classifyRingsIntoPolygons(rings);
        if (polygons.length > 0) {
          const geom: ImportedGeometry =
            polygons.length === 1
              ? { type: "Polygon", coordinates: polygons[0]! }
              : { type: "MultiPolygon", coordinates: polygons };
          layerMeta.entityCount += 1;
          entityCounter += 1;
          const sample = polygons[0]![0]![0];
          if (sample) crsSamples.push(sample);
          features.push({
            id: handleId || `dwg-${entityCounter}`,
            sourceLayer: layerName,
            geometry: geom,
            properties: {
              layer: layerName,
              entityType: "HATCH",
              patternName: decodeDxfUnicodeEscapes(entity.patternName ?? ""),
              solidFill: entity.solidFill === 1,
              ...colorProps,
            },
            entityType: "HATCH",
          });
        }
        break;
      }

      case "POINT": {
        const p = pt2(entity.position);
        if (p) {
          layerMeta.entityCount += 1;
          entityCounter += 1;
          crsSamples.push(p);
          features.push({
            id: handleId || `dwg-${entityCounter}`,
            sourceLayer: layerName,
            geometry: { type: "Point", coordinates: p },
            properties: { layer: layerName, entityType: "POINT", ...colorProps },
            entityType: "POINT",
          });
        }
        break;
      }

      case "TEXT": {
        const cleanText = decodeDxfUnicodeEscapes(entity.text ?? "").trim();
        const start = pt2(entity.startPoint);
        const end = pt2(entity.endPoint);
        const useEnd =
          end !== null &&
          ((entity.halign ?? 0) !== 0 || (entity.valign ?? 0) !== 0) &&
          !(end[0] === 0 && end[1] === 0);
        const pos = useEnd ? end : start ?? end;
        if (cleanText && pos) {
          layerMeta.entityCount += 1;
          crsSamples.push(pos);
          textEntities.push({
            text: cleanText,
            position: pos,
            layer: layerName,
            rotationDeg: ((entity.rotation ?? 0) * 180) / Math.PI,
            height: entity.textHeight,
          });
        }
        break;
      }

      case "MTEXT": {
        const cleanText = stripMtextFormatting(entity.text ?? "");
        const pos = pt2(entity.insertionPoint);
        if (cleanText && pos) {
          layerMeta.entityCount += 1;
          crsSamples.push(pos);
          textEntities.push({
            text: cleanText,
            position: pos,
            layer: layerName,
            rotationDeg: ((entity.rotation ?? 0) * 180) / Math.PI,
            height: entity.textHeight,
          });
        }
        break;
      }

      case "INSERT": {
        if (!includeInserts) {
          skippedInserts += 1;
          break;
        }
        const pos = pt2(entity.insertionPoint);
        if (pos) {
          layerMeta.entityCount += 1;
          entityCounter += 1;
          crsSamples.push(pos);
          features.push({
            id: handleId || `dwg-${entityCounter}`,
            sourceLayer: layerName,
            geometry: { type: "Point", coordinates: pos },
            properties: {
              layer: layerName,
              entityType: "INSERT",
              blockName: decodeDxfUnicodeEscapes(entity.name ?? ""),
              rotation: ((entity.rotation ?? 0) * 180) / Math.PI,
              scaleX: entity.xScale ?? 1,
              scaleY: entity.yScale ?? 1,
              ...colorProps,
            },
            entityType: "INSERT",
          });
        }
        break;
      }

      default:
        break;
    }
  }

  if (skippedInserts > 0) {
    warnings.push(`Skipped ${skippedInserts} INSERT block references (enable includeInserts to keep).`);
  }

  const layers: CadLayerInfo[] = [...layerMap.values()].map((l) => ({
    name: l.name,
    color: l.color,
    frozen: l.frozen,
    off: l.off,
    entityCount: l.entityCount,
    defaultSelected: !(l.frozen || l.off),
  }));

  const detectedCrs = detectDamascusCrs(crsSamples);

  return {
    format: "dwg",
    fileName,
    layers,
    features,
    textEntities,
    detectedCrs,
    currentCrs: detectedCrs.crs,
    outOfRegionCount: 0,
    warnings,
  };
}

export interface DwgWorkerRequest {
  buffer: ArrayBuffer;
  fileName: string;
  options: {
    includeInserts?: boolean;
    curveSegments?: number;
  };
}

export type DwgWorkerResponse =
  | { ok: true; document: CadDocument }
  | { ok: false; error: string };

/**
 * Lazily spawn the isolated Web Worker (`dwg-worker.ts`) to parse a binary `.dwg` file via
 * bundled same-origin `@mlightcad/libredwg-web` WASM. Zero impact on the initial bundle!
 */
export function parseDwgInWorker(
  buffer: ArrayBuffer,
  fileName = "drawing.dwg",
  options: ParseSpatialOptions = {},
): Promise<CadDocument> {
  if (typeof Worker === "undefined") {
    return Promise.reject(
      new Error("Web Worker API is unavailable in this environment for binary .dwg parsing"),
    );
  }

  return new Promise<CadDocument>((resolve, reject) => {
    const worker = new Worker(new URL("./dwg-worker.ts", import.meta.url), {
      type: "module",
    });

    const cleanup = () => {
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<DwgWorkerResponse>) => {
      cleanup();
      const payload = event.data;
      if (payload && payload.ok) {
        resolve(payload.document);
      } else {
        reject(new Error(payload?.error || "Failed to parse DWG file"));
      }
    };

    worker.onerror = (event: ErrorEvent) => {
      cleanup();
      reject(new Error(event.message || "DWG parser worker failed"));
    };

    // Clone buffer slice so caller's buffer is not unexpectedly neutered
    const transferCopy = buffer.slice(0);
    const req: DwgWorkerRequest = {
      buffer: transferCopy,
      fileName,
      options: {
        includeInserts: options.includeInserts,
        curveSegments: options.curveSegments,
      },
    };
    worker.postMessage(req, [transferCopy]);
  });
}
