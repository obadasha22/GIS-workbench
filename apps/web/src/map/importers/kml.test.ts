import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { parseKml, parseKmz } from "./kml";

const SAMPLE_KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>مخطط دمشق</name>
    <Folder>
      <name>المقاسم السكنية</name>
      <Placemark id="pm-1">
        <name>مقسم S115</name>
        <description><![CDATA[منطقة ماروتا سيتي &amp; المزة]]></description>
        <ExtendedData>
          <Data name="parcelCode"><value>S115</value></Data>
          <SchemaData schemaUrl="#zoning">
            <SimpleData name="floors">12</SimpleData>
          </SchemaData>
        </ExtendedData>
        <Polygon>
          <outerBoundaryIs>
            <LinearRing>
              <coordinates>
                36.25,33.50,0 36.26,33.50,0 36.26,33.51,0 36.25,33.51,0 36.25,33.50,0
              </coordinates>
            </LinearRing>
          </outerBoundaryIs>
          <innerBoundaryIs>
            <LinearRing>
              <coordinates>
                36.253,33.503,0 36.257,33.503,0 36.257,33.507,0 36.253,33.507,0 36.253,33.503,0
              </coordinates>
            </LinearRing>
          </innerBoundaryIs>
        </Polygon>
      </Placemark>
    </Folder>
    <Folder>
      <name>الشوارع</name>
      <Placemark id="pm-2">
        <name>شارع المزة</name>
        <LineString>
          <coordinates>36.25,33.50,0 36.27,33.505,0</coordinates>
        </LineString>
      </Placemark>
      <Placemark id="pm-3">
        <name>نقطة مرجعية</name>
        <Point>
          <coordinates>36.2601,33.4995,0</coordinates>
        </Point>
      </Placemark>
    </Folder>
  </Document>
</kml>`;

describe("kml / kmz parser", () => {
  it("parses KML folders, polygon holes, ExtendedData/SimpleData, lines, points, and Arabic text", () => {
    const doc = parseKml(SAMPLE_KML, "marota.kml");
    expect(doc.format).toBe("kml");
    expect(doc.detectedCrs.crs).toBe("EPSG:4326");
    expect(doc.layers).toHaveLength(2);
    expect(doc.features).toHaveLength(3);

    const poly = doc.features[0]!;
    expect(poly.id).toBe("pm-1");
    expect(poly.sourceLayer).toBe("المقاسم السكنية");
    expect(poly.textLabel).toBe("مقسم S115");
    expect(poly.properties.parcelCode).toBe("S115");
    expect(poly.properties.floors).toBe("12");
    expect(poly.geometry.type).toBe("Polygon");
    if (poly.geometry.type === "Polygon") {
      expect(poly.geometry.coordinates).toHaveLength(2);
    }

    expect(doc.features[1]?.geometry.type).toBe("LineString");
    expect(doc.features[1]?.sourceLayer).toBe("الشوارع");
    expect(doc.features[2]?.geometry.type).toBe("Point");
  });

  it("unzips KMZ archive and parses embedded doc.kml", () => {
    const kmz = zipSync({
      "doc.kml": new TextEncoder().encode(SAMPLE_KML),
    });
    const doc = parseKmz(kmz, "marota.kmz");
    expect(doc.format).toBe("kmz");
    expect(doc.features).toHaveLength(3);
    expect(doc.features[0]?.properties.parcelCode).toBe("S115");
  });
});
