import * as polygonClippingMod from "polygon-clipping";
import type {
  MultiPolygon as PcMultiPolygon,
  Pair as PcPair,
  Polygon as PcPolygon,
  Ring as PcRing,
} from "polygon-clipping";
import type { LineString, MultiLineString, MultiPolygon, Polygon, Position } from "geojson";
import {
  fromWgs84,
  geodesicDistance,
  geodesicLineLength,
  toWgs84,
  type CoordPair,
} from "@damascus/shared";
import { measurement } from "./spatial";

type PcGeom = PcPolygon | PcMultiPolygon;

type PolygonClippingApi = {
  union: (geom: PcGeom, ...geoms: PcGeom[]) => PcMultiPolygon;
};

const pc: PolygonClippingApi =
  (polygonClippingMod as unknown as { default?: PolygonClippingApi }).default ??
  (polygonClippingMod as unknown as PolygonClippingApi);

const METRIC_CRS = "EPSG:32637" as const;
const DEFAULT_SNAP_TOLERANCE_M = 1.5;
const DEFAULT_MAX_SNAP_M = 80;
const MIN_CORRIDOR_WIDTH_M = 1;
const MAX_CORRIDOR_WIDTH_M = 120;
const DEFAULT_ARROW_SPACING_M = 30;
const DEDUP_EPSILON_M = 1e-5;
const JOIN_DISK_SIDES = 16;

const DEFAULT_EXCLUDED_CLASSES = ["rail", "transit", "ferry", "aerialway"] as const;

/** Cost multipliers by OpenMapTiles `transportation` class (all >= 1.0 so Euclidean * min is admissible). */
export const ROAD_CLASS_COST_MULTIPLIERS: Readonly<Record<string, number>> = {
  motorway: 1.0,
  trunk: 1.05,
  primary: 1.1,
  secondary: 1.2,
  tertiary: 1.3,
  minor: 1.5,
  unclassified: 1.5,
  residential: 1.5,
  living_street: 1.65,
  service: 1.8,
  track: 2.0,
  path: 2.2,
  footway: 2.2,
  cycleway: 2.2,
  pedestrian: 2.2,
};

const DEFAULT_ROAD_COST_MULTIPLIER = 1.4;

export interface RoadFeatureProperties {
  class?: string;
  subclass?: string;
  oneway?: number | boolean | string;
  name?: string;
  "name:ar"?: string;
  "name:en"?: string;
  [key: string]: unknown;
}

export interface RoadInputFeature {
  id?: string | number;
  geometry: LineString | MultiLineString;
  properties?: RoadFeatureProperties | null;
}

export interface BuildRoadGraphOptions {
  /** Tolerance in metres for snapping shared endpoints and mid-segment T-junctions/crossings. Default: `1.5`. */
  snapToleranceMeters?: number;
  /** Respect `oneway` (`1` forward, `-1` reverse) properties by default during routing. Default: `true`. */
  respectOneway?: boolean;
  /** OpenMapTiles `class` values to ignore when building the road graph. */
  excludeClasses?: readonly string[];
}

export interface RoadGraphNode {
  id: number;
  utm: CoordPair;
  lngLat: CoordPair;
}

export interface RoadGraphEdge {
  id: number;
  from: number;
  to: number;
  lengthMeters: number;
  costMultiplier: number;
  /** `1` = `from -> to` only, `-1` = `to -> from` only, `0` = bidirectional. */
  oneway: -1 | 0 | 1;
  roadClass: string;
  subclass?: string;
  name?: string;
  nameAr?: string;
  nameEn?: string;
  sourceId?: string | number;
}

export interface DirectedAdjacency {
  edgeId: number;
  to: number;
  lengthMeters: number;
  weight: number;
  allowedWhenRespectingOneway: boolean;
}

export interface RoadGraph {
  nodes: RoadGraphNode[];
  edges: RoadGraphEdge[];
  adjacency: DirectedAdjacency[][];
  respectOneway: boolean;
  snapToleranceMeters: number;
  minCostMultiplier: number;
}

export interface SnappedRoadPoint {
  lngLat: CoordPair;
  utm: CoordPair;
  distanceMeters: number;
  edgeId: number;
  /** Fractional position along the edge from `edge.from` (`0`) to `edge.to` (`1`). */
  t: number;
}

export interface RouteAStarOptions {
  /** Maximum snap distance in metres from input points to nearest road edge. Default: `80`. */
  maxSnapMeters?: number;
  /** Override the graph's default `respectOneway` behavior for this query. */
  respectOneway?: boolean;
}

export interface RouteResult {
  geometry: LineString;
  distanceMeters: number;
  snappedStart: CoordPair;
  snappedEnd: CoordPair;
  roadNames: string[];
  isFallbackStraightLine: boolean;
}

export interface StreetCorridorOptions {
  oneway?: boolean;
  arrowSpacingMeters?: number;
}

export interface CorridorArrowPoint {
  lngLat: CoordPair;
  bearingDeg: number;
}

export interface StreetCorridorResult {
  corridor: Polygon | MultiPolygon;
  roadWidthMeters: number;
  areaSqM: number;
  centerlineLengthMeters: number;
  oneway: boolean;
  arrows: CorridorArrowPoint[];
}

