import { describe, expect, it } from "vitest";
import { buildCoordGrid } from "./coord-grid";

describe("buildCoordGrid", () => {
  it("builds a WGS84 decimal degree graticule over Damascus", () => {
    const result = buildCoordGrid([36.22, 33.48, 36.34, 33.55], "EPSG:4326");
    expect(result.unit).toBe("deg");
    expect(result.step).toBeGreaterThan(0);
    const lines = result.collection.features.filter((f) => f.geometry.type === "LineString");
    const labels = result.collection.features.filter((f) => f.geometry.type === "Point");
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(labels.length).toBe(lines.length);
    expect(String(labels[0]?.properties?.label)).toMatch(/°[NSEW]$/);
  });

  it("formats DMS labels when WGS84_DMS is active", () => {
    const result = buildCoordGrid([36.25, 33.49, 36.27, 33.51], "WGS84_DMS");
    expect(result.unit).toBe("deg");
    const labels = result.collection.features.filter((f) => f.geometry.type === "Point");
    expect(labels.length).toBeGreaterThan(0);
    expect(String(labels[0]?.properties?.label)).toContain("°");
    expect(String(labels[0]?.properties?.label)).toContain("'");
  });

  it("builds a projected metric grid in UTM 37N (EPSG:32637) and auto-steps with zoom", () => {
    const wide = buildCoordGrid([36.15, 33.4, 36.45, 33.6], "EPSG:32637");
    const tight = buildCoordGrid([36.258, 33.498, 36.262, 33.502], "EPSG:32637");
    expect(wide.unit).toBe("m");
    expect(tight.unit).toBe("m");
    expect(tight.step).toBeLessThan(wide.step);
    const labels = tight.collection.features.filter((f) => f.geometry.type === "Point");
    expect(labels.some((l) => String(l.properties?.label).startsWith("E "))).toBe(true);
    expect(labels.some((l) => String(l.properties?.label).startsWith("N "))).toBe(true);
  });

  it("builds a projected metric grid in Syria Levant Stereographic (EPSG:22780) and Lambert (EPSG:22770)", () => {
    const marota = buildCoordGrid([36.25, 33.495, 36.27, 33.505], "EPSG:22780");
    const lambert = buildCoordGrid([36.25, 33.495, 36.27, 33.505], "EPSG:22770");
    expect(marota.unit).toBe("m");
    expect(lambert.unit).toBe("m");
    expect(marota.collection.features.length).toBeGreaterThan(4);
    expect(lambert.collection.features.length).toBeGreaterThan(4);
    const xLabel = marota.collection.features.find(
      (f) => f.geometry.type === "Point" && f.properties?.axis === "x",
    );
    expect(String(xLabel?.properties?.label)).toMatch(/^X -?\d/);
  });

  it("returns an empty collection for invalid bounds", () => {
    const empty = buildCoordGrid([Number.NaN, 33, 36, 34], "EPSG:4326");
    expect(empty.collection.features).toHaveLength(0);
  });
});
