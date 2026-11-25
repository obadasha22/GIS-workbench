import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { detectCrsFromPrj, parseShapefileZip } from "./shapefile";

function buildShpPolygonWithHole(): Uint8Array {
  // Part 0: outer square (CW in Shapefile convention), Part 1: inner hole (CCW)
  const outer: Array<[number, number]> = [
    [36.25, 33.50],
    [36.25, 33.51],
    [36.26, 33.51],
    [36.26, 33.50],
    [36.25, 33.50],
  ];
  const hole: Array<[number, number]> = [
    [36.253, 33.503],
    [36.257, 33.503],
    [36.257, 33.507],
    [36.253, 33.507],
    [36.253, 33.503],
  ];
  const pts = [...outer, ...hole];
  const numParts = 2;
  const numPoints = pts.length;
  const contentBytes = 4 + 32 + 4 + 4 + numParts * 4 + numPoints * 16;
  const totalBytes = 100 + 8 + contentBytes;

  const buf = new ArrayBuffer(totalBytes);
  const view = new DataView(buf);
  view.setInt32(0, 9994, false); // file code
  view.setInt32(24, totalBytes / 2, false); // file length in 16-bit words
  view.setInt32(28, 1000, true); // version
  view.setInt32(32, 5, true); // Polygon shape type

  // Record 1 header
  view.setInt32(100, 1, false);
  view.setInt32(104, contentBytes / 2, false);

  // Record 1 body
  let off = 108;
  view.setInt32(off, 5, true); // Polygon
  off += 4;
  // Bbox
  view.setFloat64(off, 36.25, true);
  view.setFloat64(off + 8, 33.50, true);
  view.setFloat64(off + 16, 36.26, true);
  view.setFloat64(off + 24, 33.51, true);
  off += 32;
  view.setInt32(off, numParts, true);
  view.setInt32(off + 4, numPoints, true);
  off += 8;
  view.setInt32(off, 0, true);
  view.setInt32(off + 4, outer.length, true);
  off += 8;
  for (const [x, y] of pts) {
    view.setFloat64(off, x, true);
    view.setFloat64(off + 8, y, true);
    off += 16;
  }

  return new Uint8Array(buf);
}

function buildDbfSingleRecord(nameBytes: Uint8Array, areaStr: string): Uint8Array {
  const fields = [
    { name: "NAME", type: "C", len: 20 },
    { name: "AREA_M2", type: "N", len: 10 },
  ];
  const headerLen = 32 + fields.length * 32 + 1;
  const recordLen = 1 + fields.reduce((s, f) => s + f.len, 0);
  const bytes = new Uint8Array(headerLen + recordLen + 1);
  const view = new DataView(bytes.buffer);
  bytes[0] = 3; // dBASE III
  view.setUint32(4, 1, true); // 1 record
  view.setUint16(8, headerLen, true);
  view.setUint16(10, recordLen, true);

  let off = 32;
  for (const f of fields) {
    for (let i = 0; i < f.name.length; i++) bytes[off + i] = f.name.charCodeAt(i);
    bytes[off + 11] = f.type.charCodeAt(0);
    bytes[off + 16] = f.len;
    off += 32;
  }
  bytes[off] = 0x0d; // header terminator

  // Record 0
  let rOff = headerLen;
  bytes[rOff++] = 0x20; // active record
  bytes.fill(0x20, rOff, rOff + 20);
  bytes.set(nameBytes.subarray(0, 20), rOff);
  rOff += 20;
  bytes.fill(0x20, rOff, rOff + 10);
  const areaBytes = new TextEncoder().encode(areaStr);
  bytes.set(areaBytes.subarray(0, 10), rOff);
  bytes[headerLen + recordLen] = 0x1a; // EOF

  return bytes;
}

describe("shapefile parser (.zip with .shp/.dbf/.prj)", () => {
  it("detects WGS84, UTM 37N, EPSG:22770, and EPSG:22780 from .prj WKT", () => {
    expect(detectCrsFromPrj('GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984"]]')).toBe("EPSG:4326");
    expect(detectCrsFromPrj('PROJCS["WGS_1984_UTM_Zone_37N",PROJECTION["Transverse_Mercator"]]')).toBe("EPSG:32637");
    expect(detectCrsFromPrj('PROJCS["Deir_ez_Zor_Levant_Stereographic",AUTHORITY["EPSG","22780"]]')).toBe("EPSG:22780");
    expect(detectCrsFromPrj('PROJCS["Deir_ez_Zor_Syria_Lambert",PROJECTION["Lambert_Conformal_Conic"]]')).toBe("EPSG:22770");
  });

  it("unzips Shapefile archive, classifies polygon hole rings, and decodes Windows-1256 Arabic DBF", () => {
    const shp = buildShpPolygonWithHole();
    // "دمشق" in Windows-1256 bytes
    const dbf = buildDbfSingleRecord(new Uint8Array([0xcf, 0xe3, 0xd4, 0xde]), "1250.5");
    const prj = new TextEncoder().encode('GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984"]]');

    const zipped = zipSync({
      "parcels/damascus_plots.shp": shp,
      "parcels/damascus_plots.dbf": dbf,
      "parcels/damascus_plots.prj": prj,
    });

    const doc = parseShapefileZip(zipped, "damascus_plots.zip");
    expect(doc.format).toBe("shp");
    expect(doc.detectedCrs.crs).toBe("EPSG:4326");
    expect(doc.layers).toHaveLength(1);
    expect(doc.layers[0]?.name).toBe("damascus_plots");
    expect(doc.features).toHaveLength(1);

    const feat = doc.features[0]!;
    expect(feat.geometry.type).toBe("Polygon");
    if (feat.geometry.type === "Polygon") {
      expect(feat.geometry.coordinates).toHaveLength(2); // outer ring + hole
    }
    expect(feat.properties.NAME).toBe("دمشق");
    expect(feat.properties.AREA_M2).toBe(1250.5);
  });
});
