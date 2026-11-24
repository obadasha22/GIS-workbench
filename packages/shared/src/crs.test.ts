import { describe, expect, it } from "vitest";
import {
  detectDamascusCrs,
  formatCoord,
  formatDms,
  fromWgs84,
  geodesicDestination,
  geodesicDistance,
  geodesicGeometryMetrics,
  geodesicLineLength,
  geodesicPolygonArea,
  parseCoordInput,
  reprojectGeometry,
  scaleRatioAt,
  SUPPORTED_CRS,
  toWgs84,
  zoomForScaleRatio,
  type CoordPair,
  type DisplayCrs,
  type GeoJsonGeometry,
  type SupportedCrs,
} from "./crs";

const UMAYYAD_SQUARE: CoordPair = [36.2765, 33.5138];
const MAROTA_DWG_MEDIAN_22780: CoordPair = [-268157.33, -74178.12];

function buildCogoRectangle(
  origin: CoordPair,
  widthEastM: number,
  heightNorthM: number,
): CoordPair[] {
  const p0 = origin;
  const p1 = geodesicDestination(p0, widthEastM, 90);
  const p2 = geodesicDestination(p1, heightNorthM, 0);
  const p3 = geodesicDestination(p0, heightNorthM, 0);
  return [p0, p1, p2, p3, p0];
}

