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
  applyTransformToGeometry,
  applyTransformToPoint,
  solveAffine2D,
  solveHelmert2D,
  type ControlPointPair,
} from "./helmert";

const DAMASCUS_ANCHOR: CoordPair = [36.26, 33.5];
const ANCHOR_UTM = fromWgs84(DAMASCUS_ANCHOR, "EPSG:32637");

function utmToWgs84(easting: number, northing: number): CoordPair {
  return toWgs84([easting, northing], "EPSG:32637");
}

function signedArea(ring: readonly number[][]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    sum += a[0]! * b[1]! - b[0]! * a[1]!;
  }
  return sum / 2;
}

describe("helmert (GP-12 prep 2D Helmert & Affine GCP alignment solver)", () => {
  describe("solveHelmert2D", () => {
    it("recovers exact translation + clockwise rotation + scale from 2 control points to < 1e-6 m RMS error", () => {
      // Unreferenced local CAD coordinates (metres) -> Damascus WGS84 GCPs
      const trueScale = 1.25;
      const trueRotDeg = 37.5; // clockwise
      const rad = (trueRotDeg * Math.PI) / 180;
      const a = trueScale * Math.cos(rad);
      const b = trueScale * Math.sin(rad);
      const trueDx = ANCHOR_UTM[0] + 120.5;
      const trueDy = ANCHOR_UTM[1] - 45.25;

      const cadPts: CoordPair[] = [
        [0, 0],
        [200, 50],
      ];
      const pairs: ControlPointPair[] = cadPts.map(([x, y]) => ({
        source: [x, y],
        target: utmToWgs84(a * x + b * y + trueDx, -b * x + a * y + trueDy),
      }));

      const solved = solveHelmert2D(pairs);
      expect(solved.kind).toBe("helmert");
      expect(solved.sourceCrs).toBe("local");
      expect(solved.targetCrs).toBe("EPSG:4326");
      expect(solved.scale).toBeCloseTo(trueScale, 9);
      expect(solved.rotationDeg).toBeCloseTo(trueRotDeg, 9);
      expect(solved.dx).toBeCloseTo(trueDx, 5);
      expect(solved.dy).toBeCloseTo(trueDy, 5);
      expect(solved.rmsErrorMeters).toBeLessThan(1e-6);
      expect(solved.residuals).toHaveLength(2);
      expect(solved.residuals[0]!.errorMeters).toBeLessThan(1e-6);
      expect(solved.residuals[1]!.errorMeters).toBeLessThan(1e-6);
    });

    it("recovers WGS84-to-WGS84 Damascus rubber-sheeting transform to < 1e-6 m RMS error", () => {
      const trueScale = 0.985;
      const trueRotDeg = -14.2;
      const rad = (trueRotDeg * Math.PI) / 180;
      const a = trueScale * Math.cos(rad);
      const b = trueScale * Math.sin(rad);

      const srcUtm: CoordPair[] = [
        [ANCHOR_UTM[0], ANCHOR_UTM[1]],
        [ANCHOR_UTM[0] + 150, ANCHOR_UTM[1] + 20],
        [ANCHOR_UTM[0] + 30, ANCHOR_UTM[1] + 180],
        [ANCHOR_UTM[0] + 170, ANCHOR_UTM[1] + 160],
      ];
      // Apply similarity transform around ANCHOR_UTM + (+35m E, -20m N)
      const pairs: ControlPointPair[] = srcUtm.map(([x, y]) => {
        const lx = x - ANCHOR_UTM[0];
        const ly = y - ANCHOR_UTM[1];
        const tx = ANCHOR_UTM[0] + 35 + (a * lx + b * ly);
        const ty = ANCHOR_UTM[1] - 20 + (-b * lx + a * ly);
        return {
          source: utmToWgs84(x, y),
          target: utmToWgs84(tx, ty),
        };
      });

      const solved = solveHelmert2D(pairs);
      expect(solved.sourceCrs).toBe("EPSG:4326");
      expect(solved.targetCrs).toBe("EPSG:4326");
      expect(solved.scale).toBeCloseTo(trueScale, 8);
      expect(solved.rotationDeg).toBeCloseTo(trueRotDeg, 7);
      expect(solved.rmsErrorMeters).toBeLessThan(1e-6);

      // Verify a 5th independent test point maps within < 1e-5 m
      const testSrc = utmToWgs84(ANCHOR_UTM[0] + 80, ANCHOR_UTM[1] + 90);
      const expectedTarget = utmToWgs84(
        ANCHOR_UTM[0] + 35 + (a * 80 + b * 90),
        ANCHOR_UTM[1] - 20 + (-b * 80 + a * 90),
      );
      const mapped = applyTransformToPoint(testSrc, solved);
      expect(geodesicDistance(mapped, expectedTarget).meters).toBeLessThan(1e-5);
    });

    it("computes least-squares fit and accurate RMS error when N > 2 GCPs contain measurement noise", () => {
      // Exact translation (+10, +20) with symmetric ±0.2 m noise on 4 corners
      const pairs: ControlPointPair[] = [
        { source: [0, 0], target: [10.2, 20.0] },
        { source: [100, 0], target: [109.8, 20.0] },
        { source: [100, 100], target: [110.2, 120.0] },
        { source: [0, 100], target: [9.8, 120.0] },
      ];
      const solved = solveHelmert2D(pairs, { sourceCrs: "local", targetCrs: "local" });
      expect(solved.scale).toBeCloseTo(1, 3);
      expect(solved.rotationDeg).toBeCloseTo(0, 2);
      expect(solved.rmsErrorMeters).toBeGreaterThan(0.1);
      expect(solved.rmsErrorMeters).toBeLessThan(0.25);
      expect(solved.residuals).toHaveLength(4);
    });

    it("rejects under-determined (< 2 pairs) and coincident degenerate control points", () => {
      expect(() => solveHelmert2D([])).toThrow(RangeError);
      expect(() =>
        solveHelmert2D([{ source: [0, 0], target: DAMASCUS_ANCHOR }]),
      ).toThrow(RangeError);

      // Coincident source points
      expect(() =>
        solveHelmert2D([
          { source: [10, 20], target: [100, 200] },
          { source: [10, 20], target: [150, 250] },
        ]),
      ).toThrow(/degenerate/i);

      // Coincident target points (zero scale)
      expect(() =>
        solveHelmert2D([
          { source: [0, 0], target: [100, 200] },
          { source: [50, 50], target: [100, 200] },
        ]),
      ).toThrow(/zero/i);
    });
  });

  describe("solveAffine2D", () => {
    it("recovers full 6-parameter affine transform (anisotropic scale + shear + translation) to < 1e-6 m RMS error", () => {
      const a11 = 1.12;
      const a12 = 0.24; // X shear
      const a21 = -0.15; // Y shear
      const a22 = 0.94;
      const tx = ANCHOR_UTM[0] + 50;
      const ty = ANCHOR_UTM[1] - 30;

      const cadTri: CoordPair[] = [
        [0, 0],
        [100, 0],
        [20, 80],
      ];
      const pairs: ControlPointPair[] = cadTri.map(([x, y]) => ({
        source: [x, y],
        target: utmToWgs84(a11 * x + a12 * y + tx, a21 * x + a22 * y + ty),
      }));

      const solved = solveAffine2D(pairs);
      expect(solved.kind).toBe("affine");
      expect(solved.a11).toBeCloseTo(a11, 8);
      expect(solved.a12).toBeCloseTo(a12, 8);
      expect(solved.a21).toBeCloseTo(a21, 8);
      expect(solved.a22).toBeCloseTo(a22, 8);
      expect(solved.tx).toBeCloseTo(tx, 5);
      expect(solved.ty).toBeCloseTo(ty, 5);
      expect(solved.rmsErrorMeters).toBeLessThan(1e-6);
      expect(solved.residuals).toHaveLength(3);
      for (const r of solved.residuals) {
        expect(r.errorMeters).toBeLessThan(1e-6);
      }

      // Check 4th CAD point transforms to exact target location
      const testPt: CoordPair = [60, 40];
      const expectedWgs = utmToWgs84(
        a11 * testPt[0] + a12 * testPt[1] + tx,
        a21 * testPt[0] + a22 * testPt[1] + ty,
      );
      expect(geodesicDistance(applyTransformToPoint(testPt, solved), expectedWgs).meters).toBeLessThan(
        1e-5,
      );
    });

    it("rejects under-determined (< 3 pairs), collinear source points, and singular target points", () => {
      // Only 2 pairs
      expect(() =>
        solveAffine2D([
          { source: [0, 0], target: [10, 10] },
          { source: [100, 0], target: [110, 10] },
        ]),
      ).toThrow(RangeError);

      // Collinear horizontal source points
      expect(() =>
        solveAffine2D([
          { source: [0, 0], target: [0, 0] },
          { source: [50, 0], target: [50, 10] },
          { source: [100, 0], target: [100, 20] },
        ]),
      ).toThrow(/collinear/i);

      // Collinear diagonal source points in Damascus WGS84
      expect(() =>
        solveAffine2D([
          { source: utmToWgs84(ANCHOR_UTM[0], ANCHOR_UTM[1]), target: utmToWgs84(ANCHOR_UTM[0] + 10, ANCHOR_UTM[1]) },
          { source: utmToWgs84(ANCHOR_UTM[0] + 40, ANCHOR_UTM[1] + 40), target: utmToWgs84(ANCHOR_UTM[0] + 50, ANCHOR_UTM[1] + 50) },
          { source: utmToWgs84(ANCHOR_UTM[0] + 80, ANCHOR_UTM[1] + 80), target: utmToWgs84(ANCHOR_UTM[0] + 90, ANCHOR_UTM[1] + 60) },
        ]),
      ).toThrow(/collinear/i);

      // Non-collinear source mapped to collinear target (singular matrix)
      expect(() =>
        solveAffine2D([
          { source: [0, 0], target: [0, 0] },
          { source: [100, 0], target: [100, 0] },
          { source: [0, 100], target: [50, 0] },
        ]),
      ).toThrow(/singular|collinear/i);
    });
  });

  describe("applyTransformToGeometry", () => {
    it("rubber-sheets CAD Polygon (with hole), LineString, Point, Multi* onto Damascus WGS84 cleanly", () => {
      // Map CAD 1:1 metres at (0,0) -> ANCHOR_UTM with 90° clockwise rotation and 2x scale
      const solved = solveHelmert2D([
        { source: [0, 0], target: utmToWgs84(ANCHOR_UTM[0], ANCHOR_UTM[1]) },
        { source: [0, 50], target: utmToWgs84(ANCHOR_UTM[0] + 100, ANCHOR_UTM[1]) },
      ]);
      expect(solved.scale).toBeCloseTo(2, 6);
      expect(solved.rotationDeg).toBeCloseTo(90, 6);

      // 50x40 CAD building with 20x10 courtyard => 1,800 m² in CAD => 7,200 m² after 2x scale
      const cadPoly: Polygon = {
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [50, 0],
            [50, 40],
            [0, 40],
            [0, 0],
          ],
          [
            [15, 15],
            [15, 25],
            [35, 25],
            [35, 15],
            [15, 15],
          ],
        ],
      };

      const wgsPoly = applyTransformToGeometry(cadPoly, solved);
      expect(wgsPoly.type).toBe("Polygon");
      expect(wgsPoly.coordinates).toHaveLength(2);
      expect(wgsPoly.coordinates[0]![0]).toEqual(wgsPoly.coordinates[0]![wgsPoly.coordinates[0]!.length - 1]);
      expect(signedArea(wgsPoly.coordinates[0]!)).toBeGreaterThan(0); // outer CCW
      expect(signedArea(wgsPoly.coordinates[1]!)).toBeLessThan(0); // hole CW
      // UTM Zone 37N at 36.26°E has area scale factor k² ≈ 1.0008, so 7,200 m² UTM ≈ 7,194.3 m² ellipsoidal
      expect(Math.abs(measurement(wgsPoly).area - 7200) / 7200).toBeLessThan(0.0015);

      // Point, MultiPoint, LineString, MultiLineString, MultiPolygon
      const pt: Point = { type: "Point", coordinates: [0, 50] };
      const wgsPt = applyTransformToGeometry(pt, solved);
      expect(
        geodesicDistance(
          wgsPt.coordinates as CoordPair,
          utmToWgs84(ANCHOR_UTM[0] + 100, ANCHOR_UTM[1]),
        ).meters,
      ).toBeLessThan(1e-5);

      const mpt: MultiPoint = { type: "MultiPoint", coordinates: [[0, 0], [0, 50]] };
      expect(applyTransformToGeometry(mpt, solved).coordinates).toHaveLength(2);

      const line: LineString = { type: "LineString", coordinates: [[0, 0], [0, 50]] };
      expect(measurement(applyTransformToGeometry(line, solved)).length).toBeCloseTo(100, 0);

      const mls: MultiLineString = {
        type: "MultiLineString",
        coordinates: [[[0, 0], [0, 25]], [[10, 0], [10, 25]]],
      };
      expect(measurement(applyTransformToGeometry(mls, solved)).length).toBeCloseTo(100, 0);

      const mp: MultiPolygon = { type: "MultiPolygon", coordinates: [cadPoly.coordinates] };
      expect(Math.abs(measurement(applyTransformToGeometry(mp, solved)).area - 7200) / 7200).toBeLessThan(
        0.0015,
      );
    });

    it("restores RFC 7946 ring winding even when an affine transform includes reflection (det < 0)", () => {
      // Reflection across Y axis (X -> -X) mapped to Damascus
      const reflected = solveAffine2D([
        { source: [0, 0], target: utmToWgs84(ANCHOR_UTM[0], ANCHOR_UTM[1]) },
        { source: [100, 0], target: utmToWgs84(ANCHOR_UTM[0] - 100, ANCHOR_UTM[1]) },
        { source: [0, 100], target: utmToWgs84(ANCHOR_UTM[0], ANCHOR_UTM[1] + 100) },
      ]);
      expect(reflected.determinant).toBeLessThan(0);

      const cadSq: Polygon = {
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [50, 0],
            [50, 50],
            [0, 50],
            [0, 0],
          ],
        ],
      };
      const out = applyTransformToGeometry(cadSq, reflected);
      expect(signedArea(out.coordinates[0]!)).toBeGreaterThan(0); // Still CCW!
      expect(measurement(out).area).toBeCloseTo(2500, -1);
    });
  });
});
