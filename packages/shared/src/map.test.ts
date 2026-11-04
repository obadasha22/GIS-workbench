import { describe, expect, it } from "vitest";
import {
  buildingFloors,
  buildingUse,
  featureInputSchema,
  geometrySchema,
  layerInputSchema,
} from "./map";

describe("shared map geometry and attributes", () => {
  it("accepts points, lines and a closed non-intersecting polygon", () => {
    for (const geometry of [
      { type: "Point", coordinates: [36.3, 33.5] },
      {
        type: "LineString",
        coordinates: [
          [36.3, 33.5],
          [36.4, 33.6],
        ],
      },
      {
        type: "Polygon",
        coordinates: [
          [
            [36, 33],
            [37, 33],
            [37, 34],
            [36, 33],
          ],
        ],
      },
    ])
      expect(geometrySchema.safeParse(geometry).success).toBe(true);
  });
  it("rejects non-finite, out-of-range, unclosed, intersecting and excessive geometry", () => {
    for (const geometry of [
      { type: "Point", coordinates: [Infinity, 33] },
      { type: "Point", coordinates: [181, 33] },
      { type: "LineString", coordinates: [[36, 33]] },
      { type: "LineString", coordinates: Array(501).fill([36, 33]) },
      {
        type: "Polygon",
        coordinates: [
          [
            [36, 33],
            [37, 33],
            [37, 34],
            [36, 34],
          ],
        ],
      },
      {
        type: "Polygon",
        coordinates: [
          [
            [36, 33],
            [37, 34],
            [36, 34],
            [37, 33],
            [36, 33],
          ],
        ],
      },
    ])
      expect(geometrySchema.safeParse(geometry).success).toBe(false);
  });
  it("preserves scalar GIS attributes, and rejects nested data explicitly", () => {
    const input = {
      layerId: "fdb33491-e418-437a-af74-7ad5b6f0399b",
      geometry: { type: "Point", coordinates: [36.3, 33.5] },
      properties: { name: "دمشق", capacity: 15, verified: false, notes: "<script>text</script>" },
      version: 0,
    };
    expect(featureInputSchema.parse(input).properties).toEqual(input.properties);
    expect(
      featureInputSchema.safeParse({ ...input, properties: { nested: { bad: true } } }).success,
    ).toBe(false);
    expect(featureInputSchema.safeParse({ ...input, version: -1 }).success).toBe(false);
  });
});

describe("team map layers (migration 009)", () => {
  it("reads a layer saved before its type and members' switch as general and hidden", () => {
    expect(layerInputSchema.parse({ name: "Survey", color: "#27645a", version: 1 })).toEqual({
      name: "Survey",
      color: "#27645a",
      kind: "general",
      published: false,
      version: 1,
    });
    expect(
      layerInputSchema.safeParse({ name: "B", color: "#27645a", kind: "roads", version: 0 })
        .success,
    ).toBe(false);
  });

  it("takes a building's floors and use only when they make sense", () => {
    expect(buildingFloors({ floors: 7 })).toBe(7);
    expect(buildingFloors({ floors: "7" })).toBe(7);
    for (const floors of [0, 2.5, 101, "many", null, undefined])
      expect(buildingFloors({ floors })).toBeNull();
    expect(buildingUse({ use: "commercial" })).toBe("commercial");
    expect(buildingUse({ use: "castle" })).toBeNull();
  });
});
