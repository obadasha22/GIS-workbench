import { describe, expect, it } from "vitest";
import { averageReadings, cornersToPolygon } from "./gps";

describe("averageReadings", () => {
  it("throws on empty readings", () => {
    expect(() => averageReadings([])).toThrow("no_readings");
  });

  it("averages multiple readings into a single coordinate with mean accuracy", () => {
    const readings = [
      { lat: 33.51151, lng: 36.30651, accuracy: 4.0 },
      { lat: 33.51153, lng: 36.30653, accuracy: 3.5 },
      { lat: 33.51152, lng: 36.30652, accuracy: 3.0 },
    ];
    const avg = averageReadings(readings);
    expect(avg.lat).toBeCloseTo(33.51152, 5);
    expect(avg.lng).toBeCloseTo(36.30652, 5);
    expect(avg.accuracy).toBe(3.5);
  });
});

describe("cornersToPolygon", () => {
  it("returns null when fewer than 3 corners are provided", () => {
    expect(cornersToPolygon([])).toBeNull();
    expect(cornersToPolygon([{ lat: 33.51, lng: 36.3 }])).toBeNull();
    expect(
      cornersToPolygon([
        { lat: 33.51, lng: 36.3 },
        { lat: 33.52, lng: 36.31 },
      ]),
    ).toBeNull();
  });

  it("creates a closed GeoJSON Polygon from 3 corners", () => {
    const corners = [
      { lat: 33.51, lng: 36.3 },
      { lat: 33.52, lng: 36.3 },
      { lat: 33.52, lng: 36.31 },
    ];
    const poly = cornersToPolygon(corners);
    expect(poly).not.toBeNull();
    expect(poly?.type).toBe("Polygon");
    expect(poly?.coordinates[0]).toHaveLength(4);
    // [lng, lat] format
    expect(poly?.coordinates[0]?.[0]).toEqual([36.3, 33.51]);
    expect(poly?.coordinates[0]?.[1]).toEqual([36.3, 33.52]);
    expect(poly?.coordinates[0]?.[2]).toEqual([36.31, 33.52]);
    expect(poly?.coordinates[0]?.[3]).toEqual([36.3, 33.51]); // Closed
  });
});
