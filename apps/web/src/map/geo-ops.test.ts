import { describe, expect, it } from "vitest";
import type {
  LineString,
  MultiLineString,
  MultiPoint,
  MultiPolygon,
  Point,
  Polygon,
} from "geojson";
import { fromWgs84, geodesicDistance, toWgs84, type CoordPair } from "@damascus/shared";
import { measurement } from "./spatial";
import {
  batchTransformGeometries,
  clipOrErasePolygon,
  cutCourtyardHole,
  mergePolygons,
  splitPolygonByLine,
  transformGeometry,
} from "./geo-ops";

// Anchor in Marota City / Mazzeh, Damascus (36.26°E, 33.50°N).
const DAMASCUS_ANCHOR: CoordPair = [36.26, 33.5];
const ANCHOR_UTM = fromWgs84(DAMASCUS_ANCHOR, "EPSG:32637");

function utmOffsetToWgs84(dxMeters: number, dyMeters: number): CoordPair {
  return toWgs84([ANCHOR_UTM[0] + dxMeters, ANCHOR_UTM[1] + dyMeters], "EPSG:32637");
}

function makeMetricPolygon(outerMeters: CoordPair[], holesMeters: CoordPair[][] = []): Polygon {
  const toRing = (pts: CoordPair[]) => {
    const coords = pts.map(([x, y]) => utmOffsetToWgs84(x, y));
    return [...coords, coords[0]!];
  };
  return {
    type: "Polygon",
    coordinates: [toRing(outerMeters), ...holesMeters.map(toRing)],
  };
}

function makeRect(x0: number, y0: number, x1: number, y1: number): Polygon {
  return makeMetricPolygon([
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);
}

function signedAreaWgs84(ring: readonly number[][]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    sum += a[0]! * b[1]! - b[0]! * a[1]!;
  }
  return sum / 2;
}

function assertValidRfc7946Polygon(poly: Polygon): void {
  expect(poly.type).toBe("Polygon");
  expect(poly.coordinates.length).toBeGreaterThanOrEqual(1);
  for (let r = 0; r < poly.coordinates.length; r++) {
    const ring = poly.coordinates[r]!;
    expect(ring.length).toBeGreaterThanOrEqual(4);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    const area = signedAreaWgs84(ring);
    if (r === 0) {
      expect(area).toBeGreaterThan(0); // exterior CCW
    } else {
      expect(area).toBeLessThan(0); // holes CW
    }
  }
}

