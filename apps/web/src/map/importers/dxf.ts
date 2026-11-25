import { detectDamascusCrs, type CoordPair } from "@damascus/shared";
import {
  aciToHex,
  classifyRingsIntoPolygons,
  closeRing,
  coordsEqual,
  decodeBytesWithFallback,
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

interface DxfPair {
  code: number;
  value: string;
}

interface RawLayerMeta {
  name: string;
  color: string;
  frozen: boolean;
  off: boolean;
  entityCount: number;
}

function tokenizeDxf(text: string): DxfPair[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const pairs: DxfPair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const codeStr = lines[i]?.trim();
    if (!codeStr) continue;
    const code = Number.parseInt(codeStr, 10);
    if (!Number.isFinite(code)) continue;
    const rawVal = lines[i + 1] ?? "";
    pairs.push({ code, value: rawVal });
  }
  return pairs;
}

function num(val: string | undefined, fallback = 0): number {
  if (val === undefined) return fallback;
  const parsed = Number.parseFloat(val.trim());
  return Number.isFinite(parsed) ? parsed : fallback;
}

function intVal(val: string | undefined, fallback = 0): number {
  if (val === undefined) return fallback;
  const parsed = Number.parseInt(val.trim(), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseLayerTable(pairs: readonly DxfPair[], startIdx: number): {
  layers: Map<string, RawLayerMeta>;
  nextIdx: number;
} {
  const layers = new Map<string, RawLayerMeta>();
  let i = startIdx;

  while (i < pairs.length) {
    const p = pairs[i]!;
    if (p.code === 0 && p.value.trim().toUpperCase() === "ENDSEC") {
      return { layers, nextIdx: i + 1 };
    }
    if (p.code === 0 && p.value.trim().toUpperCase() === "LAYER") {
      i += 1;
      let name = "";
      let flags = 0;
      let colorCode = 7;
      let trueColor: number | undefined;

      while (i < pairs.length) {
        const cur = pairs[i]!;
        if (cur.code === 0) break;
        switch (cur.code) {
          case 2:
            name = decodeDxfUnicodeEscapes(cur.value.trim());
            break;
          case 70:
            flags = intVal(cur.value, 0);
            break;
          case 62:
            colorCode = intVal(cur.value, 7);
            break;
          case 420:
            trueColor = intVal(cur.value, 0);
            break;
        }
        i += 1;
      }

      if (name) {
        const frozen = (flags & 1) !== 0;
        const off = colorCode < 0;
        const color =
          trueColor !== undefined ? trueColorToHex(trueColor) : aciToHex(Math.abs(colorCode));
        layers.set(name, { name, color, frozen, off, entityCount: 0 });
      }
      continue;
    }
    i += 1;
  }

  return { layers, nextIdx: i };
}

function buildPolylineGeometry(
  vertices: readonly { x: number; y: number; bulge: number }[],
  closed: boolean,
  curveSegments: number,
): ImportedGeometry | null {
  if (vertices.length < 2) return null;
  const coords: CoordPair[] = [[vertices[0]!.x, vertices[0]!.y]];

  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i]!;
    const b = vertices[i + 1]!;
    const seg = tessellateBulge([a.x, a.y], [b.x, b.y], a.bulge, curveSegments);
    coords.push(...seg);
  }

  const last = vertices[vertices.length - 1]!;
  const first = vertices[0]!;
  if (closed) {
    const seg = tessellateBulge([last.x, last.y], [first.x, first.y], last.bulge, curveSegments);
    coords.push(...seg);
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

function parseHatchBoundaryLoops(
  entityPairs: readonly DxfPair[],
  curveSegments: number,
): { rings: CoordPair[][]; patternName: string; solidFill: boolean } {
  let patternName = "";
  let solidFill = false;
  const rings: CoordPair[][] = [];

  let i = 0;
  while (i < entityPairs.length) {
    const p = entityPairs[i]!;
    if (p.code === 2 && !patternName) {
      patternName = decodeDxfUnicodeEscapes(p.value.trim());
      i += 1;
      continue;
    }
    if (p.code === 70 && rings.length === 0) {
      solidFill = intVal(p.value, 0) === 1;
      i += 1;
      continue;
    }

    // 91 = Number of boundary paths (loops)
    if (p.code === 91) {
      const loopCount = intVal(p.value, 0);
      i += 1;

      for (let loopIdx = 0; loopIdx < loopCount && i < entityPairs.length; loopIdx++) {
        // Seek next 92 (boundary path type flag)
        while (i < entityPairs.length && entityPairs[i]!.code !== 92) {
          i += 1;
        }
        if (i >= entityPairs.length) break;
        const loopFlag = intVal(entityPairs[i]!.value, 0);
        i += 1;

        const isPolylineLoop = (loopFlag & 2) !== 0;

        if (isPolylineLoop) {
          let isClosed = true;
          let vertexCount = 0;
          const verts: { x: number; y: number; bulge: number }[] = [];

          // Read header flags (72 hasBulge, 73 isClosed, 93 vertexCount)
          while (i < entityPairs.length) {
            const c = entityPairs[i]!.code;
            if (c === 72) {
              i += 1;
            } else if (c === 73) {
              isClosed = intVal(entityPairs[i]!.value, 1) !== 0;
              i += 1;
            } else if (c === 93) {
              vertexCount = intVal(entityPairs[i]!.value, 0);
              i += 1;
              break;
            } else if (c === 10 || c === 92 || c === 97) {
              break;
            } else {
              i += 1;
            }
          }

          let curVert: { x: number; y: number; bulge: number } | null = null;
          while (i < entityPairs.length) {
            const pair = entityPairs[i]!;
            if (pair.code === 10) {
              if (curVert) verts.push(curVert);
              if (vertexCount > 0 && verts.length >= vertexCount) break;
              curVert = { x: num(pair.value), y: 0, bulge: 0 };
              i += 1;
            } else if (pair.code === 20 && curVert) {
              curVert.y = num(pair.value);
              i += 1;
            } else if (pair.code === 42 && curVert) {
              curVert.bulge = num(pair.value);
              i += 1;
            } else if (pair.code === 97 || pair.code === 92 || pair.code === 75) {
              break;
            } else {
              i += 1;
            }
          }
          if (curVert) verts.push(curVert);

          if (verts.length >= 3) {
            const coords: CoordPair[] = [[verts[0]!.x, verts[0]!.y]];
            for (let v = 0; v < verts.length - 1; v++) {
              coords.push(
                ...tessellateBulge(
                  [verts[v]!.x, verts[v]!.y],
                  [verts[v + 1]!.x, verts[v + 1]!.y],
                  verts[v]!.bulge,
                  curveSegments,
                ),
              );
            }
            if (isClosed) {
              const lastV = verts[verts.length - 1]!;
              const firstV = verts[0]!;
              coords.push(
                ...tessellateBulge([lastV.x, lastV.y], [firstV.x, firstV.y], lastV.bulge, curveSegments),
              );
            }
            const closedRing = closeRing(coords);
            if (closedRing.length >= 4) rings.push(closedRing);
          }
        } else {
          // Edge-based boundary loop
          let edgeCount = 0;
          while (i < entityPairs.length) {
            const c = entityPairs[i]!.code;
            if (c === 93) {
              edgeCount = intVal(entityPairs[i]!.value, 0);
              i += 1;
              break;
            }
            if (c === 72 || c === 92 || c === 97) break;
            i += 1;
          }

          const loopCoords: CoordPair[] = [];
          for (let e = 0; e < edgeCount && i < entityPairs.length; e++) {
            while (i < entityPairs.length && entityPairs[i]!.code !== 72) {
              if (entityPairs[i]!.code === 92 || entityPairs[i]!.code === 97) break;
              i += 1;
            }
            if (i >= entityPairs.length || entityPairs[i]!.code !== 72) break;
            const edgeType = intVal(entityPairs[i]!.value, 0);
            i += 1;

            if (edgeType === 1) {
              // Line edge
              let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
              while (i < entityPairs.length) {
                const ep = entityPairs[i]!;
                if (ep.code === 72 || ep.code === 92 || ep.code === 97 || ep.code === 75) break;
                if (ep.code === 10) x1 = num(ep.value);
                else if (ep.code === 20) y1 = num(ep.value);
                else if (ep.code === 11) x2 = num(ep.value);
                else if (ep.code === 21) y2 = num(ep.value);
                i += 1;
              }
              loopCoords.push([x1, y1], [x2, y2]);
            } else if (edgeType === 2) {
              // Circular arc edge
              let cx = 0, cy = 0, r = 0, startDeg = 0, endDeg = 360, ccw = true;
              while (i < entityPairs.length) {
                const ep = entityPairs[i]!;
                if (ep.code === 72 || ep.code === 92 || ep.code === 97 || ep.code === 75) break;
                if (ep.code === 10) cx = num(ep.value);
                else if (ep.code === 20) cy = num(ep.value);
                else if (ep.code === 40) r = num(ep.value);
                else if (ep.code === 50) startDeg = num(ep.value);
                else if (ep.code === 51) endDeg = num(ep.value);
                else if (ep.code === 73) ccw = intVal(ep.value, 1) !== 0;
                i += 1;
              }
              const arcPts = tessellateArc(
                cx,
                cy,
                r,
                (startDeg * Math.PI) / 180,
                (endDeg * Math.PI) / 180,
                curveSegments,
                ccw,
              );
              loopCoords.push(...arcPts);
            } else if (edgeType === 3) {
              // Elliptic arc edge
              let cx = 0, cy = 0, mx = 1, my = 0, ratio = 1, startDeg = 0, endDeg = 360;
              while (i < entityPairs.length) {
                const ep = entityPairs[i]!;
                if (ep.code === 72 || ep.code === 92 || ep.code === 97 || ep.code === 75) break;
                if (ep.code === 10) cx = num(ep.value);
                else if (ep.code === 20) cy = num(ep.value);
                else if (ep.code === 11) mx = num(ep.value);
                else if (ep.code === 21) my = num(ep.value);
                else if (ep.code === 40) ratio = num(ep.value, 1);
                else if (ep.code === 50) startDeg = num(ep.value);
                else if (ep.code === 51) endDeg = num(ep.value);
                i += 1;
              }
              const ellPts = tessellateEllipse(
                cx,
                cy,
                mx,
                my,
                ratio,
                (startDeg * Math.PI) / 180,
                (endDeg * Math.PI) / 180,
                curveSegments,
              );
              loopCoords.push(...ellPts);
            } else if (edgeType === 4) {
              // Spline edge
              let degree = 3;
              const knots: number[] = [];
              const ctrl: CoordPair[] = [];
              let curX: number | null = null;
              while (i < entityPairs.length) {
                const ep = entityPairs[i]!;
                if (ep.code === 72 || ep.code === 92 || ep.code === 97 || ep.code === 75) break;
                if (ep.code === 94) degree = intVal(ep.value, 3);
                else if (ep.code === 40) knots.push(num(ep.value));
                else if (ep.code === 10) curX = num(ep.value);
                else if (ep.code === 20 && curX !== null) {
                  ctrl.push([curX, num(ep.value)]);
                  curX = null;
                }
                i += 1;
              }
              loopCoords.push(...tessellateSpline(ctrl, knots, degree, [], false, curveSegments));
            }
          }

          const closedRing = closeRing(loopCoords);
          if (closedRing.length >= 4) rings.push(closedRing);
        }

        // Skip source boundary object references (97 + 330 pairs)
        if (i < entityPairs.length && entityPairs[i]!.code === 97) {
          i += 1;
          while (i < entityPairs.length && entityPairs[i]!.code === 330) {
            i += 1;
          }
        }
      }
      continue;
    }

    i += 1;
  }

  return { rings, patternName, solidFill };
}

/**
 * Pure TypeScript ASCII DXF parser supporting Syrian CAD master plans:
 * - `TABLES -> LAYER` (frozen/off bit flags `70`, negative ACI `62`, TrueColor `420`)
 * - `ENTITIES`: `LWPOLYLINE` (with bulge tessellation), `POLYLINE/VERTEX/SEQEND`, `LINE`,
 *   `ARC`, `CIRCLE`, `ELLIPSE`, `SPLINE`, `HATCH` (polyline + edge boundary loops with holes),
 *   `POINT`, `TEXT`, `MTEXT` (formatting stripped), and optional `INSERT` (skipped by default).
 * - Full Arabic UTF-8, Windows-1256 fallback, and `\U+XXXX` DXF Unicode escape decoding.
 */
export function parseDxf(
  input: string | ArrayBuffer | Uint8Array,
  fileName = "drawing.dxf",
  options: ParseSpatialOptions = {},
): CadDocument {
  const text =
    typeof input === "string"
      ? input
      : decodeBytesWithFallback(
          input instanceof Uint8Array ? input : new Uint8Array(input),
          options.encoding,
        );

  const curveSegments = options.curveSegments ?? 32;
  const includeInserts = options.includeInserts ?? false;
  const pairs = tokenizeDxf(text);
  const warnings: string[] = [];

  const layerMap = new Map<string, RawLayerMeta>();
  const features: ImportedFeature[] = [];
  const textEntities: CadTextEntity[] = [];
  const crsSamples: CoordPair[] = [];

  const ensureLayer = (name: string): RawLayerMeta => {
    const cleanName = name || "0";
    let existing = layerMap.get(cleanName);
    if (!existing) {
      existing = {
        name: cleanName,
        color: "#4A7BB7",
        frozen: false,
        off: false,
        entityCount: 0,
      };
      layerMap.set(cleanName, existing);
    }
    return existing;
  };

  let entityCounter = 0;
  let skippedInserts = 0;

  let i = 0;
  while (i < pairs.length) {
    const p = pairs[i]!;
    if (p.code === 0 && p.value.trim().toUpperCase() === "SECTION") {
      const next = pairs[i + 1];
      const sectionName = next?.code === 2 ? next.value.trim().toUpperCase() : "";
      i += 2;

      if (sectionName === "TABLES") {
        const res = parseLayerTable(pairs, i);
        for (const [k, v] of res.layers) {
          layerMap.set(k, v);
        }
        i = res.nextIdx;
        continue;
      }

      if (sectionName === "ENTITIES") {
        while (i < pairs.length) {
          const ep = pairs[i]!;
          if (ep.code === 0 && ep.value.trim().toUpperCase() === "ENDSEC") {
            i += 1;
            break;
          }
          if (ep.code !== 0) {
            i += 1;
            continue;
          }

          const entityType = ep.value.trim().toUpperCase();
          i += 1;

          // Collect all pairs belonging to this entity up to next group 0
          const body: DxfPair[] = [];
          while (i < pairs.length && pairs[i]!.code !== 0) {
            body.push(pairs[i]!);
            i += 1;
          }

          // Extract common layer name (group 8) and handle (group 5)
          let layerName = "0";
          let handle = "";
          let entityColor: number | undefined;
          let entityTrueColor: number | undefined;
          for (const bp of body) {
            if (bp.code === 8) layerName = decodeDxfUnicodeEscapes(bp.value.trim()) || "0";
            else if (bp.code === 5) handle = bp.value.trim();
            else if (bp.code === 62) entityColor = intVal(bp.value);
            else if (bp.code === 420) entityTrueColor = intVal(bp.value);
          }

          const layerMeta = ensureLayer(layerName);

          if (entityType === "LWPOLYLINE") {
            let flags = 0;
            const verts: { x: number; y: number; bulge: number }[] = [];
            let cur: { x: number; y: number; bulge: number } | null = null;
            for (const bp of body) {
              if (bp.code === 70) flags = intVal(bp.value, 0);
              else if (bp.code === 10) {
                if (cur) verts.push(cur);
                cur = { x: num(bp.value), y: 0, bulge: 0 };
              } else if (bp.code === 20 && cur) {
                cur.y = num(bp.value);
              } else if (bp.code === 42 && cur) {
                cur.bulge = num(bp.value);
              }
            }
            if (cur) verts.push(cur);

            const closed = (flags & 1) !== 0;
            const geom = buildPolylineGeometry(verts, closed, curveSegments);
            if (geom) {
              layerMeta.entityCount += 1;
              entityCounter += 1;
              if (verts[0]) crsSamples.push([verts[0].x, verts[0].y]);
              features.push({
                id: handle || `dxf-${entityCounter}`,
                sourceLayer: layerName,
                geometry: geom,
                properties: {
                  layer: layerName,
                  entityType,
                  ...(entityTrueColor !== undefined
                    ? { color: trueColorToHex(entityTrueColor) }
                    : entityColor !== undefined
                      ? { color: aciToHex(entityColor) }
                      : {}),
                },
                entityType,
              });
            }
          } else if (entityType === "POLYLINE") {
            let flags = 0;
            for (const bp of body) {
              if (bp.code === 70) flags = intVal(bp.value, 0);
            }
            const verts: { x: number; y: number; bulge: number }[] = [];
            // Consume following VERTEX records until SEQEND
            while (i < pairs.length) {
              const vp = pairs[i]!;
              if (vp.code !== 0) {
                i += 1;
                continue;
              }
              const subType = vp.value.trim().toUpperCase();
              i += 1;
              if (subType === "SEQEND") {
                while (i < pairs.length && pairs[i]!.code !== 0) i += 1;
                break;
              }
              if (subType === "VERTEX") {
                let vx = 0, vy = 0, vbulge = 0, vflags = 0;
                while (i < pairs.length && pairs[i]!.code !== 0) {
                  const sub = pairs[i]!;
                  if (sub.code === 10) vx = num(sub.value);
                  else if (sub.code === 20) vy = num(sub.value);
                  else if (sub.code === 42) vbulge = num(sub.value);
                  else if (sub.code === 70) vflags = intVal(sub.value, 0);
                  i += 1;
                }
                // Skip polyface mesh face-index records (bit 128 without bit 64)
                if ((vflags & 128) !== 0 && (vflags & 64) === 0) continue;
                verts.push({ x: vx, y: vy, bulge: vbulge });
              } else {
                // Unexpected entity before SEQEND — step back so outer loop handles it
                i -= 1;
                break;
              }
            }

            const closed = (flags & 1) !== 0;
            const geom = buildPolylineGeometry(verts, closed, curveSegments);
            if (geom) {
              layerMeta.entityCount += 1;
              entityCounter += 1;
              if (verts[0]) crsSamples.push([verts[0].x, verts[0].y]);
              features.push({
                id: handle || `dxf-${entityCounter}`,
                sourceLayer: layerName,
                geometry: geom,
                properties: { layer: layerName, entityType },
                entityType,
              });
            }
          } else if (entityType === "LINE") {
            let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
            for (const bp of body) {
              if (bp.code === 10) x1 = num(bp.value);
              else if (bp.code === 20) y1 = num(bp.value);
              else if (bp.code === 11) x2 = num(bp.value);
              else if (bp.code === 21) y2 = num(bp.value);
            }
            if (!coordsEqual([x1, y1], [x2, y2], 1e-12)) {
              layerMeta.entityCount += 1;
              entityCounter += 1;
              crsSamples.push([x1, y1]);
              features.push({
                id: handle || `dxf-${entityCounter}`,
                sourceLayer: layerName,
                geometry: {
                  type: "LineString",
                  coordinates: [
                    [x1, y1],
                    [x2, y2],
                  ],
                },
                properties: { layer: layerName, entityType },
                entityType,
              });
            }
          } else if (entityType === "ARC") {
            let cx = 0, cy = 0, r = 0, startDeg = 0, endDeg = 360;
            for (const bp of body) {
              if (bp.code === 10) cx = num(bp.value);
              else if (bp.code === 20) cy = num(bp.value);
              else if (bp.code === 40) r = num(bp.value);
              else if (bp.code === 50) startDeg = num(bp.value);
              else if (bp.code === 51) endDeg = num(bp.value);
            }
            const arcPts = tessellateArc(
              cx,
              cy,
              r,
              (startDeg * Math.PI) / 180,
              (endDeg * Math.PI) / 180,
              curveSegments,
              true,
            );
            if (arcPts.length >= 2) {
              layerMeta.entityCount += 1;
              entityCounter += 1;
              crsSamples.push([cx, cy]);
              features.push({
                id: handle || `dxf-${entityCounter}`,
                sourceLayer: layerName,
                geometry: { type: "LineString", coordinates: arcPts },
                properties: { layer: layerName, entityType, radius: r },
                entityType,
              });
            }
          } else if (entityType === "CIRCLE") {
            let cx = 0, cy = 0, r = 0;
            for (const bp of body) {
              if (bp.code === 10) cx = num(bp.value);
              else if (bp.code === 20) cy = num(bp.value);
              else if (bp.code === 40) r = num(bp.value);
            }
            const ring = tessellateCircle(cx, cy, r, curveSegments);
            if (ring.length >= 4) {
              layerMeta.entityCount += 1;
              entityCounter += 1;
              crsSamples.push([cx, cy]);
              features.push({
                id: handle || `dxf-${entityCounter}`,
                sourceLayer: layerName,
                geometry: { type: "Polygon", coordinates: [ensureRingWinding(ring, true)] },
                properties: { layer: layerName, entityType, radius: r },
                entityType,
              });
            }
          } else if (entityType === "ELLIPSE") {
            let cx = 0, cy = 0, mx = 1, my = 0, ratio = 1, startParam = 0, endParam = 2 * Math.PI;
            for (const bp of body) {
              if (bp.code === 10) cx = num(bp.value);
              else if (bp.code === 20) cy = num(bp.value);
              else if (bp.code === 11) mx = num(bp.value);
              else if (bp.code === 21) my = num(bp.value);
              else if (bp.code === 40) ratio = num(bp.value, 1);
              else if (bp.code === 41) startParam = num(bp.value, 0);
              else if (bp.code === 42) endParam = num(bp.value, 2 * Math.PI);
            }
            const pts = tessellateEllipse(
              cx,
              cy,
              mx,
              my,
              ratio,
              startParam,
              endParam,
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
              crsSamples.push([cx, cy]);
              features.push({
                id: handle || `dxf-${entityCounter}`,
                sourceLayer: layerName,
                geometry: geom,
                properties: { layer: layerName, entityType },
                entityType,
              });
            }
          } else if (entityType === "SPLINE") {
            let flags = 0;
            let degree = 3;
            const knots: number[] = [];
            const ctrl: CoordPair[] = [];
            const fit: CoordPair[] = [];
            let curCtrlX: number | null = null;
            let curFitX: number | null = null;

            for (const bp of body) {
              if (bp.code === 70) flags = intVal(bp.value, 0);
              else if (bp.code === 71) degree = intVal(bp.value, 3);
              else if (bp.code === 40) knots.push(num(bp.value));
              else if (bp.code === 10) curCtrlX = num(bp.value);
              else if (bp.code === 20 && curCtrlX !== null) {
                ctrl.push([curCtrlX, num(bp.value)]);
                curCtrlX = null;
              } else if (bp.code === 11) curFitX = num(bp.value);
              else if (bp.code === 21 && curFitX !== null) {
                fit.push([curFitX, num(bp.value)]);
                curFitX = null;
              }
            }

            const closed = (flags & 1) !== 0;
            const pts = tessellateSpline(ctrl, knots, degree, fit, closed, curveSegments);
            if (pts.length >= 2) {
              const geom: ImportedGeometry =
                closed && pts.length >= 4
                  ? { type: "Polygon", coordinates: [ensureRingWinding(pts, true)] }
                  : { type: "LineString", coordinates: pts };
              layerMeta.entityCount += 1;
              entityCounter += 1;
              crsSamples.push(pts[0]!);
              features.push({
                id: handle || `dxf-${entityCounter}`,
                sourceLayer: layerName,
                geometry: geom,
                properties: { layer: layerName, entityType },
                entityType,
              });
            }
          } else if (entityType === "HATCH") {
            const { rings, patternName, solidFill } = parseHatchBoundaryLoops(body, curveSegments);
            const polygons = classifyRingsIntoPolygons(rings);
            if (polygons.length > 0) {
              const geom: ImportedGeometry =
                polygons.length === 1
                  ? { type: "Polygon", coordinates: polygons[0]! }
                  : { type: "MultiPolygon", coordinates: polygons };
              layerMeta.entityCount += 1;
              entityCounter += 1;
              const samplePt = polygons[0]![0]![0];
              if (samplePt) crsSamples.push(samplePt);
              features.push({
                id: handle || `dxf-${entityCounter}`,
                sourceLayer: layerName,
                geometry: geom,
                properties: {
                  layer: layerName,
                  entityType,
                  patternName,
                  solidFill,
                },
                entityType,
              });
            }
          } else if (entityType === "POINT") {
            let x = 0, y = 0;
            for (const bp of body) {
              if (bp.code === 10) x = num(bp.value);
              else if (bp.code === 20) y = num(bp.value);
            }
            layerMeta.entityCount += 1;
            entityCounter += 1;
            crsSamples.push([x, y]);
            features.push({
              id: handle || `dxf-${entityCounter}`,
              sourceLayer: layerName,
              geometry: { type: "Point", coordinates: [x, y] },
              properties: { layer: layerName, entityType },
              entityType,
            });
          } else if (entityType === "TEXT") {
            let x10 = 0, y20 = 0, x11 = 0, y21 = 0;
            let hasAlign = false;
            let halign = 0;
            let valign = 0;
            let rawText = "";
            let rotationDeg = 0;
            let height = 0;
            for (const bp of body) {
              if (bp.code === 10) x10 = num(bp.value);
              else if (bp.code === 20) y20 = num(bp.value);
              else if (bp.code === 11) {
                x11 = num(bp.value);
                hasAlign = true;
              } else if (bp.code === 21) {
                y21 = num(bp.value);
                hasAlign = true;
              } else if (bp.code === 72) halign = intVal(bp.value, 0);
              else if (bp.code === 73) valign = intVal(bp.value, 0);
              else if (bp.code === 1) rawText = bp.value;
              else if (bp.code === 50) rotationDeg = num(bp.value, 0);
              else if (bp.code === 40) height = num(bp.value, 0);
            }
            const cleanText = decodeDxfUnicodeEscapes(rawText).trim();
            if (cleanText) {
              const useAlign = hasAlign && (halign !== 0 || valign !== 0) && !(x11 === 0 && y21 === 0);
              const pos: CoordPair = useAlign ? [x11, y21] : [x10, y20];
              layerMeta.entityCount += 1;
              crsSamples.push(pos);
              textEntities.push({
                text: cleanText,
                position: pos,
                layer: layerName,
                rotationDeg,
                height,
              });
            }
          } else if (entityType === "MTEXT") {
            let x = 0, y = 0;
            let rotationDeg = 0;
            let height = 0;
            const chunks: string[] = [];
            let tail = "";
            for (const bp of body) {
              if (bp.code === 10) x = num(bp.value);
              else if (bp.code === 20) y = num(bp.value);
              else if (bp.code === 3) chunks.push(bp.value);
              else if (bp.code === 1) tail = bp.value;
              else if (bp.code === 50) rotationDeg = num(bp.value, 0);
              else if (bp.code === 40) height = num(bp.value, 0);
            }
            const cleanText = stripMtextFormatting([...chunks, tail].join(""));
            if (cleanText) {
              layerMeta.entityCount += 1;
              crsSamples.push([x, y]);
              textEntities.push({
                text: cleanText,
                position: [x, y],
                layer: layerName,
                rotationDeg,
                height,
              });
            }
          } else if (entityType === "INSERT") {
            if (!includeInserts) {
              skippedInserts += 1;
              continue;
            }
            let x = 0, y = 0, blockName = "", rotation = 0, scaleX = 1, scaleY = 1;
            for (const bp of body) {
              if (bp.code === 2) blockName = decodeDxfUnicodeEscapes(bp.value.trim());
              else if (bp.code === 10) x = num(bp.value);
              else if (bp.code === 20) y = num(bp.value);
              else if (bp.code === 50) rotation = num(bp.value, 0);
              else if (bp.code === 41) scaleX = num(bp.value, 1);
              else if (bp.code === 42) scaleY = num(bp.value, 1);
            }
            layerMeta.entityCount += 1;
            entityCounter += 1;
            crsSamples.push([x, y]);
            features.push({
              id: handle || `dxf-${entityCounter}`,
              sourceLayer: layerName,
              geometry: { type: "Point", coordinates: [x, y] },
              properties: {
                layer: layerName,
                entityType: "INSERT",
                blockName,
                rotation,
                scaleX,
                scaleY,
              },
              entityType: "INSERT",
            });
          }
        }
        continue;
      }

      // Skip other sections (HEADER, CLASSES, BLOCKS, OBJECTS)
      while (i < pairs.length) {
        if (pairs[i]!.code === 0 && pairs[i]!.value.trim().toUpperCase() === "ENDSEC") {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    i += 1;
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
    format: "dxf",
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