interface RawSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  length: number;
  roadClass: string;
  subclass?: string;
  costMultiplier: number;
  oneway: -1 | 0 | 1;
  name?: string;
  nameAr?: string;
  nameEn?: string;
  sourceId?: string | number;
}

function toCoordPair(pos: Position): CoordPair {
  const lon = pos[0];
  const lat = pos[1];
  if (
    typeof lon !== "number" ||
    typeof lat !== "number" ||
    !Number.isFinite(lon) ||
    !Number.isFinite(lat)
  ) {
    throw new RangeError("Non-finite coordinate in road geometry");
  }
  return [lon, lat];
}

function parseOneway(raw: unknown): -1 | 0 | 1 {
  if (raw === 1 || raw === "1" || raw === true || raw === "yes" || raw === "true") return 1;
  if (raw === -1 || raw === "-1" || raw === "reverse") return -1;
  return 0;
}

function pickString(val: unknown): string | undefined {
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function roadClassMultiplier(roadClass: string | undefined): number {
  if (!roadClass) return DEFAULT_ROAD_COST_MULTIPLIER;
  return ROAD_CLASS_COST_MULTIPLIERS[roadClass.toLowerCase()] ?? DEFAULT_ROAD_COST_MULTIPLIER;
}

function projectPointToSegmentUtm(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { x: number; y: number; t: number; distSq: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0) {
    const ex = px - ax;
    const ey = py - ay;
    return { x: ax, y: ay, t: 0, distSq: ex * ex + ey * ey };
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const x = ax + t * dx;
  const y = ay + t * dy;
  const ex = px - x;
  const ey = py - y;
  return { x, y, t, distSq: ex * ex + ey * ey };
}

/** Proper 2D segment intersection returning parameters `(t, u)` in `[0, 1]` when non-parallel segments intersect. */
function segmentIntersectionParams(
  a: RawSegment,
  b: RawSegment,
): { t: number; u: number } | null {
  const rx = a.bx - a.ax;
  const ry = a.by - a.ay;
  const sx = b.bx - b.ax;
  const sy = b.by - b.ay;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) <= 1e-12) return null;

  const qpx = b.ax - a.ax;
  const qpy = b.ay - a.ay;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return {
    t: Math.min(1, Math.max(0, t)),
    u: Math.min(1, Math.max(0, u)),
  };
}

function gridKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

/**
 * Build a noded, metric-weighted road graph in `EPSG:32637` from GeoJSON `LineString` / `MultiLineString`
 * features (matching OpenMapTiles `transportation` properties). Splits segments at shared endpoints,
 * mid-segment T-junctions, and crossings within `snapToleranceMeters`.
 */
