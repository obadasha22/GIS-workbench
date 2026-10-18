/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { geometrySchema, type MapData } from "@damascus/shared";
import { exportGeoJSON, measurement, parseImport, normalizeDrawing } from "./spatial";
const union = JSON.parse(
  readFileSync(new URL("../../public/data/damascus-rif-union.geojson", import.meta.url), "utf8"),
);
vi.stubGlobal(
  "fetch",
  vi.fn(async () => new Response(JSON.stringify(union))),
);
const empty: MapData = { role: "editor", layers: [], features: [] };
function collection(features: unknown[]) {
  return JSON.stringify({ type: "FeatureCollection", features });
}
const point = {
  type: "Feature",
  geometry: { type: "Point", coordinates: [36.298, 33.5138] },
  properties: {
    name: "Test survey",
    text: "Arabic / عربي",
    count: 7,
    active: true,
    nullable: null,
  },
};
describe("drawing, import and measurement", () => {
  it("normalizes freehand placeholders while rejecting non-adjacent duplicates", () => {
    const drawn = normalizeDrawing({
      type: "Polygon",
      coordinates: [
        [
          [36.3, 33.5],
          [36.3, 33.5],
          [36.3, 33.5],
          [36.301, 33.5],
          [36.301, 33.501],
          [36.3, 33.501],
          [36.3, 33.5],
        ],
      ],
    });
    expect(geometrySchema.parse(drawn).type).toBe("Polygon");
    const repeated = normalizeDrawing({
      type: "Polygon",
      coordinates: [
        [
          [36.3, 33.5],
          [36.301, 33.5],
          [36.301, 33.501],
          [36.301, 33.5],
          [36.3, 33.5],
        ],
      ],
    });
    expect(geometrySchema.safeParse(repeated).success).toBe(false);
  });
  it("round-trips all supported attributes and layer styling", async () => {
    const imported = await parseImport(collection([point]), empty, "Survey");
    const restored = await parseImport(JSON.stringify(exportGeoJSON(imported)), empty, "Restored");
    expect(restored.features[0]?.properties).toEqual(point.properties);
    expect(restored.layers[0]?.name).toBe("Survey");
    expect(restored.layers[0]?.color).toBe(imported.layers[0]?.color);
    expect(empty.features).toHaveLength(0);
  });
  it("rejects a mixed invalid import atomically", async () => {
    await expect(
      parseImport(
        collection([point, { ...point, geometry: { type: "Point", coordinates: [0, 0] } }]),
        empty,
        "Survey",
      ),
    ).rejects.toThrow("outside_region");
    expect(empty.features).toHaveLength(0);
    await expect(
      parseImport(collection([{ ...point, properties: { nested: { data: 1 } } }]), empty, "Survey"),
    ).rejects.toThrow();
    await expect(
      parseImport(
        collection([{ ...point, geometry: { type: "MultiPoint", coordinates: [[36.3, 33.5]] } }]),
        empty,
        "Survey",
      ),
    ).rejects.toThrow();
  });
  it("keeps empty layers and user attributes that look like metadata", async () => {
    const imported = await parseImport(
      collection([
        {
          ...point,
          properties: { _gis_layer_name: "User value", _gis_layer_color: "User colour" },
        },
      ]),
      empty,
      "Survey",
    );
    imported.layers.push({ ...imported.layers[0]!, id: crypto.randomUUID(), name: "Empty layer" });
    const restored = await parseImport(JSON.stringify(exportGeoJSON(imported)), empty, "Restored");
    expect(restored.layers).toHaveLength(2);
    expect(restored.features[0]?.properties).toEqual({
      _gis_layer_name: "User value",
      _gis_layer_color: "User colour",
    });
  });
  it("measures geodesic distance and area in metres", () => {
    expect(
      measurement({
        type: "LineString",
        coordinates: [
          [36.3, 33.5],
          [36.3, 33.51],
        ],
      }).length,
    ).toBeCloseTo(1111.95, 0);
    const result = measurement({
      type: "Polygon",
      coordinates: [
        [
          [36.3, 33.5],
          [36.301, 33.5],
          [36.301, 33.501],
          [36.3, 33.501],
          [36.3, 33.5],
        ],
      ],
    });
    expect(result.area).toBeGreaterThan(10000);
    expect(result.area).toBeLessThan(11000);
  });
});