describe("CRS transforms (EPSG:4326 / 32637 / 22780 / 22770)", () => {
  it("round-trips Umayyad Square across all supported CRS pairs within 1 mm (< 0.001 m)", () => {
    for (const target of SUPPORTED_CRS) {
      const projected = fromWgs84(UMAYYAD_SQUARE, target);
      const back = toWgs84(projected, target);
      const errMeters = geodesicDistance(UMAYYAD_SQUARE, back).meters;
      expect(errMeters).toBeLessThan(0.001);
    }

    // Chain round-trip: 4326 -> 32637 -> 22780 -> 22770 -> 4326
    const geom: GeoJsonGeometry = { type: "Point", coordinates: UMAYYAD_SQUARE };
    const step1 = reprojectGeometry(geom, "EPSG:4326", "EPSG:32637");
    const step2 = reprojectGeometry(step1, "EPSG:32637", "EPSG:22780");
    const step3 = reprojectGeometry(step2, "EPSG:22780", "EPSG:22770");
    const step4 = reprojectGeometry(step3, "EPSG:22770", "EPSG:4326");
    expect(geodesicDistance(UMAYYAD_SQUARE, step4.coordinates).meters).toBeLessThan(0.001);
  });

  it("projects the Marota City Plan 101 EPSG:22780 median into Mazzeh/Kafr Sousa/Marota", () => {
    const [lon, lat] = toWgs84(MAROTA_DWG_MEDIAN_22780, "EPSG:22780");
    expect(lon).toBeGreaterThanOrEqual(36.25);
    expect(lon).toBeLessThanOrEqual(36.27);
    expect(lat).toBeGreaterThanOrEqual(33.49);
    expect(lat).toBeLessThanOrEqual(33.51);

    // Verify inverse back to EPSG:22780 is sub-millimetre
    const [xBack, yBack] = fromWgs84([lon, lat], "EPSG:22780");
    expect(
      Math.hypot(xBack - MAROTA_DWG_MEDIAN_22780[0], yBack - MAROTA_DWG_MEDIAN_22780[1]),
    ).toBeLessThan(0.001);
  });

  it("projects Damascus into the official EPSG:22770 Syria Lambert range", () => {
    const [x, y] = fromWgs84(UMAYYAD_SQUARE, "EPSG:22770");
    expect(x).toBeGreaterThanOrEqual(140_000);
    expect(x).toBeLessThanOrEqual(340_000);
    expect(y).toBeGreaterThanOrEqual(100_000);
    expect(y).toBeLessThanOrEqual(290_000);
  });

  it("throws on non-finite input coordinates", () => {
    expect(() => toWgs84([Number.NaN, 0], "EPSG:22780")).toThrow(RangeError);
    expect(() => fromWgs84([Infinity, 33.5], "EPSG:32637")).toThrow(RangeError);
  });

  it("reprojects Point, LineString, Polygon (with hole), MultiLineString, and MultiPolygon without mutation", () => {
    const outer = buildCogoRectangle(UMAYYAD_SQUARE, 60, 40);
    const holeOrigin = geodesicDestination(geodesicDestination(UMAYYAD_SQUARE, 15, 90), 10, 0);
    const hole = buildCogoRectangle(holeOrigin, 10, 10);

    const geometries: GeoJsonGeometry[] = [
      { type: "Point", coordinates: UMAYYAD_SQUARE },
      {
        type: "LineString",
        coordinates: [UMAYYAD_SQUARE, geodesicDestination(UMAYYAD_SQUARE, 120, 45)],
      },
      { type: "Polygon", coordinates: [outer, hole] },
      {
        type: "MultiLineString",
        coordinates: [
          [UMAYYAD_SQUARE, geodesicDestination(UMAYYAD_SQUARE, 50, 90)],
          [UMAYYAD_SQUARE, geodesicDestination(UMAYYAD_SQUARE, 50, 0)],
        ],
      },
      {
        type: "MultiPolygon",
        coordinates: [[outer, hole], [buildCogoRectangle(holeOrigin, 20, 15)]],
      },
    ];

    for (const g of geometries) {
      const snapshot = JSON.stringify(g);
      const in22780 = reprojectGeometry(g, "EPSG:4326", "EPSG:22780");
      const in32637 = reprojectGeometry(in22780, "EPSG:22780", "EPSG:32637");
      const back = reprojectGeometry(in32637, "EPSG:32637", "EPSG:4326");

      expect(JSON.stringify(g)).toBe(snapshot);
      expect(back.type).toBe(g.type);

      if (g.type === "Polygon" && back.type === "Polygon") {
        expect(back.coordinates).toHaveLength(2);
        for (let r = 0; r < g.coordinates.length; r++) {
          for (let i = 0; i < g.coordinates[r]!.length; i++) {
            expect(
              geodesicDistance(g.coordinates[r]![i]!, back.coordinates[r]![i]!).meters,
            ).toBeLessThan(0.001);
          }
        }
      }
      if (g.type === "MultiPolygon" && back.type === "MultiPolygon") {
        expect(back.coordinates).toHaveLength(2);
        expect(back.coordinates[0]).toHaveLength(2);
      }
    }
  });
});

describe("Damascus auto-CRS detector", () => {
  it("identifies EPSG:22780 (high) even with 20% CAD origin outliers at (0, 0)", () => {
    const samples: CoordPair[] = [
      [0, 0],
      [0, 0],
      [-268157.33, -74178.12],
      [-268210.5, -74110.25],
      [-268090.1, -74240.8],
      [-267995.0, -74195.4],
      [-268300.2, -74050.9],
      [-268120.7, -74160.0],
      [-268180.4, -74210.6],
      [-268050.9, -74130.3],
    ];
    expect(detectDamascusCrs(samples)).toEqual({ crs: "EPSG:22780", confidence: "high" });
  });

  it("identifies EPSG:4326, EPSG:32637, EPSG:22770, and local coordinates", () => {
    const utmPt = fromWgs84(UMAYYAD_SQUARE, "EPSG:32637");
    const lambertPt = fromWgs84(UMAYYAD_SQUARE, "EPSG:22770");

    expect(detectDamascusCrs([UMAYYAD_SQUARE])).toEqual({ crs: "EPSG:4326", confidence: "high" });
    expect(detectDamascusCrs([utmPt])).toEqual({ crs: "EPSG:32637", confidence: "high" });
    expect(detectDamascusCrs([lambertPt])).toEqual({ crs: "EPSG:22770", confidence: "medium" });
    expect(
      detectDamascusCrs([
        [12.5, 48.2],
        [15.1, 51.4],
      ]),
    ).toEqual({
      crs: "local",
      confidence: "low",
    });
    expect(
      detectDamascusCrs([
        [0, 0],
        [0, 0],
      ]),
    ).toEqual({ crs: "local", confidence: "low" });
    expect(detectDamascusCrs([])).toEqual({ crs: "local", confidence: "low" });
  });
});