export function buildRoadGraph(
  features: readonly RoadInputFeature[],
  options: BuildRoadGraphOptions = {},
): RoadGraph {
  const snapTol =
    options.snapToleranceMeters !== undefined &&
    Number.isFinite(options.snapToleranceMeters) &&
    options.snapToleranceMeters >= 0
      ? options.snapToleranceMeters
      : DEFAULT_SNAP_TOLERANCE_M;
  const respectOneway = options.respectOneway ?? true;
  const excluded = new Set(
    (options.excludeClasses ?? DEFAULT_EXCLUDED_CLASSES).map((c) => c.toLowerCase()),
  );

  // 1. Extract and project atomic raw segments into EPSG:32637 metres.
  const rawSegments: RawSegment[] = [];

  for (const feature of features) {
    const props = feature.properties ?? {};
    const roadClass = pickString(props.class)?.toLowerCase() ?? "unknown";
    if (roadClass !== "unknown" && excluded.has(roadClass)) continue;

    const subclass = pickString(props.subclass);
    const oneway = parseOneway(props.oneway);
    const costMultiplier = roadClassMultiplier(roadClass);
    const name = pickString(props.name);
    const nameAr = pickString(props["name:ar"]);
    const nameEn = pickString(props["name:en"]);

    const lines =
      feature.geometry.type === "LineString"
        ? [feature.geometry.coordinates]
        : feature.geometry.coordinates;

    for (const line of lines) {
      if (line.length < 2) continue;
      const utmPts: CoordPair[] = [];
      for (const pos of line) {
        const pt = fromWgs84(toCoordPair(pos), METRIC_CRS);
        const prev = utmPts[utmPts.length - 1];
        if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > DEDUP_EPSILON_M) {
          utmPts.push(pt);
        }
      }
      for (let i = 0; i < utmPts.length - 1; i++) {
        const a = utmPts[i]!;
        const b = utmPts[i + 1]!;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length <= DEDUP_EPSILON_M) continue;
        rawSegments.push({
          ax: a[0],
          ay: a[1],
          bx: b[0],
          by: b[1],
          length,
          roadClass,
          subclass,
          costMultiplier,
          oneway,
          name,
          nameAr,
          nameEn,
          sourceId: feature.id,
        });
      }
    }
  }

  if (rawSegments.length === 0) {
    return {
      nodes: [],
      edges: [],
      adjacency: [],
      respectOneway,
      snapToleranceMeters: snapTol,
      minCostMultiplier: 1,
    };
  }

  // 2. Spatial grid index over raw segment bounding boxes (expanded by snapTol) for fast noding.
  const segCellSize = Math.max(snapTol * 4, 25);
  const segGrid = new Map<string, number[]>();
  const segMinX = new Float64Array(rawSegments.length);
  const segMinY = new Float64Array(rawSegments.length);
  const segMaxX = new Float64Array(rawSegments.length);
  const segMaxY = new Float64Array(rawSegments.length);

  for (let i = 0; i < rawSegments.length; i++) {
    const s = rawSegments[i]!;
    const minX = Math.min(s.ax, s.bx) - snapTol;
    const minY = Math.min(s.ay, s.by) - snapTol;
    const maxX = Math.max(s.ax, s.bx) + snapTol;
    const maxY = Math.max(s.ay, s.by) + snapTol;
    segMinX[i] = minX;
    segMinY[i] = minY;
    segMaxX[i] = maxX;
    segMaxY[i] = maxY;

    const cMinX = Math.floor(minX / segCellSize);
    const cMaxX = Math.floor(maxX / segCellSize);
    const cMinY = Math.floor(minY / segCellSize);
    const cMaxY = Math.floor(maxY / segCellSize);
    for (let cx = cMinX; cx <= cMaxX; cx++) {
      for (let cy = cMinY; cy <= cMaxY; cy++) {
        const k = gridKey(cx, cy);
        let bucket = segGrid.get(k);
        if (!bucket) {
          bucket = [];
          segGrid.set(k, bucket);
        }
        bucket.push(i);
      }
    }
  }

  const splitParams: number[][] = Array.from({ length: rawSegments.length }, () => []);
  const tolSq = snapTol * snapTol;
  const checkedPairs = new Set<string>();

  const maybeAddInteriorSplit = (segIdx: number, t: number) => {
    const len = rawSegments[segIdx]!.length;
    if (t * len > 1e-4 && (1 - t) * len > 1e-4) {
      splitParams[segIdx]!.push(t);
    }
  };

  const checkEndpointToSegment = (px: number, py: number, targetIdx: number) => {
    const target = rawSegments[targetIdx]!;
    // If point is already within snapTol of either endpoint of target, vertex welding handles it directly.
    const distASq = (px - target.ax) ** 2 + (py - target.ay) ** 2;
    const distBSq = (px - target.bx) ** 2 + (py - target.by) ** 2;
    if (distASq <= tolSq || distBSq <= tolSq) return;

    const proj = projectPointToSegmentUtm(px, py, target.ax, target.ay, target.bx, target.by);
    if (proj.distSq <= tolSq && proj.t > 0 && proj.t < 1) {
      maybeAddInteriorSplit(targetIdx, proj.t);
    }
  };

  for (const bucket of segGrid.values()) {
    const m = bucket.length;
    for (let a = 0; a < m; a++) {
      const i = bucket[a]!;
      for (let b = a + 1; b < m; b++) {
        const j = bucket[b]!;
        const lo = i < j ? i : j;
        const hi = i < j ? j : i;
        if (
          segMaxX[lo]! < segMinX[hi]! ||
          segMaxX[hi]! < segMinX[lo]! ||
          segMaxY[lo]! < segMinY[hi]! ||
          segMaxY[hi]! < segMinY[lo]!
        ) {
          continue;
        }
        const pairKey = `${lo}:${hi}`;
        if (checkedPairs.has(pairKey)) continue;
        checkedPairs.add(pairKey);

        const segLo = rawSegments[lo]!;
        const segHi = rawSegments[hi]!;

        // Proper X-crossing or T-intersection between segments
        const hit = segmentIntersectionParams(segLo, segHi);
        if (hit) {
          maybeAddInteriorSplit(lo, hit.t);
          maybeAddInteriorSplit(hi, hit.u);
        }

        // Mid-segment T-junction snapping within snapTol
        if (snapTol > 0) {
          checkEndpointToSegment(segLo.ax, segLo.ay, hi);
          checkEndpointToSegment(segLo.bx, segLo.by, hi);
          checkEndpointToSegment(segHi.ax, segHi.ay, lo);
          checkEndpointToSegment(segHi.bx, segHi.by, lo);
        }
      }
    }
  }

  // 3. Emit split sub-segments and weld vertices into graph nodes within snapTol.
  const nodes: RoadGraphNode[] = [];
  const nodeCellSize = Math.max(snapTol, 0.5);
  const nodeGrid = new Map<string, number[]>();

  const getOrCreateNode = (x: number, y: number, forbidNodeId: number): number => {
    const cx = Math.floor(x / nodeCellSize);
    const cy = Math.floor(y / nodeCellSize);
    let bestId = -1;
    let bestDistSq = tolSq;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = nodeGrid.get(gridKey(cx + dx, cy + dy));
        if (!bucket) continue;
        for (const id of bucket) {
          if (id === forbidNodeId) continue;
          const node = nodes[id]!;
          const dSq = (node.utm[0] - x) ** 2 + (node.utm[1] - y) ** 2;
          if (dSq <= bestDistSq) {
            bestDistSq = dSq;
            bestId = id;
          }
        }
      }
    }

    if (bestId !== -1) return bestId;

    const id = nodes.length;
    const utm: CoordPair = [x, y];
    nodes.push({
      id,
      utm,
      lngLat: toWgs84(utm, METRIC_CRS),
    });
    const k = gridKey(cx, cy);
    let bucket = nodeGrid.get(k);
    if (!bucket) {
      bucket = [];
      nodeGrid.set(k, bucket);
    }
    bucket.push(id);
    return id;
  };

  const edges: RoadGraphEdge[] = [];
  const adjacency: DirectedAdjacency[][] = [];
  let minCostMultiplier = Number.POSITIVE_INFINITY;

  const ensureAdjCapacity = (nodeId: number) => {
    while (adjacency.length <= nodeId) {
      adjacency.push([]);
    }
  };

  for (let i = 0; i < rawSegments.length; i++) {
    const seg = rawSegments[i]!;
    const params = splitParams[i]!;
    params.sort((a, b) => a - b);

    const cuts: number[] = [0];
    for (const t of params) {
      const prevT = cuts[cuts.length - 1]!;
      if ((t - prevT) * seg.length > 1e-4 && (1 - t) * seg.length > 1e-4) {
        cuts.push(t);
      }
    }
    cuts.push(1);

    for (let k = 0; k < cuts.length - 1; k++) {
      const t0 = cuts[k]!;
      const t1 = cuts[k + 1]!;
      const x0 = seg.ax + (seg.bx - seg.ax) * t0;
      const y0 = seg.ay + (seg.by - seg.ay) * t0;
      const x1 = seg.ax + (seg.bx - seg.ax) * t1;
      const y1 = seg.ay + (seg.by - seg.ay) * t1;

      const subLen = Math.hypot(x1 - x0, y1 - y0);
      if (subLen <= DEDUP_EPSILON_M) continue;

      const fromId = getOrCreateNode(x0, y0, -1);
      // Do not collapse a genuine non-degenerate sub-segment onto its own start node.
      const toId = getOrCreateNode(x1, y1, subLen > 1e-3 ? fromId : -1);
      if (fromId === toId) continue;

      const fromNode = nodes[fromId]!;
      const toNode = nodes[toId]!;
      const lengthMeters = Math.hypot(
        toNode.utm[0] - fromNode.utm[0],
        toNode.utm[1] - fromNode.utm[1],
      );
      if (lengthMeters <= DEDUP_EPSILON_M) continue;

      const edgeId = edges.length;
      const edge: RoadGraphEdge = {
        id: edgeId,
        from: fromId,
        to: toId,
        lengthMeters,
        costMultiplier: seg.costMultiplier,
        oneway: seg.oneway,
        roadClass: seg.roadClass,
        subclass: seg.subclass,
        name: seg.name,
        nameAr: seg.nameAr,
        nameEn: seg.nameEn,
        sourceId: seg.sourceId,
      };
      edges.push(edge);

      if (seg.costMultiplier < minCostMultiplier) {
        minCostMultiplier = seg.costMultiplier;
      }

      const weight = lengthMeters * seg.costMultiplier;
      ensureAdjCapacity(Math.max(fromId, toId));
      adjacency[fromId]!.push({
        edgeId,
        to: toId,
        lengthMeters,
        weight,
        allowedWhenRespectingOneway: seg.oneway !== -1,
      });
      adjacency[toId]!.push({
        edgeId,
        to: fromId,
        lengthMeters,
        weight,
        allowedWhenRespectingOneway: seg.oneway !== 1,
      });
    }
  }

  ensureAdjCapacity(nodes.length - 1);

  return {
    nodes,
    edges,
    adjacency,
    respectOneway,
    snapToleranceMeters: snapTol,
    minCostMultiplier: Number.isFinite(minCostMultiplier) ? minCostMultiplier : 1,
  };
}

