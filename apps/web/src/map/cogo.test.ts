import { describe, expect, it } from "vitest";
import { geodesicDistance, type CoordPair, type SupportedCrs } from "@damascus/shared";
import { measurement } from "./spatial";
import {
  applyEditedVertices,
  buildExactCircle,
  buildExactRectangle,
  buildTraverse,
  extractEditableVertices,
  formatVertexTable,
  measureOrientedDimensions,
  parseVertexTable,
  resizePolygonDimensions,
  resizePolygonToArea,
  stepByDistanceBearing,
} from "./cogo";

const DAMASCUS_CENTER: CoordPair = [36.2765, 33.5138];

describe("COGO survey geometry module (GP-08)", () => {
  it("steps accurately by Karney distance and bearing", () => {
    const dest = stepByDistanceBearing(DAMASCUS_CENTER, 125.5, 42);
    const inv = geodesicDistance(DAMASCUS_CENTER, dest);
    expect(inv.meters).toBeCloseTo(125.5, 3);
    expect(inv.bearingDeg).toBeCloseTo(42, 2);
  });

  it("builds a traverse as LineString or closed Polygon", () => {
    const legs = [
      { distanceMeters: 50, bearingDeg: 90 },
      { distanceMeters: 30, bearingDeg: 0 },
      { distanceMeters: 50, bearingDeg: 270 },
    ];
    const line = buildTraverse(DAMASCUS_CENTER, legs, false);
    expect(line.type).toBe("LineString");
    expect(line.coordinates).toHaveLength(4);
    expect(measurement(line).length).toBeCloseTo(130, 1);

    const poly = buildTraverse(DAMASCUS_CENTER, legs, true);
    expect(poly.type).toBe("Polygon");
    const m = measurement(poly);
    expect(Math.abs(m.area - 1500) / 1500).toBeLessThan(0.001);
  });

  it("builds exact rectangles with center or corner anchor and rotation", () => {
    const rectCenter = buildExactRectangle(DAMASCUS_CENTER, 60, 40, 0, "center");
    const mCenter = measurement(rectCenter);
    expect(Math.abs(mCenter.area - 2400) / 2400).toBeLessThan(0.001);
    expect(Math.abs(mCenter.perimeter - 200) / 200).toBeLessThan(0.001);

    const rectRot = buildExactRectangle(DAMASCUS_CENTER, 80, 25, 35, "corner");
    const mRot = measurement(rectRot);
    expect(Math.abs(mRot.area - 2000) / 2000).toBeLessThan(0.001);
    expect(rectRot.coordinates[0]![0]).toEqual(DAMASCUS_CENTER);
    const dims = measureOrientedDimensions(rectRot);
    expect(dims).not.toBeNull();
    expect(Math.abs(dims!.widthMeters - 80)).toBeLessThan(0.1);
    expect(Math.abs(dims!.heightMeters - 25)).toBeLessThan(0.1);
  });

  it("builds an exact circle polygon with configurable segments", () => {
    const circle = buildExactCircle(DAMASCUS_CENTER, 50, 64);
    expect(circle.type).toBe("Polygon");
    expect(circle.coordinates[0]).toHaveLength(65);
    const expectedArea = Math.PI * 50 * 50;
    const m = measurement(circle);
    // 64-gon inscribed area is cos(pi/64)*sin(pi/64)/(pi/64) ≈ 99.84% of pi*r^2
    expect(Math.abs(m.area - expectedArea) / expectedArea).toBeLessThan(0.003);
    for (const pt of circle.coordinates[0]!.slice(0, -1)) {
      const d = geodesicDistance(DAMASCUS_CENTER, [pt[0]!, pt[1]!]).meters;
      expect(d).toBeCloseTo(50, 2);
    }
  });

  it("resizes a polygon (including holes proportionally) to exact target area within 0.1%", () => {
    const outerRect = buildExactRectangle(DAMASCUS_CENTER, 100, 100, 0, "center");
    const holeRect = buildExactRectangle(DAMASCUS_CENTER, 20, 20, 0, "center");
    // Reverse hole to CW winding
    const holeRing = [...holeRect.coordinates[0]!].reverse();
    const withHole: GeoJSON.Polygon = {
      type: "Polygon",
      coordinates: [outerRect.coordinates[0]!, holeRing],
    };

    const baseArea = measurement(withHole).area;
    expect(Math.abs(baseArea - 9600) / 9600).toBeLessThan(0.001);

    const targetSqM = 2500;
    const resized = resizePolygonToArea(withHole, targetSqM);
    const resizedArea = measurement(resized).area;
    expect(Math.abs(resizedArea - targetSqM) / targetSqM).toBeLessThan(0.001);

    // Hole should also scale proportionally (4% of outer area -> ~104.17 m²).
    const outerOnlyArea = measurement({ type: "Polygon", coordinates: [resized.coordinates[0]!] }).area;
    const holeOnlyArea = measurement({ type: "Polygon", coordinates: [resized.coordinates[1]!] }).area;
    expect(holeOnlyArea / outerOnlyArea).toBeCloseTo(400 / 10000, 3);
  });

  it("resizes a rotated polygon along its oriented bounding axes", () => {
    const base = buildExactRectangle(DAMASCUS_CENTER, 40, 20, 25, "center");
    const resized = resizePolygonDimensions(base, 75, 35);
    const dims = measureOrientedDimensions(resized);
    expect(dims).not.toBeNull();
    expect(Math.abs(dims!.widthMeters - 75)).toBeLessThan(0.15);
    expect(Math.abs(dims!.heightMeters - 35)).toBeLessThan(0.15);
    const m = measurement(resized);
    expect(Math.abs(m.area - 75 * 35) / (75 * 35)).toBeLessThan(0.002);
  });

  it("formats and parses vertex tables cleanly across all 4 supported CRS", () => {
    const rect = buildExactRectangle(DAMASCUS_CENTER, 50, 30, 0, "center");
    const { coords } = extractEditableVertices(rect);
    expect(coords).toHaveLength(4);

    const allCrs: SupportedCrs[] = ["EPSG:4326", "EPSG:32637", "EPSG:22770", "EPSG:22780"];
    for (const crs of allCrs) {
      const table = formatVertexTable(coords, crs);
      expect(table).toHaveLength(4);
      const parsed = parseVertexTable(table, crs);
      expect(parsed).toHaveLength(4);
      for (let i = 0; i < coords.length; i++) {
        const errM = geodesicDistance(coords[i]!, parsed[i]!).meters;
        expect(errM).toBeLessThan(0.15);
      }
    }

    const updated = applyEditedVertices(rect, [
      ...coords,
      stepByDistanceBearing(coords[3]!, 10, 270),
    ]);
    expect(updated?.type).toBe("Polygon");
    if (updated?.type === "Polygon") {
      expect(updated.coordinates[0]).toHaveLength(6); // 5 vertices + closing vertex
    }
  });
});
