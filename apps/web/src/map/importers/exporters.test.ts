import { describe, expect, it } from "vitest";
import { fromWgs84 } from "@damascus/shared";
import {
  detectImportFormat,
  exportCsv,
  exportDxf,
  exportGeoJson,
  exportKml,
  parseCsv,
  parseDxf,
  parseGeoJson,
  parseKml,
  parseSpatialFile,
  postprocessDocument,
  type ExportFeatureInput,
} from "./index";

const SAMPLE_FEATURES: ExportFeatureInput[] = [
  {
    id: "plot-s115",
    sourceLayer: "المقاسم",
    textLabel: "S115",
    properties: {
      parcelCode: "S115",
      zone: "سكني",
      floors: 12,
      description: "مقسم ماروتا سيتي & المزة",
    },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [36.2595, 33.499],
          [36.2605, 33.499],
          [36.2605, 33.5],
          [36.2595, 33.5],
          [36.2595, 33.499],
        ],
        [
          [36.2598, 33.4993],
          [36.2598, 33.4997],
          [36.2602, 33.4997],
          [36.2602, 33.4993],
          [36.2598, 33.4993],
        ],
      ],
    },
  },
  {
    id: "pt-ref",
    sourceLayer: "نقاط",
    textLabel: "مرجع 1",
    properties: {
      name: "مرجع 1",
      zone: "مرفق",
    },
    geometry: {
      type: "Point",
      coordinates: [36.2601, 33.4995],
    },
  },
];

describe("exporters and unified dispatcher", () => {
  it("exports RFC 7946 GeoJSON and round-trips cleanly with zero property loss", () => {
    const json = exportGeoJson(SAMPLE_FEATURES, "ماروتا سيتي");
    const parsed = JSON.parse(json) as { type: string; name: string; features: unknown[] };
    expect(parsed.type).toBe("FeatureCollection");
    expect(parsed.name).toBe("ماروتا سيتي");
    expect(parsed.features).toHaveLength(2);

    const doc = parseGeoJson(json, "roundtrip.geojson");
    expect(doc.features).toHaveLength(2);
    expect(doc.features[0]?.properties.parcelCode).toBe("S115");
    expect(doc.features[0]?.properties.zone).toBe("سكني");
    expect(doc.features[0]?.properties.floors).toBe(12);
  });

  it("exports valid ASCII DXF projected in EPSG:32637, EPSG:22770, and EPSG:22780 and round-trips", () => {
    for (const crs of ["EPSG:32637", "EPSG:22770", "EPSG:22780"] as const) {
      const dxfText = exportDxf(SAMPLE_FEATURES, { crs, layerName: "EXPORT" });
      expect(dxfText).toContain("LWPOLYLINE");
      expect(dxfText).toContain("POINT");
      expect(dxfText).toContain("TEXT");
      expect(dxfText).toContain("S115");

      const parsed = parseDxf(dxfText, `export_${crs}.dxf`);
      expect(parsed.features.length).toBeGreaterThanOrEqual(3); // outer + hole + point
      expect(parsed.textEntities.some((t) => t.text === "S115")).toBe(true);

      const post = postprocessDocument(parsed, { sourceCrs: crs });
      expect(post.outOfRegionCount).toBe(0);
      const pt = post.features.find((f) => f.geometry.type === "Point");
      expect(pt).toBeDefined();
      if (pt?.geometry.type === "Point") {
        expect(pt.geometry.coordinates[0]).toBeCloseTo(36.2601, 4);
        expect(pt.geometry.coordinates[1]).toBeCloseTo(33.4995, 4);
      }
    }
  });

  it("exports valid KML 2.2 XML with Placemarks, holes, ExtendedData, and Arabic text", () => {
    const kml = exportKml(SAMPLE_FEATURES, "مخطط دمشق");
    expect(kml).toContain('xmlns="http://www.opengis.net/kml/2.2"');
    expect(kml).toContain("<ExtendedData>");
    expect(kml).toContain("<innerBoundaryIs>");
    expect(kml).toContain("مقسم ماروتا سيتي &amp; المزة");

    const doc = parseKml(kml, "roundtrip.kml");
    expect(doc.features).toHaveLength(2);
    expect(doc.features[0]?.properties.parcelCode).toBe("S115");
    expect(doc.features[0]?.geometry.type).toBe("Polygon");
    if (doc.features[0]?.geometry.type === "Polygon") {
      expect(doc.features[0].geometry.coordinates).toHaveLength(2);
    }
  });

  it("exports UTF-8 BOM CSV with WGS84 + UTM 37N centroids and all attributes", () => {
    const csv = exportCsv(SAMPLE_FEATURES);
    expect(csv.startsWith("\uFEFF")).toBe(true);

    const [expectedE, expectedN] = fromWgs84([36.2601, 33.4995], "EPSG:32637");
    expect(csv).toContain(expectedE.toFixed(2));
    expect(csv).toContain(expectedN.toFixed(2));
    expect(csv).toContain("S115");
    expect(csv).toContain("سكني");

    const doc = parseCsv(csv, "roundtrip.csv");
    expect(doc.features).toHaveLength(2);
    expect(doc.features[0]?.properties.parcelCode).toBe("S115");
    expect(doc.features[1]?.properties.name).toBe("مرجع 1");
  });

  it("detects all supported formats and dispatches via parseSpatialFile", async () => {
    expect(detectImportFormat("plan.dwg")).toBe("dwg");
    expect(detectImportFormat("plan.DXF")).toBe("dxf");
    expect(detectImportFormat("parcels.zip")).toBe("shp");
    expect(detectImportFormat("sites.kml")).toBe("kml");
    expect(detectImportFormat("sites.kmz")).toBe("kmz");
    expect(detectImportFormat("layer.geojson")).toBe("geojson");
    expect(detectImportFormat("points.csv")).toBe("csv");
    expect(detectImportFormat("readme.txt")).toBeNull();

    const geoDoc = await parseSpatialFile(exportGeoJson(SAMPLE_FEATURES), "test.geojson", {
      postprocess: true,
    });
    expect(geoDoc.format).toBe("geojson");
    expect(geoDoc.features).toHaveLength(2);

    const dwgDoc = await parseSpatialFile(new ArrayBuffer(8), "mock.dwg", {
      dwgParser: async (_buf, name) => ({
        format: "dwg",
        fileName: name,
        layers: [],
        features: [],
        textEntities: [],
        detectedCrs: { crs: "EPSG:22780", confidence: "high" },
        outOfRegionCount: 0,
        warnings: [],
      }),
    });
    expect(dwgDoc.format).toBe("dwg");
    expect(dwgDoc.fileName).toBe("mock.dwg");
  });
});
