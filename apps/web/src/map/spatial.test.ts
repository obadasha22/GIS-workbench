/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { geometrySchema, type MapData } from "@damascus/shared";
import {
  countryBoundary,
  exportGeoJSON,
  measurement,
  parseImport,
  requireSyria,
  normalizeDrawing,
} from "./spatial";
const country = JSON.parse(
  readFileSync(new URL("../../public/data/syria-ADM0.geojson", import.meta.url), "utf8"),
);
const governorates = JSON.parse(
  readFileSync(new URL("../../public/data/syria-ADM1.geojson", import.meta.url), "utf8"),
);
vi.stubGlobal(
  "fetch",
  vi.fn(async () => new Response(JSON.stringify(country))),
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
describe("Syria geography and import boundaries", () => {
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
  it("bundles a detailed country and 14 governorates", async () => {
    expect((await countryBoundary()).features).toHaveLength(1);
    expect(country.features[0].geometry.coordinates[0].length).toBeGreaterThan(10000);
    expect(governorates.features).toHaveLength(14);
    expect(
      new Set(
        governorates.features.map(
          (f: { properties: { shapeISO: string } }) => f.properties.shapeISO,
        ),
      ).size,
    ).toBe(14);
  });
  it("accepts Syrian cities and rejects foreign coordinates", async () => {
    for (const coordinates of [
      [36.298, 33.5138],
      [37.16, 36.2],
      [40.14, 35.33],
    ])
      await expect(
        requireSyria({ type: "Point", coordinates: [coordinates[0]!, coordinates[1]!] }),
      ).resolves.toBeUndefined();
    await expect(requireSyria({ type: "Point", coordinates: [35.5, 33.89] })).rejects.toThrow(
      "outside_syria",
    );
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
    ).rejects.toThrow("outside_syria");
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