/**
 * Project a WGS84 `[lng, lat]` point onto the closest point along any edge in the road graph.
 * Returns `null` if the graph is empty or the closest edge exceeds `maxSnapMeters`.
 */
export function snapPointToRoadGraph(
  graph: RoadGraph,
  lngLat: CoordPair,
  maxSnapMeters = DEFAULT_MAX_SNAP_M,
): SnappedRoadPoint | null {
  if (graph.edges.length === 0 || !Number.isFinite(maxSnapMeters) || maxSnapMeters < 0) {
    return null;
  }
  const [px, py] = fromWgs84(lngLat, METRIC_CRS);
  let bestDistSq = maxSnapMeters * maxSnapMeters;
  let bestEdgeId = -1;
  let bestX = 0;
  let bestY = 0;
  let bestT = 0;

  for (const edge of graph.edges) {
    const a = graph.nodes[edge.from]!.utm;
    const b = graph.nodes[edge.to]!.utm;
    const proj = projectPointToSegmentUtm(px, py, a[0], a[1], b[0], b[1]);
    if (proj.distSq <= bestDistSq) {
      bestDistSq = proj.distSq;
      bestEdgeId = edge.id;
      bestX = proj.x;
      bestY = proj.y;
      bestT = proj.t;
    }
  }

  if (bestEdgeId === -1) return null;
  const utm: CoordPair = [bestX, bestY];
  return {
    lngLat: toWgs84(utm, METRIC_CRS),
    utm,
    distanceMeters: Math.sqrt(bestDistSq),
    edgeId: bestEdgeId,
    t: bestT,
  };
}

