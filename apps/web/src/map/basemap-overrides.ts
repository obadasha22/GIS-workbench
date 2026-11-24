import type { FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import type { FilterSpecification } from "maplibre-gl";
import {
  FLOOR_HEIGHT_METRES,
  geometrySchema,
  type BasemapOverride,
  type CoordPair,
  type GeoJsonMultiPolygon,
  type GeoJsonPolygon,
} from "@damascus/shared";
import { measurement } from "./spatial";

export interface PickedBasemapBuilding {
  sourceId: string;
  source: "osm" | "ai";
  geometry: GeoJsonPolygon | GeoJsonMultiPolygon;
  point: [number, number];
  heightMeters: number | null;
  estimatedFloors: number;
  areaSqM: number;
  fragmentCount: number;
}

const SNAP_DECIMALS = 6; // ~0.11 m at Damascus latitude
const COLLINEAR_EPS = 1e-11;
const ON_SEGMENT_EPS = 1.5e-5; // ~1.5 m snap for MVT quantized tile seams

function snapCoord(c: number): number {
  const factor = 10 ** SNAP_DECIMALS;
  return Math.round(c * factor) / factor;
}

function pointKey(pt: CoordPair): string {
  return `${snapCoord(pt[0]).toFixed(SNAP_DECIMALS)},${snapCoord(pt[1]).toFixed(SNAP_DECIMALS)}`;
}

function samePoint(a: CoordPair, b: CoordPair): boolean {
  return pointKey(a) === pointKey(b);
}

function signedRingArea(ring: CoordPair[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

function cleanClosedRing(raw: Position[]): CoordPair[] | null {
  const pts: CoordPair[] = [];
  for (const pos of raw) {
    const lon = pos[0];
    const lat = pos[1];
    if (typeof lon !== "number" || typeof lat !== "number" || !Number.isFinite(lon) || !Number.isFinite(lat)) {
      continue;
    }
    const pair: CoordPair = [snapCoord(lon), snapCoord(lat)];
    if (pts.length === 0 || !samePoint(pts[pts.length - 1]!, pair)) {
      pts.push(pair);
    }
  }
  if (pts.length >= 2 && samePoint(pts[0]!, pts[pts.length - 1]!)) {
    pts.pop();
  }
  if (pts.length < 3) return null;
  pts.push([pts[0]![0], pts[0]![1]]);
  // Normalize outer rings to CCW so shared tile-seam edges run in opposite directions.
  if (signedRingArea(pts) < 0) {
    pts.reverse();
  }
  return pts;
}

function removeCollinearVertices(ring: CoordPair[]): CoordPair[] {
  const open = samePoint(ring[0]!, ring[ring.length - 1]!) ? ring.slice(0, -1) : [...ring];
  if (open.length <= 3) return [...open, open[0]!];

  const kept: CoordPair[] = [];
  for (let i = 0; i < open.length; i++) {
    const prev = open[(i - 1 + open.length) % open.length]!;
    const curr = open[i]!;
    const next = open[(i + 1) % open.length]!;
    const cross = (curr[0] - prev[0]) * (next[1] - curr[1]) - (curr[1] - prev[1]) * (next[0] - curr[0]);
    const dot = (curr[0] - prev[0]) * (next[0] - curr[0]) + (curr[1] - prev[1]) * (next[1] - curr[1]);
    if (Math.abs(cross) <= COLLINEAR_EPS && dot >= 0) continue;
    kept.push(curr);
  }
  if (kept.length < 3) return [...open, open[0]!];
  return [...kept, [kept[0]![0], kept[0]![1]]];
}

function projectionParamOnSegment(p: CoordPair, a: CoordPair, b: CoordPair): number | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-14) return null;
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
  if (t <= 1e-4 || t >= 1 - 1e-4) return null;
  const projX = a[0] + t * dx;
  const projY = a[1] + t * dy;
  const dist = Math.hypot(p[0] - projX, p[1] - projY);
  return dist <= ON_SEGMENT_EPS ? t : null;
}

interface DirectedEdge {
  from: CoordPair;
  to: CoordPair;
  fromKey: string;
  toKey: string;
}

function splitRingAtSharedVertices(ring: CoordPair[], allVertices: CoordPair[]): DirectedEdge[] {
  const edges: DirectedEdge[] = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    const splits: Array<{ t: number; pt: CoordPair }> = [];
    for (const v of allVertices) {
      if (samePoint(v, a) || samePoint(v, b)) continue;
      const t = projectionParamOnSegment(v, a, b);
      if (t !== null) splits.push({ t, pt: v });
    }
    splits.sort((u, w) => u.t - w.t);
    const chain: CoordPair[] = [a];
    for (const s of splits) {
      if (!samePoint(chain[chain.length - 1]!, s.pt)) chain.push(s.pt);
    }
    if (!samePoint(chain[chain.length - 1]!, b)) chain.push(b);
    for (let j = 0; j < chain.length - 1; j++) {
      const from = chain[j]!;
      const to = chain[j + 1]!;
      const fromKey = pointKey(from);
      const toKey = pointKey(to);
      if (fromKey !== toKey) {
        edges.push({ from, to, fromKey, toKey });
      }
    }
  }
  return edges;
}

