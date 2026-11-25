import { describe, expect, it } from "vitest";
import { fromWgs84 } from "@damascus/shared";
import { parseCsv } from "./csv";

describe("csv / tsv parser", () => {
  it("parses UTF-8 BOM CSV with quoted Arabic fields and projects UTM 37N easting/northing to WGS84", () => {
    const [e, n] = fromWgs84([36.2601, 33.4995], "EPSG:32637");
    const csv =
      `\uFEFFparcelCode,name,easting,northing,notes\r\n` +
      `S115,"ماروتا سيتي, المزة",${e.toFixed(3)},${n.toFixed(3)},"سكن ""أ"""\r\n`;

    const doc = parseCsv(csv, "survey_utm.csv", { sourceCrs: "EPSG:32637" });
    expect(doc.format).toBe("csv");
    expect(doc.detectedCrs.crs).toBe("EPSG:32637");
    expect(doc.currentCrs).toBe("EPSG:4326");
    expect(doc.features).toHaveLength(1);

    const feat = doc.features[0]!;
    expect(feat.properties.parcelCode).toBe("S115");
    expect(feat.properties.name).toBe("ماروتا سيتي, المزة");
    expect(feat.properties.notes).toBe('سكن "أ"');
    expect(feat.geometry.type).toBe("Point");
    if (feat.geometry.type === "Point") {
      expect(feat.geometry.coordinates[0]).toBeCloseTo(36.2601, 4);
      expect(feat.geometry.coordinates[1]).toBeCloseTo(33.4995, 4);
    }
    expect(feat.rawCoords?.[0]?.[0]).toBeCloseTo(e, 2);
  });

  it("parses TSV and WKT geometry column including Polygon with hole", () => {
    const tsv =
      "code\tgeometry\tusage\n" +
      'B41\t"POLYGON ((36.25 33.50, 36.26 33.50, 36.26 33.51, 36.25 33.51, 36.25 33.50), (36.253 33.503, 36.257 33.503, 36.257 33.507, 36.253 33.507, 36.253 33.503))"\tتجاري\n';

    const doc = parseCsv(tsv, "parcels.tsv");
    expect(doc.detectedCrs.crs).toBe("EPSG:4326");
    expect(doc.features).toHaveLength(1);
    expect(doc.features[0]?.properties.code).toBe("B41");
    expect(doc.features[0]?.properties.usage).toBe("تجاري");
    expect(doc.features[0]?.geometry.type).toBe("Polygon");
    if (doc.features[0]?.geometry.type === "Polygon") {
      expect(doc.features[0].geometry.coordinates).toHaveLength(2);
    }
  });
});
