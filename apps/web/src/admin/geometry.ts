import area from "@turf/area";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import type { AreaGeometry, Parcel, Point, Position } from "@damascus/shared";

// Parcel geometry in the browser: the measured area, a point inside the shape, and the
// overlap warning. The API computes the exact values in PostGIS; these follow its rules.

/** Overlap the API tolerates between two parcels, in square metres (shared edges are fine). */
export const OVERLAP_TOLERANCE_M2 = 1;
/** Most sample points per overlap estimate. */
const SAMPLES = 20_000;

/** Measured area in square metres, to one decimal. */
export function areaM2(geometry: AreaGeometry): number {
  return Math.round(area(geometry) * 10) / 10;
}

type Box = [number, number, number, number];
function bbox(geometry: AreaGeometry): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const [x, y] of polygons.flat(2)) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}

/**
 * A point inside the shape, like PostGIS ST_PointOnSurface: the middle of the widest stretch
 * of a horizontal line through the middle of the largest polygon.
 */
export function pointOnSurface(geometry: AreaGeometry): Point {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const largest = polygons.reduce((best, rings) =>
    area({ type: "Polygon", coordinates: rings }) > area({ type: "Polygon", coordinates: best })
      ? rings
      : best,
  );
  const [, south, , north] = bbox({ type: "Polygon", coordinates: largest });
  const y = (south + north) / 2;
  const crossings: number[] = [];
  for (const ring of largest)
    for (let i = 1; i < ring.length; i++) {
      const [x1, y1] = ring[i - 1]!;
      const [x2, y2] = ring[i]!;
      if (y1 <= y !== y2 <= y) crossings.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
    }
  crossings.sort((a, b) => a - b);
  let best: Position = largest[0]![0]!;
  let width = -1;
  for (let i = 0; i + 1 < crossings.length; i += 2) {
    const [from, to] = [crossings[i]!, crossings[i + 1]!];
    if (to - from > width) {
      width = to - from;
      best = [round7((from + to) / 2), round7(y)];
    }
  }
  return { type: "Point", coordinates: best };
}

const round7 = (value: number) => Math.round(value * 1e7) / 1e7;

/**
 * Estimated area both shapes cover, in square metres, from a grid of points over the box they
 * share. Good to about a cell (25 cm or more across), enough to warn before the API checks.
 */
export function overlapM2(a: AreaGeometry, b: AreaGeometry): number {
  const [aw, as, ae, an] = bbox(a);
  const [bw, bs, be, bn] = bbox(b);
  const west = Math.max(aw, bw);
  const south = Math.max(as, bs);
  const east = Math.min(ae, be);
  const north = Math.min(an, bn);
  if (west >= east || south >= north) return 0;
  const metresX = 111_320 * Math.cos((((south + north) / 2) * Math.PI) / 180);
  const metresY = 110_540;
  const width = (east - west) * metresX;
  const height = (north - south) * metresY;
  const cell = Math.max(0.25, Math.sqrt((width * height) / SAMPLES));
  const nx = Math.max(1, Math.ceil(width / cell));
  const ny = Math.max(1, Math.ceil(height / cell));
  const options = { ignoreBoundary: true };
  let inside = 0;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const point: Position = [
        west + ((i + 0.5) / nx) * (east - west),
        south + ((j + 0.5) / ny) * (north - south),
      ];
      if (booleanPointInPolygon(point, a, options) && booleanPointInPolygon(point, b, options))
        inside++;
    }
  return (inside * width * height) / (nx * ny);
}

/** Parcels that are not retired and overlap `geometry` by more than the tolerance. */
export function overlappingParcels(
  geometry: AreaGeometry,
  parcels: Pick<Parcel, "id" | "status" | "geometry">[],
  selfId: string | null,
): string[] {
  return parcels
    .filter((p) => p.id !== selfId && p.status !== "retired")
    .filter((p) => overlapM2(geometry, p.geometry) > OVERLAP_TOLERANCE_M2)
    .map((p) => p.id);
}