describe("Coordinate formatting and parsing", () => {
  it("formats DMS accurately including carry-over at 60 seconds and negative hemispheres", () => {
    expect(formatDms(33.5138, "lat")).toBe(`33°30'49.68"N`);
    expect(formatDms(36.2765, "lon")).toBe(`36°16'35.40"E`);
    expect(formatDms(-12.5, "lat")).toBe(`12°30'00.00"S`);
    expect(formatDms(-73.9857, "lon")).toBe(`73°59'08.52"W`);
    // Carry-over test: 33 + 59/60 + 59.999/3600 rounds to 34°00'00.00"N
    expect(formatDms(33 + 59 / 60 + 59.999 / 3600, "lat", 2)).toBe(`34°00'00.00"N`);
  });

  it("formats and round-trip parses all 5 DisplayCrs modes", () => {
    const modes: DisplayCrs[] = [
      "EPSG:4326",
      "WGS84_DMS",
      "EPSG:32637",
      "EPSG:22780",
      "EPSG:22770",
    ];

    for (const mode of modes) {
      const formatted = formatCoord(UMAYYAD_SQUARE, mode);
      const parsed = parseCoordInput(formatted.primary);
      expect(parsed).not.toBeNull();
      expect(parsed!.detectedCrs).toBe(mode);
      // 2-decimal cm projected precision or 2-decimal arcsec (~0.3 m)
      const toleranceMeters = mode === "WGS84_DMS" ? 0.5 : 0.2;
      expect(geodesicDistance(UMAYYAD_SQUARE, parsed!.point).meters).toBeLessThan(toleranceMeters);
    }
  });

  it("parses WGS84 decimal, DMS, UTM 37N, EPSG:22780, EPSG:22770, and Arabic digits", () => {
    // WGS84 decimal (lat, lon)
    const dec = parseCoordInput("33.5138, 36.2765");
    expect(dec?.detectedCrs).toBe("EPSG:4326");
    expect(dec?.point).toEqual([36.2765, 33.5138]);

    // WGS84 Damascus lon, lat disambiguation
    const decSwapped = parseCoordInput("36.2765, 33.5138");
    expect(decSwapped?.detectedCrs).toBe("EPSG:4326");
    expect(decSwapped?.point).toEqual([36.2765, 33.5138]);

    // DMS
    const dms = parseCoordInput(`33°30'49.7"N 36°16'35.4"E`);
    expect(dms?.detectedCrs).toBe("WGS84_DMS");
    expect(geodesicDistance(UMAYYAD_SQUARE, dms!.point).meters).toBeLessThan(1);

    // UTM 37N plain & prefixed
    const utmPlain = parseCoordInput("247228.45, 3711750.12");
    expect(utmPlain?.detectedCrs).toBe("EPSG:32637");
    expect(utmPlain!.point[0]).toBeCloseTo(36.2765, 2);
    expect(utmPlain!.point[1]).toBeCloseTo(33.5138, 2);

    const utmPrefixed = parseCoordInput("37N 247228 3711750");
    expect(utmPrefixed?.detectedCrs).toBe("EPSG:32637");
    expect(geodesicDistance(utmPlain!.point, utmPrefixed!.point).meters).toBeLessThan(1);

    // EPSG:22780 (Marota City Levant Stereographic)
    const stereo = parseCoordInput("-268157.33, -74178.12");
    expect(stereo?.detectedCrs).toBe("EPSG:22780");
    expect(stereo!.point[0]).toBeGreaterThanOrEqual(36.25);
    expect(stereo!.point[0]).toBeLessThanOrEqual(36.27);
    expect(stereo!.point[1]).toBeGreaterThanOrEqual(33.49);
    expect(stereo!.point[1]).toBeLessThanOrEqual(33.51);

    // EPSG:22770 (Syria Lambert)
    const [lx, ly] = fromWgs84(UMAYYAD_SQUARE, "EPSG:22770");
    const lambert = parseCoordInput(`${lx.toFixed(2)}, ${ly.toFixed(2)}`);
    expect(lambert?.detectedCrs).toBe("EPSG:22770");
    expect(geodesicDistance(UMAYYAD_SQUARE, lambert!.point).meters).toBeLessThan(0.05);

    // Arabic-Indic numerals
    const arabic = parseCoordInput("٣٣٫٥١٣٨، ٣٦٫٢٧٦٥");
    expect(arabic?.detectedCrs).toBe("EPSG:4326");
    expect(arabic?.point).toEqual([36.2765, 33.5138]);

    // Invalid inputs
    expect(parseCoordInput("")).toBeNull();
    expect(parseCoordInput("not a coordinate")).toBeNull();
    expect(parseCoordInput("999, 999")).toBeNull();
  });
});

