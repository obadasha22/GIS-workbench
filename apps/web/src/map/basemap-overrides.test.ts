import { describe, expect, it } from "vitest";
import type { Polygon } from "geojson";
import type { BasemapOverride } from "@damascus/shared";
import {
  clearZonesCollection,
  composeHideBuildingsFilter,
  estimateBuildingFloors,
  extractBasemapSourceId,
  ghostOverridesCollection,
  hiddenBuildingSourceIds,
  stitchBuildingFootprint,
} from "./basemap-overrides";
import { measurement } from "./spatial";

describe("stitchBuildingFootprint", () => {
  it("stitches a building split vertically across a vector tile seam into one clean rectangle", () => {
    const left: Polygon = {
      type: "Polygon",
      coordinates: [
        [
          [36.26, 33.5],
          [36.2605, 33.5],
          [36.2605, 33.5004],
          [36.26, 33.5004],
          [36.26, 33.5],
        ],
      ],
    };
    const right: Polygon = {
      type: "Polygon",
      coordinates: [
        [
          [36.2605, 33.5],
          [36.261, 33.5],
          [36.261, 33.5004],
          [36.2605, 33.5004],
          [36.2605, 33.5],
        ],
      ],
    };

    const stitched = stitchBuildingFootprint([left, right]);
    expect(stitched?.type).toBe("Polygon");
    if (stitched?.type === "Polygon") {
      // Seam vertices removed: clean 4-corner footprint (5 closed coordinates)
      expect(stitched.coordinates[0]).toHaveLength(5);
      const combinedArea = measurement(left).area + measurement(right).area;
      expect(measurement(stitched).area).toBeCloseTo(combinedArea, 1);
    }
  });

  it("stitches a 4-tile corner split and deduplicates repeated tile fragments", () => {
    const q1: Polygon = {
      type: "Polygon",
      coordinates: [
        [
          [36.26, 33.5],
          [36.2604, 33.5],
          [36.2604, 33.5003],
          [36.26, 33.5003],
          [36.26, 33.5],
        ],
      ],
    };
    const q2: Polygon = {
      type: "Polygon",
      coordinates: [
        [
          [36.2604, 33.5],
          [36.2608, 33.5],
          [36.2608, 33.5003],
          [36.2604, 33.5003],
          [36.2604, 33.5],
        ],
      ],
    };
    const q3: Polygon = {
      type: "Polygon",
      coordinates: [
        [
          [36.26, 33.5003],
          [36.2604, 33.5003],
          [36.2604, 33.5006],
          [36.26, 33.5006],
          [36.26, 33.5003],
        ],
      ],
    };
    const q4: Polygon = {
      type: "Polygon",
      coordinates: [
        [
          [36.2604, 33.5003],
          [36.2608, 33.5003],
          [36.2608, 33.5006],
          [36.2604, 33.5006],
          [36.2604, 33.5003],
        ],
      ],
    };

    const stitched = stitchBuildingFootprint([q1, q1, q2, q3, q4]);
    expect(stitched?.type).toBe("Polygon");
    if (stitched?.type === "Polygon") {
      expect(stitched.coordinates[0]).toHaveLength(5);
      const expectedArea =
        measurement(q1).area + measurement(q2).area + measurement(q3).area + measurement(q4).area;
      expect(measurement(stitched).area).toBeCloseTo(expectedArea, 1);
    }
  });

  it("handles T-junction seams where one tile edge is longer than the adjacent wing", () => {
    const mainWing: Polygon = {
      type: "Polygon",
      coordinates: [
        [
          [36.26, 33.5],
          [36.2605, 33.5],
          [36.2605, 33.5008],
          [36.26, 33.5008],
          [36.26, 33.5],
        ],
      ],
    };
    const sideWing: Polygon = {
      type: "Polygon",
      coordinates: [
        [
          [36.2605, 33.5002],
          [36.2609, 33.5002],
          [36.2609, 33.5006],
          [36.2605, 33.5006],
          [36.2605, 33.5002],
        ],
      ],
    };

    const stitched = stitchBuildingFootprint([mainWing, sideWing]);
    expect(stitched?.type).toBe("Polygon");
    if (stitched?.type === "Polygon") {
      expect(measurement(stitched).area).toBeCloseTo(
        measurement(mainWing).area + measurement(sideWing).area,
        1,
      );
    }
  });
});

describe("basemap override filters and collections", () => {
  const samplePoly: { type: "Polygon"; coordinates: [number, number][][] } = {
    type: "Polygon",
    coordinates: [
      [
        [36.26, 33.5],
        [36.261, 33.5],
        [36.261, 33.501],
        [36.26, 33.501],
        [36.26, 33.5],
      ],
    ],
  };

  it("extracts source_id and estimates building floors", () => {
    expect(extractBasemapSourceId({ properties: { source_id: "osm-42" }, id: 9 })).toBe("osm-42");
    expect(extractBasemapSourceId({ properties: {}, id: 99 })).toBe("99");
    expect(estimateBuildingFloors({ render_height: 15 })).toEqual({
      heightMeters: 15,
      estimatedFloors: 5,
    });
    expect(estimateBuildingFloors({})).toEqual({ heightMeters: null, estimatedFloors: 2 });
  });

  it("composes non-destructive building exclusion filters cleanly", () => {
    const original = ["==", ["get", "hide_3d"], false] as never;
    expect(composeHideBuildingsFilter(original, [])).toBe(original);
    const combined = composeHideBuildingsFilter(original, ["b-1", "b-2", "b-1"]);
    expect(combined).toEqual([
      "all",
      original,
      ["!", ["in", ["coalesce", ["to-string", ["get", "source_id"]], ""], ["literal", ["b-1", "b-2"]]]],
    ]);
  });

  it("builds clear-zone and ghost preview feature collections with action tags", () => {
    const overrides: BasemapOverride[] = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        kind: "hide_building",
        sourceId: "osm-1",
        targetLayer: "building",
        geometry: samplePoly,
        replacedByFeatureId: null,
        published: false,
        reason: "Demolished",
        version: 1,
        updatedAt: "2026-11-24T00:00:00Z",
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        kind: "hide_building",
        sourceId: "osm-2",
        targetLayer: "building",
        geometry: samplePoly,
        replacedByFeatureId: "33333333-3333-4333-8333-333333333333",
        published: true,
        reason: "Adopted",
        version: 1,
        updatedAt: "2026-11-24T00:00:00Z",
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        kind: "clear_zone",
        sourceId: null,
        targetLayer: "building",
        geometry: samplePoly,
        replacedByFeatureId: null,
        published: false,
        reason: "Block 101",
        version: 1,
        updatedAt: "2026-11-24T00:00:00Z",
      },
    ];

    expect(hiddenBuildingSourceIds(overrides)).toEqual(["osm-1", "osm-2"]);
    expect(clearZonesCollection(overrides).features).toHaveLength(1);
    const ghost = ghostOverridesCollection(overrides);
    expect(ghost.features).toHaveLength(3);
    expect(ghost.features.map((f) => f.properties?.action)).toEqual([
      "hide",
      "replace",
      "clear_zone",
    ]);
  });
});
