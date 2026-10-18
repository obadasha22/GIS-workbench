import { describe, expect, it } from "vitest";
import { featureInputSchema, geometrySchema } from "./map";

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