interface HeapItem {
  node: number;
  f: number;
}

class MinHeap {
  private readonly items: HeapItem[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: HeapItem): void {
    const arr = this.items;
    arr.push(item);
    let idx = arr.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (arr[parent]!.f <= arr[idx]!.f) break;
      const tmp = arr[parent]!;
      arr[parent] = arr[idx]!;
      arr[idx] = tmp;
      idx = parent;
    }
  }

  pop(): HeapItem | undefined {
    const arr = this.items;
    if (arr.length === 0) return undefined;
    const top = arr[0]!;
    const last = arr.pop()!;
    if (arr.length > 0) {
      arr[0] = last;
      let idx = 0;
      const len = arr.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && arr[left]!.f < arr[smallest]!.f) smallest = left;
        if (right < len && arr[right]!.f < arr[smallest]!.f) smallest = right;
        if (smallest === idx) break;
        const tmp = arr[idx]!;
        arr[idx] = arr[smallest]!;
        arr[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  }
}

function edgeDisplayName(edge: RoadGraphEdge): string | undefined {
  return edge.name ?? edge.nameAr ?? edge.nameEn;
}

function pushUniqueCoord(coords: CoordPair[], pt: CoordPair): void {
  const prev = coords[coords.length - 1];
  if (!prev || Math.abs(prev[0] - pt[0]) > 1e-10 || Math.abs(prev[1] - pt[1]) > 1e-10) {
    coords.push([pt[0], pt[1]]);
  }
}

function fallbackStraightLine(start: CoordPair, end: CoordPair): RouteResult {
  const dist = geodesicDistance(start, end).meters;
  return {
    geometry: {
      type: "LineString",
      coordinates: [
        [start[0], start[1]],
        [end[0], end[1]],
      ],
    },
    distanceMeters: dist,
    snappedStart: [start[0], start[1]],
    snappedEnd: [end[0], end[1]],
    roadNames: [],
    isFallbackStraightLine: true,
  };
}

/**
 * Snap start and end points onto the road graph (virtual-splitting their snapped edges) and
 * compute the optimal route via A* with an admissible Euclidean metric heuristic.
 * Falls back cleanly to a straight line (`isFallbackStraightLine: true`) if snapping fails or nodes are unreachable.
 */