describe("geo-ops (GP-09 geometry operations engine)", () => {
  describe("splitPolygonByLine", () => {
    it("splits a Damascus rectangular parcel cleanly with < 0.1% area conservation error", () => {
      const parcel = makeRect(0, 0, 100, 50); // 5,000 m²
      const originalArea = measurement(parcel).area;

      const cutLine: LineString = {
        type: "LineString",
        coordinates: [utmOffsetToWgs84(40, -10), utmOffsetToWgs84(40, 60)],
      };

      const parts = splitPolygonByLine(parcel, cutLine);
      expect(parts).toHaveLength(2);
      parts.forEach(assertValidRfc7946Polygon);

      const areas = parts.map((p) => measurement(p).area).sort((a, b) => a - b);
      const totalPartsArea = areas[0]! + areas[1]!;
      expect(Math.abs(totalPartsArea - originalArea) / originalArea).toBeLessThan(0.001);
      // 40m x 50m = 2,000 m² and 60m x 50m = 3,000 m²
      expect(areas[0]!).toBeCloseTo(originalArea * 0.4, 0);
      expect(areas[1]!).toBeCloseTo(originalArea * 0.6, 0);
    });

    it("splits a concave L-shaped parcel and conserves area within 0.1%", () => {
      // L-shape: 100x100 minus top-right 50x50 => 7,500 m²
      const lShape = makeMetricPolygon([
        [0, 0],
        [100, 0],
        [100, 50],
        [50, 50],
        [50, 100],
        [0, 100],
      ]);
      const originalArea = measurement(lShape).area;

      // Diagonal cut crossing the concave corner
      const cutLine: LineString = {
        type: "LineString",
        coordinates: [utmOffsetToWgs84(-5, 25), utmOffsetToWgs84(105, 25)],
      };

      const parts = splitPolygonByLine(lShape, cutLine);
      expect(parts).toHaveLength(2);
      parts.forEach(assertValidRfc7946Polygon);

      const sumArea = parts.reduce((acc, p) => acc + measurement(p).area, 0);
      expect(Math.abs(sumArea - originalArea) / originalArea).toBeLessThan(0.001);
    });

    it("splits a concave U-shaped parcel into 3 pieces with a single straight line", () => {
      // U-shape: base 100x20 + left arm 20x80 + right arm 20x80
      const uShape = makeMetricPolygon([
        [0, 0],
        [100, 0],
        [100, 100],
        [80, 100],
        [80, 20],
        [20, 20],
        [20, 100],
        [0, 100],
      ]);
      const originalArea = measurement(uShape).area;

      const cutLine: LineString = {
        type: "LineString",
        coordinates: [utmOffsetToWgs84(-10, 60), utmOffsetToWgs84(110, 60)],
      };

      const parts = splitPolygonByLine(uShape, cutLine);
      expect(parts).toHaveLength(3);
      parts.forEach(assertValidRfc7946Polygon);

      const sumArea = parts.reduce((acc, p) => acc + measurement(p).area, 0);
      expect(Math.abs(sumArea - originalArea) / originalArea).toBeLessThan(0.001);
    });

    it("splits a polygon with a courtyard hole into 2 C-shaped parts conserving net area", () => {
      // 100x100 outer with 40x40 central courtyard => 8,400 m²
      const courtyardParcel = makeMetricPolygon(
        [
          [0, 0],
          [100, 0],
          [100, 100],
          [0, 100],
        ],
        [
          [
            [30, 30],
            [30, 70],
            [70, 70],
            [70, 30],
          ],
        ],
      );
      const originalArea = measurement(courtyardParcel).area;

      const cutLine: LineString = {
        type: "LineString",
        coordinates: [utmOffsetToWgs84(50, -5), utmOffsetToWgs84(50, 105)],
      };

      const parts = splitPolygonByLine(courtyardParcel, cutLine);
      expect(parts).toHaveLength(2);
      parts.forEach(assertValidRfc7946Polygon);

      const sumArea = parts.reduce((acc, p) => acc + measurement(p).area, 0);
      expect(Math.abs(sumArea - originalArea) / originalArea).toBeLessThan(0.001);
    });

    it("splits cleanly when cut-line endpoints are snapped exactly onto the polygon boundary", () => {
      const parcel = makeRect(0, 0, 80, 40);
      const originalArea = measurement(parcel).area;

      // Exact boundary endpoints at y = 0 and y = 40
      const snappedCut: LineString = {
        type: "LineString",
        coordinates: [utmOffsetToWgs84(40, 0), utmOffsetToWgs84(40, 40)],
      };

      const parts = splitPolygonByLine(parcel, snappedCut);
      expect(parts).toHaveLength(2);
      const sumArea = parts.reduce((acc, p) => acc + measurement(p).area, 0);
      expect(Math.abs(sumArea - originalArea) / originalArea).toBeLessThan(0.001);
    });

    it("splits a bent multi-segment polyline and handles MultiPolygons", () => {
      const mp: MultiPolygon = {
        type: "MultiPolygon",
        coordinates: [makeRect(0, 0, 60, 60).coordinates, makeRect(100, 0, 140, 40).coordinates],
      };
      const originalArea = measurement(mp).area;

      const bentCut: LineString = {
        type: "LineString",
        coordinates: [
          utmOffsetToWgs84(-5, 30),
          utmOffsetToWgs84(30, 30),
          utmOffsetToWgs84(30, 65),
        ],
      };

      const parts = splitPolygonByLine(mp, bentCut);
      // First polygon splits into 2, second remains untouched -> 3 total polygons
      expect(parts).toHaveLength(3);
      const sumArea = parts.reduce((acc, p) => acc + measurement(p).area, 0);
      expect(Math.abs(sumArea - originalArea) / originalArea).toBeLessThan(0.001);
    });

    it("returns [] cleanly for non-intersecting, partial, or degenerate cut lines and drops slivers < 0.05 m²", () => {
      const parcel = makeRect(0, 0, 50, 50);

      // Completely outside
      expect(
        splitPolygonByLine(parcel, {
          type: "LineString",
          coordinates: [utmOffsetToWgs84(80, 0), utmOffsetToWgs84(80, 50)],
        }),
      ).toEqual([]);

      // Stops mid-interior (does not sever)
      expect(
        splitPolygonByLine(parcel, {
          type: "LineString",
          coordinates: [utmOffsetToWgs84(-10, 25), utmOffsetToWgs84(25, 25)],
        }),
      ).toEqual([]);

      // Degenerate zero-length cut line
      expect(
        splitPolygonByLine(parcel, {
          type: "LineString",
          coordinates: [utmOffsetToWgs84(25, 25), utmOffsetToWgs84(25, 25)],
        }),
      ).toEqual([]);

      // Grazing cut creating a sliver < 0.05 m² (0.0005m x 50m = 0.025 m² < 0.05 m²) -> dropped -> not a valid 2-way split
      expect(
        splitPolygonByLine(parcel, {
          type: "LineString",
          coordinates: [utmOffsetToWgs84(0.0005, -5), utmOffsetToWgs84(0.0005, 55)],
        }),
      ).toEqual([]);
    });
  });

  describe("mergePolygons", () => {
    it("merges adjacent parcels dissolving their shared internal edge", () => {
      const left = makeRect(0, 0, 50, 40);
      const right = makeRect(50, 0, 100, 40);
      const expectedArea = measurement(left).area + measurement(right).area;

      const merged = mergePolygons([left, right]);
      expect(merged).not.toBeNull();
      expect(merged!.type).toBe("Polygon");
      const poly = merged as Polygon;
      assertValidRfc7946Polygon(poly);
      expect(poly.coordinates).toHaveLength(1);
      expect(Math.abs(measurement(poly).area - expectedArea) / expectedArea).toBeLessThan(0.0005);
      // Dissolved perimeter of 100x40 = 280 m (not 2 * 180 = 360 m)
      expect(measurement(poly).perimeter).toBeCloseTo(280, 0);
    });

    it("preserves genuine courtyard holes when merging 4 surrounding blocks", () => {
      const south = makeRect(0, 0, 100, 20);
      const north = makeRect(0, 80, 100, 100);
      const west = makeRect(0, 20, 20, 80);
      const east = makeRect(80, 20, 100, 80);

      const merged = mergePolygons([south, north, west, east]);
      expect(merged).not.toBeNull();
      expect(merged!.type).toBe("Polygon");
      const poly = merged as Polygon;
      assertValidRfc7946Polygon(poly);
      expect(poly.coordinates).toHaveLength(2); // outer ring + 60x60 courtyard hole
      const expectedArea =
        measurement(south).area +
        measurement(north).area +
        measurement(west).area +
        measurement(east).area;
      expect(Math.abs(measurement(poly).area - expectedArea) / expectedArea).toBeLessThan(0.0005);
    });

    it("returns MultiPolygon for disjoint inputs and null for empty array", () => {
      expect(mergePolygons([])).toBeNull();

      const a = makeRect(0, 0, 20, 20);
      const b = makeRect(50, 0, 70, 20);
      const merged = mergePolygons([a, b]);
      expect(merged?.type).toBe("MultiPolygon");
      expect((merged as MultiPolygon).coordinates).toHaveLength(2);
    });
  });

  describe("clipOrErasePolygon & cutCourtyardHole", () => {
    it("clips intersection and erases difference accurately", () => {
      const target = makeRect(0, 0, 100, 100); // 10,000 m² in UTM
      const cutter = makeRect(60, 0, 120, 100); // overlaps 40x100 = 40%
      const targetArea = measurement(target).area;

      const clipped = clipOrErasePolygon(target, cutter, "clip");
      expect(clipped?.type).toBe("Polygon");
      assertValidRfc7946Polygon(clipped as Polygon);
      expect(
        Math.abs(measurement(clipped as Polygon).area - targetArea * 0.4) / (targetArea * 0.4),
      ).toBeLessThan(0.0005);

      const erased = clipOrErasePolygon(target, cutter, "erase");
      expect(erased?.type).toBe("Polygon");
      assertValidRfc7946Polygon(erased as Polygon);
      expect(
        Math.abs(measurement(erased as Polygon).area - targetArea * 0.6) / (targetArea * 0.6),
      ).toBeLessThan(0.0005);

      // Non-overlapping clip returns null
      const disjoint = makeRect(200, 200, 250, 250);
      expect(clipOrErasePolygon(target, disjoint, "clip")).toBeNull();
      // Full-cover erase returns null
      expect(clipOrErasePolygon(target, makeRect(-10, -10, 110, 110), "erase")).toBeNull();
    });

    it("cuts both interior courtyard holes and edge-touching notches cleanly", () => {
      const parcel = makeRect(0, 0, 100, 100);
      const courtyard = makeRect(30, 30, 70, 70); // 1,600 m²

      const withCourtyard = cutCourtyardHole(parcel, courtyard);
      expect(withCourtyard?.type).toBe("Polygon");
      const poly = withCourtyard as Polygon;
      assertValidRfc7946Polygon(poly);
      expect(poly.coordinates).toHaveLength(2);
      const expectedNetArea = measurement(parcel).area - measurement(courtyard).area;
      expect(Math.abs(measurement(poly).area - expectedNetArea) / expectedNetArea).toBeLessThan(
        0.0005,
      );

      // Edge-touching notch on the east side (80..100, 30..70 = 800 m² in UTM)
      const notch = makeRect(80, 30, 100, 70);
      const notched = cutCourtyardHole(parcel, notch);
      expect(notched?.type).toBe("Polygon");
      const notchedPoly = notched as Polygon;
      assertValidRfc7946Polygon(notchedPoly);
      expect(notchedPoly.coordinates).toHaveLength(1);
      const expectedNotchedArea = measurement(parcel).area - measurement(notch).area;
      expect(
        Math.abs(measurement(notchedPoly).area - expectedNotchedArea) / expectedNotchedArea,
      ).toBeLessThan(0.0005);
    });
  });

  describe("transformGeometry & batchTransformGeometries", () => {
    it("applies exact +25m E / -10m N translation verified via Karney geodesicDistance and UTM 37N", () => {
      const pt: Point = { type: "Point", coordinates: DAMASCUS_ANCHOR };
      const moved = transformGeometry(pt, { moveDxMeters: 25, moveDyMeters: -10 });

      const beforeUtm = fromWgs84(pt.coordinates as CoordPair, "EPSG:32637");
      const afterUtm = fromWgs84(moved.coordinates as CoordPair, "EPSG:32637");
      expect(afterUtm[0] - beforeUtm[0]).toBeCloseTo(25, 5);
      expect(afterUtm[1] - beforeUtm[1]).toBeCloseTo(-10, 5);

      const expectedDist = Math.hypot(25, -10); // ~26.9258 m
      const inv = geodesicDistance(pt.coordinates as CoordPair, moved.coordinates as CoordPair);
      expect(Math.abs(inv.meters - expectedDist) / expectedDist).toBeLessThan(0.001);
      // Grid bearing of (+25 E, -10 N) is ~111.8°; UTM grid convergence in Damascus is ~-1.5°
      expect(inv.bearingDeg).toBeGreaterThan(109);
      expect(inv.bearingDeg).toBeLessThan(114);
    });

    it("rotates 90° clockwise preserving area and scales 2x giving 4x area across geometry types", () => {
      const parcel = makeMetricPolygon(
        [
          [0, 0],
          [80, 0],
          [80, 40],
          [0, 40],
        ],
        [
          [
            [20, 10],
            [20, 30],
            [40, 30],
            [40, 10],
          ],
        ],
      );
      const origArea = measurement(parcel).area;

      const rotated = transformGeometry(parcel, { rotateDeg: 90 });
      assertValidRfc7946Polygon(rotated);
      expect(Math.abs(measurement(rotated).area - origArea) / origArea).toBeLessThan(0.0005);

      // Verify bounding box swapped from 80m(E) x 40m(N) to 40m(E) x 80m(N)
      const rotUtm = rotated.coordinates[0]!.map((c) => fromWgs84(c as CoordPair, "EPSG:32637"));
      const widthE = Math.max(...rotUtm.map((p) => p[0])) - Math.min(...rotUtm.map((p) => p[0]));
      const heightN = Math.max(...rotUtm.map((p) => p[1])) - Math.min(...rotUtm.map((p) => p[1]));
      expect(widthE).toBeCloseTo(40, 3);
      expect(heightN).toBeCloseTo(80, 3);

      // 2x uniform scale -> 4x area
      const scaled = transformGeometry(parcel, { scaleFactor: 2 });
      assertValidRfc7946Polygon(scaled);
      expect(Math.abs(measurement(scaled).area - origArea * 4) / (origArea * 4)).toBeLessThan(
        0.0005,
      );

      // Custom pivot remains fixed during rotate + scale
      const pivot = utmOffsetToWgs84(0, 0);
      const pivotedLine: LineString = {
        type: "LineString",
        coordinates: [pivot, utmOffsetToWgs84(0, 50)], // 50m due North
      };
      const rotLine = transformGeometry(pivotedLine, {
        rotateDeg: 90,
        scaleFactor: 2,
        pivotLngLat: pivot,
      });
      const startUtm = fromWgs84(rotLine.coordinates[0] as CoordPair, "EPSG:32637");
      const endUtm = fromWgs84(rotLine.coordinates[1] as CoordPair, "EPSG:32637");
      expect(startUtm[0] - ANCHOR_UTM[0]).toBeCloseTo(0, 5);
      expect(startUtm[1] - ANCHOR_UTM[1]).toBeCloseTo(0, 5);
      // 50m North scaled 2x and rotated 90° CW -> 100m East
      expect(endUtm[0] - ANCHOR_UTM[0]).toBeCloseTo(100, 4);
      expect(endUtm[1] - ANCHOR_UTM[1]).toBeCloseTo(0, 4);
    });

    it("supports MultiPoint, MultiLineString, MultiPolygon and rejects invalid scaleFactor", () => {
      const mpt: MultiPoint = {
        type: "MultiPoint",
        coordinates: [utmOffsetToWgs84(0, 0), utmOffsetToWgs84(10, 0)],
      };
      const movedMpt = transformGeometry(mpt, { moveDxMeters: 5, moveDyMeters: 15 });
      expect(fromWgs84(movedMpt.coordinates[1] as CoordPair, "EPSG:32637")[0] - ANCHOR_UTM[0]).toBeCloseTo(
        15,
        4,
      );

      const mls: MultiLineString = {
        type: "MultiLineString",
        coordinates: [
          [utmOffsetToWgs84(0, 0), utmOffsetToWgs84(20, 0)],
          [utmOffsetToWgs84(0, 10), utmOffsetToWgs84(20, 10)],
        ],
      };
      const scaledMls = transformGeometry(mls, { scaleFactor: 3 });
      expect(measurement(scaledMls).length).toBeCloseTo(measurement(mls).length * 3, 1);

      const mp: MultiPolygon = {
        type: "MultiPolygon",
        coordinates: [makeRect(0, 0, 10, 10).coordinates, makeRect(20, 0, 30, 10).coordinates],
      };
      const scaledMp = transformGeometry(mp, { scaleFactor: 2 });
      expect(measurement(scaledMp).area).toBeCloseTo(measurement(mp).area * 4, 0);

      expect(() => transformGeometry(mpt, { scaleFactor: 0 })).toThrow(RangeError);
      expect(() => transformGeometry(mpt, { scaleFactor: -1 })).toThrow(RangeError);
    });

    it("batch-transforms multi-select items preserving relative positions around shared centroid", () => {
      const items = [
        { id: "p1", geometry: makeRect(0, 0, 20, 20) },
        { id: "p2", geometry: makeRect(40, 0, 60, 20) },
      ];

      const rotatedBatch = batchTransformGeometries(items, {
        moveDxMeters: 10,
        moveDyMeters: -5,
        rotateDeg: 90,
      });
      expect(rotatedBatch).toHaveLength(2);
      expect(rotatedBatch[0]!.id).toBe("p1");
      expect(rotatedBatch[1]!.id).toBe("p2");

      // Centers were 40m apart along E; after 90° CW rotation around shared centroid they are 40m apart along N
      const c1 = fromWgs84(
        (rotatedBatch[0]!.geometry as Polygon).coordinates[0]![0] as CoordPair,
        "EPSG:32637",
      );
      const c2 = fromWgs84(
        (rotatedBatch[1]!.geometry as Polygon).coordinates[0]![0] as CoordPair,
        "EPSG:32637",
      );
      expect(Math.hypot(c2[0] - c1[0], c2[1] - c1[1])).toBeCloseTo(40, 2);

      // Raw Geometry[] overload
      const rawBatch = batchTransformGeometries([makeRect(0, 0, 10, 10)], { scaleFactor: 2 });
      expect(rawBatch).toHaveLength(1);
      expect(measurement(rawBatch[0]!).area).toBeCloseTo(400, 0);
    });
  });
});
