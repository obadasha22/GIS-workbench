/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { geometrySchema, type MapData } from "@damascus/shared";
import {
  exportGeoJSON,
  measurement,
  metresPerPixel,
  parseImport,
  normalizeDrawing,
  printScale,
} from "./spatial";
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
  it("rejects a mixed invalid import atomically, naming the feature at fault", async () => {
    const outside = parseImport(
      collection([point, { ...point, geometry: { type: "Point", coordinates: [0, 0] } }]),
      empty,
      "Survey",
    );
    await expect(outside).rejects.toThrow("import_outside");
    await expect(outside).rejects.toMatchObject({ values: { feature: 2 } });
    expect(empty.features).toHaveLength(0);
    await expect(
      parseImport(collection([{ ...point, properties: { nested: { data: 1 } } }]), empty, "Survey"),
    ).rejects.toMatchObject({ message: "import_properties", values: { feature: 1 } });
    await expect(
      parseImport(
        collection([{ ...point, geometry: { type: "MultiPoint", coordinates: [[36.3, 33.5]] } }]),
        empty,
        "Survey",
      ),
    ).rejects.toMatchObject({ message: "import_geometry", values: { feature: 1 } });
  });
  it("says why a file is not importable at all", async () => {
    await expect(parseImport("not json", empty, "Survey")).rejects.toThrow("import_format");
    await expect(parseImport('{"type":"Feature"}', empty, "Survey")).rejects.toThrow(
      "import_format",
    );
    await expect(
      parseImport(collection(Array.from({ length: 1001 }, () => point)), empty, "Survey"),
    ).rejects.toMatchObject({ message: "import_count", values: { count: 1001, existing: 0 } });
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

describe("printed map", () => {
  const mm = 96 / 25.4;

  it("fits the page and keeps the scale bar true on paper", () => {
    // A desktop map at street zoom over Damascus.
    const onScreen = metresPerPixel(33.51, 16);
    const { zoom, metres, bar } = printScale(1440, 852, onScreen);
    expect(1440 * zoom).toBeLessThanOrEqual(180 * mm + 0.01);
    expect(852 * zoom).toBeLessThanOrEqual(150 * mm + 0.01);
    expect(bar).toBeLessThanOrEqual(120);
    expect(bar).toBeGreaterThan(40);
    // The bar spans the same ground on paper as that many screen pixels did on screen.
    expect(bar / zoom).toBeCloseTo(metres / onScreen, 6);
    expect(metres / 10 ** Math.floor(Math.log10(metres))).toBeOneOf([1, 2, 5]);
  });

  it("enlarges a phone map and picks kilometres for the whole region", () => {
    const { zoom, metres } = printScale(390, 443, metresPerPixel(33.5, 7.2));
    expect(zoom).toBeGreaterThan(1);
    expect(metres).toBeGreaterThanOrEqual(10_000);
  });

  it("measures ground pixels like MapLibre", () => {
    // 512-pixel world at zoom 0 on the equator.
    expect(metresPerPixel(0, 0)).toBeCloseTo(78271.5, 0);
    expect(metresPerPixel(60, 1)).toBeCloseTo(78271.5 / 4, 0);
  });
});