export function routeAStar(
  graph: RoadGraph,
  startLngLat: CoordPair,
  endLngLat: CoordPair,
  options: RouteAStarOptions = {},
): RouteResult {
  const maxSnap = options.maxSnapMeters ?? DEFAULT_MAX_SNAP_M;
  const enforceOneway = options.respectOneway ?? graph.respectOneway;

  const snappedStart = snapPointToRoadGraph(graph, startLngLat, maxSnap);
  const snappedEnd = snapPointToRoadGraph(graph, endLngLat, maxSnap);

  if (!snappedStart || !snappedEnd) {
    return fallbackStraightLine(
      snappedStart?.lngLat ?? startLngLat,
      snappedEnd?.lngLat ?? endLngLat,
    );
  }

  const baseNodeCount = graph.nodes.length;
  const START_ID = baseNodeCount;
  const END_ID = baseNodeCount + 1;
  const totalNodes = baseNodeCount + 2;

  const startEdge = graph.edges[snappedStart.edgeId]!;
  const endEdge = graph.edges[snappedEnd.edgeId]!;

  // Virtual outgoing edges from START_ID and incoming edges to END_ID.
  const startOutgoing: Array<{ to: number; weight: number; edgeId: number }> = [];
  const endIncomingFrom = new Map<number, Array<{ weight: number; edgeId: number }>>();

  const addEndIncoming = (fromNode: number, weight: number, edgeId: number) => {
    let list = endIncomingFrom.get(fromNode);
    if (!list) {
      list = [];
      endIncomingFrom.set(fromNode, list);
    }
    list.push({ weight, edgeId });
  };

  // Start virtual splits
  const startToToLen = (1 - snappedStart.t) * startEdge.lengthMeters;
  const startToFromLen = snappedStart.t * startEdge.lengthMeters;
  if (!enforceOneway || startEdge.oneway !== -1) {
    startOutgoing.push({
      to: startEdge.to,
      weight: startToToLen * startEdge.costMultiplier,
      edgeId: startEdge.id,
    });
  }
  if (!enforceOneway || startEdge.oneway !== 1) {
    startOutgoing.push({
      to: startEdge.from,
      weight: startToFromLen * startEdge.costMultiplier,
      edgeId: startEdge.id,
    });
  }

  // End virtual splits
  const fromToEndLen = snappedEnd.t * endEdge.lengthMeters;
  const toToEndLen = (1 - snappedEnd.t) * endEdge.lengthMeters;
  if (!enforceOneway || endEdge.oneway !== -1) {
    addEndIncoming(endEdge.from, fromToEndLen * endEdge.costMultiplier, endEdge.id);
  }
  if (!enforceOneway || endEdge.oneway !== 1) {
    addEndIncoming(endEdge.to, toToEndLen * endEdge.costMultiplier, endEdge.id);
  }

  // Direct link when start & end snap to the same edge and direction is permitted.
  if (startEdge.id === endEdge.id) {
    const dt = snappedEnd.t - snappedStart.t;
    const directAllowed =
      Math.abs(dt) <= 1e-12 ||
      !enforceOneway ||
      startEdge.oneway === 0 ||
      (startEdge.oneway === 1 && dt >= 0) ||
      (startEdge.oneway === -1 && dt <= 0);
    if (directAllowed) {
      startOutgoing.push({
        to: END_ID,
        weight: Math.abs(dt) * startEdge.lengthMeters * startEdge.costMultiplier,
        edgeId: startEdge.id,
      });
    }
  }

  const endUtm = snappedEnd.utm;
  const minMult = graph.minCostMultiplier;
  const heuristic = (nodeId: number): number => {
    if (nodeId === END_ID) return 0;
    const pt = nodeId === START_ID ? snappedStart.utm : graph.nodes[nodeId]!.utm;
    return Math.hypot(endUtm[0] - pt[0], endUtm[1] - pt[1]) * minMult;
  };

  const gScore = new Float64Array(totalNodes);
  gScore.fill(Number.POSITIVE_INFINITY);
  const prevNode = new Int32Array(totalNodes);
  prevNode.fill(-1);
  const prevEdge = new Int32Array(totalNodes);
  prevEdge.fill(-1);
  const closed = new Uint8Array(totalNodes);

  gScore[START_ID] = 0;
  const open = new MinHeap();
  open.push({ node: START_ID, f: heuristic(START_ID) });

  let found = false;
  while (open.size > 0) {
    const current = open.pop()!;
    const u = current.node;
    if (closed[u]) continue;
    closed[u] = 1;
    if (u === END_ID) {
      found = true;
      break;
    }

    const gU = gScore[u]!;
    const relax = (v: number, weight: number, edgeId: number) => {
      if (closed[v]) return;
      const tentative = gU + weight;
      if (tentative < gScore[v]!) {
        gScore[v] = tentative;
        prevNode[v] = u;
        prevEdge[v] = edgeId;
        open.push({ node: v, f: tentative + heuristic(v) });
      }
    };

    if (u === START_ID) {
      for (const link of startOutgoing) {
        relax(link.to, link.weight, link.edgeId);
      }
    } else {
      const adjList = graph.adjacency[u];
      if (adjList) {
        for (const adj of adjList) {
          if (enforceOneway && !adj.allowedWhenRespectingOneway) continue;
          relax(adj.to, adj.weight, adj.edgeId);
        }
      }
      const endLinks = endIncomingFrom.get(u);
      if (endLinks) {
        for (const link of endLinks) {
          relax(END_ID, link.weight, link.edgeId);
        }
      }
    }
  }

  if (!found) {
    return fallbackStraightLine(snappedStart.lngLat, snappedEnd.lngLat);
  }

  // Reconstruct node sequence and road names.
  const nodePath: number[] = [];
  const edgePath: number[] = [];
  let cursor = END_ID;
  while (cursor !== -1) {
    nodePath.push(cursor);
    const eId = prevEdge[cursor]!;
    if (eId !== -1) edgePath.push(eId);
    cursor = prevNode[cursor]!;
  }
  nodePath.reverse();
  edgePath.reverse();

  const coords: CoordPair[] = [];
  for (const nodeId of nodePath) {
    const pt =
      nodeId === START_ID
        ? snappedStart.lngLat
        : nodeId === END_ID
          ? snappedEnd.lngLat
          : graph.nodes[nodeId]!.lngLat;
    pushUniqueCoord(coords, pt);
  }
  if (coords.length === 1) {
    coords.push([coords[0]![0], coords[0]![1]]);
  }

  const roadNames: string[] = [];
  const seenNames = new Set<string>();
  for (const eId of edgePath) {
    const name = edgeDisplayName(graph.edges[eId]!);
    if (name && !seenNames.has(name)) {
      seenNames.add(name);
      roadNames.push(name);
    }
  }

  const distanceMeters = geodesicLineLength(coords).totalMeters;

  return {
    geometry: {
      type: "LineString",
      coordinates: coords,
    },
    distanceMeters,
    snappedStart: [snappedStart.lngLat[0], snappedStart.lngLat[1]],
    snappedEnd: [snappedEnd.lngLat[0], snappedEnd.lngLat[1]],
    roadNames,
    isFallbackStraightLine: false,
  };
}

/**
 * Route across an ordered sequence of 2+ waypoints, stitching each A* leg cleanly
 * without duplicate junction vertices.
 */