function traceDirectedLoops(edges: DirectedEdge[]): CoordPair[][] {
  const outgoing = new Map<string, DirectedEdge[]>();
  for (const edge of edges) {
    const bucket = outgoing.get(edge.fromKey);
    if (bucket) bucket.push(edge);
    else outgoing.set(edge.fromKey, [edge]);
  }

  const used = new Set<DirectedEdge>();
  const loops: CoordPair[][] = [];

  for (const startEdge of edges) {
    if (used.has(startEdge)) continue;
    const loop: CoordPair[] = [startEdge.from];
    let current: DirectedEdge | undefined = startEdge;
    let guard = 0;

    while (current && !used.has(current) && guard < edges.length + 2) {
      used.add(current);
      loop.push(current.to);
      guard += 1;
      if (current.toKey === startEdge.fromKey) break;
      const candidates: DirectedEdge[] = outgoing.get(current.toKey) ?? [];
      current = candidates.find((e) => !used.has(e));
    }

    if (loop.length >= 4 && pointKey(loop[0]!) === pointKey(loop[loop.length - 1]!)) {
      const simplified = removeCollinearVertices(loop);
      if (simplified.length >= 4 && Math.abs(signedRingArea(simplified)) > 1e-12) {
        loops.push(simplified);
      }
    }
  }

  return loops;
}

function ringSignature(ring: CoordPair[]): string {
  const open = ring.slice(0, -1).map(pointKey);
  if (open.length === 0) return "";
  let minIdx = 0;
  for (let i = 1; i < open.length; i++) {
    if (open[i]! < open[minIdx]!) minIdx = i;
  }
  const rotated = [...open.slice(minIdx), ...open.slice(0, minIdx)];
  return rotated.join("|");
}

function fallbackLargestValid(polygons: CoordPair[][][]): GeoJsonPolygon | null {
  let best: GeoJsonPolygon | null = null;
  let bestArea = -1;
  for (const coords of polygons) {
    const candidate: GeoJsonPolygon = { type: "Polygon", coordinates: coords };
    const parsed = geometrySchema.safeParse(candidate);
    if (!parsed.success || parsed.data.type !== "Polygon") continue;
    const a = measurement(candidate).area;
    if (a > bestArea) {
      bestArea = a;
      best = candidate;
    }
  }
  return best;
}

/**
 * Stitches split MVT tile-seam building polygon fragments sharing the same `source_id`
 * into a single clean footprint by canceling opposite directed seam half-edges.
 */
export function stitchBuildingFootprint(
  geometries: readonly (Polygon | MultiPolygon)[],
): GeoJsonPolygon | GeoJsonMultiPolygon | null {
  const rawPolygons: CoordPair[][][] = [];
  const seenSignatures = new Set<string>();

  for (const geom of geometries) {
    const parts = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    for (const part of parts) {
      if (part.length === 0) continue;
      const outer = cleanClosedRing(part[0]!);
      if (!outer) continue;
      const sig = ringSignature(outer);
      if (seenSignatures.has(sig)) continue;
      seenSignatures.add(sig);
      const holes: CoordPair[][] = [];
      for (let i = 1; i < part.length; i++) {
        const hole = cleanClosedRing(part[i]!);
        if (hole) {
          // Ensure holes are CW
          if (signedRingArea(hole) > 0) hole.reverse();
          holes.push(hole);
        }
      }
      rawPolygons.push([outer, ...holes]);
    }
  }

  if (rawPolygons.length === 0) return null;
  if (rawPolygons.length === 1) {
    const single: GeoJsonPolygon = { type: "Polygon", coordinates: rawPolygons[0]! };
    return geometrySchema.safeParse(single).success ? single : fallbackLargestValid(rawPolygons);
  }

  // Collect all unique vertices across outer rings for T-junction seam splitting.
  const allVertices: CoordPair[] = [];
  const seenVerts = new Set<string>();
  for (const poly of rawPolygons) {
    for (const pt of poly[0]!.slice(0, -1)) {
      const key = pointKey(pt);
      if (!seenVerts.has(key)) {
        seenVerts.add(key);
        allVertices.push(pt);
      }
    }
  }

  // Build half-edges and cancel opposite pairs (u -> v cancels v -> u along shared tile seams).
  const edgeMultiset = new Map<string, DirectedEdge[]>();
  const edgeId = (fromKey: string, toKey: string) => `${fromKey}=>${toKey}`;

  for (const poly of rawPolygons) {
    const edges = splitRingAtSharedVertices(poly[0]!, allVertices);
    for (const edge of edges) {
      const reverseId = edgeId(edge.toKey, edge.fromKey);
      const revBucket = edgeMultiset.get(reverseId);
      if (revBucket && revBucket.length > 0) {
        revBucket.pop();
        if (revBucket.length === 0) edgeMultiset.delete(reverseId);
      } else {
        const fwdId = edgeId(edge.fromKey, edge.toKey);
        const fwdBucket = edgeMultiset.get(fwdId);
        if (fwdBucket) fwdBucket.push(edge);
        else edgeMultiset.set(fwdId, [edge]);
      }
    }
  }

  const remainingEdges: DirectedEdge[] = [];
  for (const bucket of edgeMultiset.values()) {
    remainingEdges.push(...bucket);
  }

  const loops = traceDirectedLoops(remainingEdges);
  const outerLoops = loops.filter((loop) => signedRingArea(loop) > 0);
  const preservedHoles = rawPolygons.flatMap((poly) => poly.slice(1));

  if (outerLoops.length === 1) {
    const stitched: GeoJsonPolygon = {
      type: "Polygon",
      coordinates: [outerLoops[0]!, ...preservedHoles],
    };
    if (geometrySchema.safeParse(stitched).success) return stitched;
    // Try without holes if holes caused a validation error.
    const outerOnly: GeoJsonPolygon = { type: "Polygon", coordinates: [outerLoops[0]!] };
    if (geometrySchema.safeParse(outerOnly).success) return outerOnly;
  } else if (outerLoops.length > 1) {
    const multi: GeoJsonMultiPolygon = {
      type: "MultiPolygon",
      coordinates: outerLoops.map((loop) => [loop]),
    };
    if (geometrySchema.safeParse(multi).success) return multi;
  }

  return fallbackLargestValid(rawPolygons);
}