describe("WGS84 ellipsoidal geodesy (Karney via geographiclib-geodesic)", () => {
  it("computes accurate distance, forward bearing, and back bearing", () => {
    const east100 = geodesicDestination(UMAYYAD_SQUARE, 100, 90);
    const inv = geodesicDistance(UMAYYAD_SQUARE, east100);
    expect(inv.meters).toBeCloseTo(100, 6);
    expect(inv.bearingDeg).toBeCloseTo(90, 4);
    expect(inv.backBearingDeg).toBeCloseTo(270, 2);

    expect(geodesicDistance(UMAYYAD_SQUARE, UMAYYAD_SQUARE)).toEqual({
      meters: 0,
      bearingDeg: 0,
      backBearingDeg: 0,
    });
  });

  it("measures a 30 m x 20 m COGO rectangle at Damascus within ±0.05 m² and ±0.01 m perimeter", () => {
    const rect = buildCogoRectangle(UMAYYAD_SQUARE, 30, 20);
    const res = geodesicPolygonArea([rect]);

    expect(Math.abs(res.areaSqM - 600.0)).toBeLessThan(0.05);
    expect(Math.abs(res.perimeterMeters - 100.0)).toBeLessThan(0.01);
    expect(res.outerSegments).toHaveLength(4);
    expect(res.outerSegments[0]!.meters).toBeCloseTo(30, 3);
    expect(res.outerSegments[1]!.meters).toBeCloseTo(20, 3);
    expect(res.outerSegments[0]!.bearingDeg).toBeCloseTo(90, 2);
    expect(res.outerSegments[1]!.bearingDeg).toBeCloseTo(0, 2);

    // Midpoint of first 30 m edge is 15 m from origin
    expect(geodesicDistance(rect[0]!, res.outerSegments[0]!.midpoint).meters).toBeCloseTo(15, 4);
  });

  it("subtracts interior courtyard hole area accurately regardless of ring winding order", () => {
    const outer = buildCogoRectangle(UMAYYAD_SQUARE, 100, 100); // ~10,000 m²
    const holeOrigin = geodesicDestination(geodesicDestination(UMAYYAD_SQUARE, 40, 90), 40, 0);
    const hole = buildCogoRectangle(holeOrigin, 20, 20); // ~400 m²
    const holeReversed = [...hole].reverse();

    const withHole = geodesicPolygonArea([outer, hole]);
    const withHoleReversed = geodesicPolygonArea([outer, holeReversed]);

    expect(Math.abs(withHole.areaSqM - 9_600.0)).toBeLessThan(0.1);
    expect(Math.abs(withHoleReversed.areaSqM - 9_600.0)).toBeLessThan(0.1);
    expect(Math.abs(withHole.perimeterMeters - 400.0)).toBeLessThan(0.05);
  });

  it("computes line lengths and full geometry metrics (dunums & hectares) across all 5 geometry types", () => {
    const p1 = geodesicDestination(UMAYYAD_SQUARE, 50, 90);
    const p2 = geodesicDestination(p1, 75, 0);
    const line = geodesicLineLength([UMAYYAD_SQUARE, p1, p2]);
    expect(line.totalMeters).toBeCloseTo(125, 4);
    expect(line.segments).toHaveLength(2);

    const plot100x100 = buildCogoRectangle(UMAYYAD_SQUARE, 100, 100);
    const polyMetrics = geodesicGeometryMetrics({ type: "Polygon", coordinates: [plot100x100] });
    expect(polyMetrics.areaSqM).toBeCloseTo(10_000, 0);
    expect(polyMetrics.dunums).toBeCloseTo(10, 3);
    expect(polyMetrics.hectares).toBeCloseTo(1, 4);
    expect(polyMetrics.lengthMeters).toBe(0);

    const multiPolyMetrics = geodesicGeometryMetrics({
      type: "MultiPolygon",
      coordinates: [[plot100x100], [plot100x100]],
    });
    expect(multiPolyMetrics.areaSqM).toBeCloseTo(20_000, 0);
    expect(multiPolyMetrics.dunums).toBeCloseTo(20, 3);

    const multiLineMetrics = geodesicGeometryMetrics({
      type: "MultiLineString",
      coordinates: [
        [UMAYYAD_SQUARE, p1],
        [p1, p2],
      ],
    });
    expect(multiLineMetrics.lengthMeters).toBeCloseTo(125, 4);
    expect(multiLineMetrics.areaSqM).toBe(0);

    const pointMetrics = geodesicGeometryMetrics({ type: "Point", coordinates: UMAYYAD_SQUARE });
    expect(pointMetrics).toEqual({
      areaSqM: 0,
      perimeterMeters: 0,
      lengthMeters: 0,
      dunums: 0,
      hectares: 0,
    });
  });
});