export function routeViaWaypoints(
  graph: RoadGraph,
  waypoints: readonly CoordPair[],
  options: RouteAStarOptions = {},
): RouteResult {
  if (waypoints.length < 2) {
    throw new RangeError("routeViaWaypoints requires at least 2 waypoints");
  }

  const stitchedCoords: CoordPair[] = [];
  const roadNames: string[] = [];
  const seenNames = new Set<string>();
  let totalDistanceMeters = 0;
  let anyFallback = false;
  let firstSnappedStart: CoordPair = [waypoints[0]![0], waypoints[0]![1]];
  let lastSnappedEnd: CoordPair = [
    waypoints[waypoints.length - 1]![0],
    waypoints[waypoints.length - 1]![1],
  ];

  for (let i = 0; i < waypoints.length - 1; i++) {
    const leg = routeAStar(graph, waypoints[i]!, waypoints[i + 1]!, options);
    if (i === 0) firstSnappedStart = leg.snappedStart;
    if (i === waypoints.length - 2) lastSnappedEnd = leg.snappedEnd;

    totalDistanceMeters += leg.distanceMeters;
    if (leg.isFallbackStraightLine) anyFallback = true;

    for (const name of leg.roadNames) {
      if (!seenNames.has(name)) {
        seenNames.add(name);
        roadNames.push(name);
      }
    }

    for (const rawPos of leg.geometry.coordinates) {
      pushUniqueCoord(stitchedCoords, toCoordPair(rawPos));
    }
  }

  if (stitchedCoords.length === 1) {
    stitchedCoords.push([stitchedCoords[0]![0], stitchedCoords[0]![1]]);
  }

  return {
    geometry: {
      type: "LineString",
      coordinates: stitchedCoords,
    },
    distanceMeters: totalDistanceMeters,
    snappedStart: firstSnappedStart,
    snappedEnd: lastSnappedEnd,
    roadNames,
    isFallbackStraightLine: anyFallback,
  };
}

