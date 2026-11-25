import { describe, expect, it } from "vitest";
import { parseGeoJson } from "./geojson";

describe("geojson parser", () => {
  it("normalizes FeatureCollection, preserves layers & properties, and skips null geometries", () => {
    const raw = JSON.stringify({
      type: "FeatureCollection",
      name: "Marota Plots",
      features: [
        {
          type: "Feature",
          id: "plot-1",
          properties: { layer: "المقاسم", parcelCode: "S115", areaSqm: 1200 },
          geometry: {
            type: "Polygon",
            // Deliberately CW outer ring without closing vertex to test normalization
            coordinates: [
              [
                [36.25, 33.50],
                [36.25, 33.51],
                [36.26, 33.51],
                [36.26, 33.50],
              ],
            ],
          },
        },
        {
          type: "Feature",
          properties: { name: "Invalid" },
          geometry: null,
        },
      ],
    });

    const doc = parseGeoJson(raw, "plots.geojson");
    expect(doc.format).toBe("geojson");
    expect(doc.detectedCrs.crs).toBe("EPSG:4326");
    expect(doc.features).toHaveLength(1);
    expect(doc.warnings).toHaveLength(1);

    const f = doc.features[0]!;
    expect(f.id).toBe("plot-1");
    expect(f.sourceLayer).toBe("المقاسم");
    expect(f.properties.parcelCode).toBe("S115");
    expect(f.properties.areaSqm).toBe(1200);
    expect(f.geometry.type).toBe("Polygon");
    if (f.geometry.type === "Polygon") {
      const ring = f.geometry.coordinates[0]!;
      expect(ring).toHaveLength(5);
      expect(ring[0]).toEqual(ring[4]);
    }
  });

  it("accepts single Feature and bare Geometry / GeometryCollection inputs", () => {
    const singleFeature = parseGeoJson(
      {
        type: "Feature",
        properties: { name: "Point A" },
        geometry: { type: "Point", coordinates: [36.26, 33.5] },
      },
      "single.geojson",
    );
    expect(singleFeature.features).toHaveLength(1);
    expect(singleFeature.features[0]?.sourceLayer).toBe("single");

    const bareGeom = parseGeoJson(
      {
        type: "GeometryCollection",
        geometries: [
          { type: "Point", coordinates: [36.26, 33.5] },
          {
            type: "LineString",
            coordinates: [
              [36.26, 33.5],
              [36.27, 33.51],
            ],
          },
        ],
      },
      "bare.geojson",
    );
    expect(bareGeom.features).toHaveLength(2);
    expect(bareGeom.features[0]?.geometry.type).toBe("Point");
    expect(bareGeom.features[1]?.geometry.type).toBe("LineString");
  });
});