/** Extracts a stable basemap building identifier (`source_id` preferred, else tile feature `id`). */
export function extractBasemapSourceId(feature: {
  id?: string | number;
  properties?: Record<string, unknown> | null;
}): string | null {
  const raw = feature.properties?.source_id;
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  if (typeof feature.id === "string" && feature.id.trim()) return feature.id.trim();
  if (typeof feature.id === "number" && Number.isFinite(feature.id)) return String(feature.id);
  return null;
}

/** Estimates whole floors from basemap building height properties (`render_height` / `height`). */
export function estimateBuildingFloors(properties?: Record<string, unknown> | null): {
  heightMeters: number | null;
  estimatedFloors: number;
} {
  const rawHeight = Number(properties?.render_height ?? properties?.height);
  if (Number.isFinite(rawHeight) && rawHeight > 0) {
    return {
      heightMeters: Math.round(rawHeight * 10) / 10,
      estimatedFloors: Math.max(1, Math.min(100, Math.round(rawHeight / FLOOR_HEIGHT_METRES))),
    };
  }
  return { heightMeters: null, estimatedFloors: 2 };
}

/**
 * Composes a MapLibre filter that excludes hidden `source_id` buildings while preserving
 * the basemap layer's original filter expression intact.
 */
export function composeHideBuildingsFilter(
  baseFilter: FilterSpecification | undefined,
  hiddenSourceIds: readonly string[],
): FilterSpecification | undefined {
  const clean = [...new Set(hiddenSourceIds.map((id) => id.trim()).filter(Boolean))];
  if (clean.length === 0) return baseFilter;
  const exclude: FilterSpecification = [
    "!",
    ["in", ["coalesce", ["to-string", ["get", "source_id"]], ""], ["literal", clean]],
  ];
  if (!baseFilter) return exclude;
  return ["all", baseFilter, exclude] as FilterSpecification;
}

/** Collects active `hide_building` `sourceId`s from a workspace's basemap overrides. */
export function hiddenBuildingSourceIds(overrides: readonly BasemapOverride[]): string[] {
  return [
    ...new Set(
      overrides
        .filter((o) => o.kind === "hide_building" && typeof o.sourceId === "string" && o.sourceId.trim())
        .map((o) => o.sourceId!.trim()),
    ),
  ];
}

/** GeoJSON FeatureCollection for clear-zone demolition masks rendered above basemap buildings. */
export function clearZonesCollection(overrides: readonly BasemapOverride[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: overrides
      .filter(
        (o) =>
          o.kind === "clear_zone" &&
          (o.geometry.type === "Polygon" || o.geometry.type === "MultiPolygon"),
      )
      .map((o) => ({
        type: "Feature" as const,
        id: o.id,
        geometry: o.geometry,
        properties: {
          id: o.id,
          published: o.published,
          reason: o.reason ?? "",
        },
      })),
  };
}

/** GeoJSON FeatureCollection for translucent dashed ghost preview outlines (all override kinds). */
export function ghostOverridesCollection(overrides: readonly BasemapOverride[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: overrides.map((o) => {
      const action =
        o.kind === "clear_zone"
          ? "clear_zone"
          : o.replacedByFeatureId
            ? "replace"
            : "hide";
      return {
        type: "Feature" as const,
        id: o.id,
        geometry: o.geometry,
        properties: {
          id: o.id,
          kind: o.kind,
          action,
          sourceId: o.sourceId ?? "",
          published: o.published,
          reason: o.reason ?? "",
        },
      };
    }),
  };
}