function signedRingArea(ring: readonly CoordPair[]): number {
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

function normalizeWgs84Ring(ring: readonly CoordPair[], wantCcw: boolean): CoordPair[] | null {
  const open =
    ring.length >= 2 &&
    ring[0]![0] === ring[ring.length - 1]![0] &&
    ring[0]![1] === ring[ring.length - 1]![1]
      ? ring.slice(0, -1)
      : [...ring];
  const deduped: CoordPair[] = [];
  for (const pt of open) {
    const prev = deduped[deduped.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
      deduped.push([pt[0], pt[1]]);
    }
  }
  while (deduped.length >= 2) {
    const first = deduped[0]!;
    const last = deduped[deduped.length - 1]!;
    if (first[0] === last[0] && first[1] === last[1]) {
      deduped.pop();
    } else {
      break;
    }
  }
  if (deduped.length < 3) return null;
  const area = signedRingArea(deduped);
  if (area === 0) return null;
  if ((area > 0) !== wantCcw) deduped.reverse();
  const first = deduped[0]!;
  deduped.push([first[0], first[1]]);
  return deduped;
}

function sampleCenterlineArrows(
  lineUtm: readonly CoordPair[],
  spacingMeters: number,
): CorridorArrowPoint[] {
  if (lineUtm.length < 2) return [];
  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < lineUtm.length - 1; i++) {
    const a = lineUtm[i]!;
    const b = lineUtm[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segLengths.push(len);
    totalLength += len;
  }
  if (totalLength <= DEDUP_EPSILON_M) return [];

  const sampleDistances: number[] = [];
  if (totalLength < spacingMeters) {
    sampleDistances.push(totalLength / 2);
  } else {
    const count = Math.floor(totalLength / spacingMeters);
    const span = (count - 1) * spacingMeters;
    const startOffset = (totalLength - span) / 2;
    for (let k = 0; k < count; k++) {
      sampleDistances.push(startOffset + k * spacingMeters);
    }
  }

  const arrows: CorridorArrowPoint[] = [];
  let segIdx = 0;
  let accDist = 0;

  for (const targetDist of sampleDistances) {
    while (segIdx < segLengths.length - 1 && accDist + segLengths[segIdx]! < targetDist) {
      accDist += segLengths[segIdx]!;
      segIdx += 1;
    }
    const segLen = segLengths[segIdx]!;
    const a = lineUtm[segIdx]!;
    const b = lineUtm[segIdx + 1]!;
    const t = segLen > 0 ? Math.min(1, Math.max(0, (targetDist - accDist) / segLen)) : 0;
    const utmPt: CoordPair = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const lngLat = toWgs84(utmPt, METRIC_CRS);
    const aWgs = toWgs84(a, METRIC_CRS);
    const bWgs = toWgs84(b, METRIC_CRS);
    const { bearingDeg } = geodesicDistance(aWgs, bWgs);
    arrows.push({ lngLat, bearingDeg });
  }

  return arrows;
}

/**
 * Build a metric right-of-way street corridor polygon (`EPSG:32637`, width clamped to `1..120 m`,
 * flat/butt end caps + smooth round interior bend joins), exact Karney area & centerline length,
 * and evenly spaced direction arrow points along the centerline.
 */
export function buildStreetCorridor(
  centerline: LineString | MultiLineString,
  roadWidthMeters: number,
  options: StreetCorridorOptions = {},
): StreetCorridorResult {
  const rawWidth = Number.isFinite(roadWidthMeters) ? roadWidthMeters : 10;
  const clampedWidth = Math.min(MAX_CORRIDOR_WIDTH_M, Math.max(MIN_CORRIDOR_WIDTH_M, rawWidth));
  const halfWidth = clampedWidth / 2;
  const spacing =
    options.arrowSpacingMeters !== undefined && Number.isFinite(options.arrowSpacingMeters)
      ? Math.max(1, options.arrowSpacingMeters)
      : DEFAULT_ARROW_SPACING_M;
  const oneway = Boolean(options.oneway);

  const rawLines =
    centerline.type === "LineString" ? [centerline.coordinates] : centerline.coordinates;

  const utmLines: CoordPair[][] = [];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const rawLine of rawLines) {
    const cleaned: CoordPair[] = [];
    for (const pos of rawLine) {
      const utm = fromWgs84(toCoordPair(pos), METRIC_CRS);
      const prev = cleaned[cleaned.length - 1];
      if (!prev || Math.hypot(utm[0] - prev[0], utm[1] - prev[1]) > DEDUP_EPSILON_M) {
        cleaned.push(utm);
        if (utm[0] < minX) minX = utm[0];
        if (utm[1] < minY) minY = utm[1];
        if (utm[0] > maxX) maxX = utm[0];
        if (utm[1] > maxY) maxY = utm[1];
      }
    }
    if (cleaned.length >= 2) {
      utmLines.push(cleaned);
    }
  }

  if (utmLines.length === 0) {
    throw new RangeError("buildStreetCorridor requires at least one non-degenerate centerline segment");
  }

  const originX = (minX + maxX) / 2;
  const originY = (minY + maxY) / 2;

  const quantScale = 1e5;
  const qPt = (x: number, y: number): PcPair => [
    Math.round(x * quantScale),
    Math.round(y * quantScale),
  ];

  const pieces: PcPolygon[] = [];
  const arrows: CorridorArrowPoint[] = [];

  for (const line of utmLines) {
    arrows.push(...sampleCenterlineArrows(line, spacing));
    const localPts: CoordPair[] = line.map(([x, y]) => [x - originX, y - originY]);

    for (let i = 0; i < localPts.length - 1; i++) {
      const a = localPts[i]!;
      const b = localPts[i + 1]!;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len <= DEDUP_EPSILON_M) continue;
      const nx = (-dy / len) * halfWidth;
      const ny = (dx / len) * halfWidth;
      const rect: PcRing = [
        qPt(a[0] + nx, a[1] + ny),
        qPt(b[0] + nx, b[1] + ny),
        qPt(b[0] - nx, b[1] - ny),
        qPt(a[0] - nx, a[1] - ny),
        qPt(a[0] + nx, a[1] + ny),
      ];
      pieces.push([rect]);
    }

    // Smooth circular join caps at interior bends (keeps butt/flat caps at start & end for exact area).
    for (let i = 1; i < localPts.length - 1; i++) {
      const c = localPts[i]!;
      const disk: PcRing = [];
      for (let k = 0; k < JOIN_DISK_SIDES; k++) {
        const ang = (k * 2 * Math.PI) / JOIN_DISK_SIDES;
        disk.push(qPt(c[0] + Math.cos(ang) * halfWidth, c[1] + Math.sin(ang) * halfWidth));
      }
      disk.push([disk[0]![0], disk[0]![1]]);
      pieces.push([disk]);
    }
  }

  if (pieces.length === 0) {
    throw new RangeError("buildStreetCorridor could not build any corridor segments");
  }

  const [firstPiece, ...restPieces] = pieces;
  const merged: PcMultiPolygon = restPieces.length > 0 ? pc.union(firstPiece!, ...restPieces) : [firstPiece!];

  const wgsPolys: CoordPair[][][] = [];
  for (const localPoly of merged) {
    const rings: CoordPair[][] = [];
    for (let r = 0; r < localPoly.length; r++) {
      const ring = localPoly[r]!;
      const wgsPts = ring.map(([x, y]: PcPair) =>
        toWgs84([x / quantScale + originX, y / quantScale + originY], METRIC_CRS),
      );
      const norm = normalizeWgs84Ring(wgsPts, r === 0);
      if (r === 0) {
        if (!norm) break;
        rings.push(norm);
      } else if (norm) {
        rings.push(norm);
      }
    }
    if (rings.length > 0) {
      wgsPolys.push(rings);
    }
  }

  if (wgsPolys.length === 0) {
    throw new RangeError("buildStreetCorridor produced an empty corridor polygon");
  }

  const corridor: Polygon | MultiPolygon =
    wgsPolys.length === 1
      ? { type: "Polygon", coordinates: wgsPolys[0]! }
      : { type: "MultiPolygon", coordinates: wgsPolys };

  const areaSqM = measurement(corridor).area;
  const centerlineLengthMeters = measurement(centerline).length;

  return {
    corridor,
    roadWidthMeters: clampedWidth,
    areaSqM,
    centerlineLengthMeters,
    oneway,
    arrows,
  };
}