describe("MapLibre 512 px scale lock conversions", () => {
  it("round-trips scale denominators 1:250 through 1:50,000 at Damascus latitude", () => {
    const lat = UMAYYAD_SQUARE[1];
    const denominators = [250, 500, 1000, 2500, 5000, 10000, 50000];

    let prevZoom = Infinity;
    for (const denom of denominators) {
      const zoom = zoomForScaleRatio(lat, denom);
      expect(zoom).toBeLessThan(prevZoom);
      prevZoom = zoom;

      const back = scaleRatioAt(lat, zoom);
      expect(back).toBeCloseTo(denom, 6);
    }

    // Verify custom DPI support
    const zoom144 = zoomForScaleRatio(lat, 1000, 144);
    expect(scaleRatioAt(lat, zoom144, 144)).toBeCloseTo(1000, 6);
  });

  it("rejects invalid scale lock arguments", () => {
    expect(() => zoomForScaleRatio(33.5, 0)).toThrow(RangeError);
    expect(() => zoomForScaleRatio(33.5, -500)).toThrow(RangeError);
    expect(() => scaleRatioAt(90, 15)).toThrow(RangeError);
    expect(() => scaleRatioAt(33.5, 15, 0)).toThrow(RangeError);
  });
});

describe("Type compatibility with existing CRS codes", () => {
  it("exposes all four official EPSG codes", () => {
    const expected: SupportedCrs[] = ["EPSG:4326", "EPSG:32637", "EPSG:22780", "EPSG:22770"];
    expect([...SUPPORTED_CRS]).toEqual(expected);
  });
});
