import { describe, expect, it } from "vitest";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import type { MapFeature } from "@damascus/shared";
import { getFa225DisplayGeometry } from "./marota-fa225";

const fa225Geometry: Extract<MapFeature["geometry"], { type: "Polygon" }> = {
  type: "Polygon",
  coordinates: [
    [
      [36.263461078, 33.497282994],
      [36.266623621, 33.497357338],
      [36.266587822, 33.498426846],
      [36.263425241, 33.498352499],
      [36.263461078, 33.497282994],
    ],
  ],
};

function makeFeature(
  properties: MapFeature["properties"],
): Pick<MapFeature, "geometry" | "properties"> {
  return { geometry: fa225Geometry, properties };
}

describe("getFa225DisplayGeometry", () => {
  it("trims FA225's north edge cleanly to the DWG south road curb (CAD Y = -74023)", () => {
    const trimmed = getFa225DisplayGeometry(
      makeFeature({
        "مرجع CAD": "2D5CD7",
        "رقم المقسم": "FA225",
      }),
    );
    expect(trimmed).not.toBeNull();
    expect(trimmed!.type).toBe("Polygon");

    const ring = (trimmed as GeoJSON.Polygon).coordinates[0]!;
    // Four straight corners plus closing point.
    expect(ring).toHaveLength(5);

    // The entire east-west road corridor north of the curb is cleared.
    expect(booleanPointInPolygon([36.2636, 33.498288], trimmed!)).toBe(false);
    expect(booleanPointInPolygon([36.26512, 33.498309], trimmed!)).toBe(false);
    expect(booleanPointInPolygon([36.2664, 33.498356], trimmed!)).toBe(false);
    // Just north of the trimmed west edge (where Codex's old cutout drifted south into the parcel).
    expect(booleanPointInPolygon([36.2638, 33.498245], trimmed!)).toBe(false);

    // Points inside FA225 just south of the DWG south curb remain intact across full width.
    expect(booleanPointInPolygon([36.2638, 33.49821], trimmed!)).toBe(true);
    expect(booleanPointInPolygon([36.26512, 33.49823], trimmed!)).toBe(true);
    expect(booleanPointInPolygon([36.2664, 33.49827], trimmed!)).toBe(true);
    expect(booleanPointInPolygon([36.26502, 33.4978], trimmed!)).toBe(true);
  });

  it("matches when FA225 is identified via name as well as رقم المقسم", () => {
    const trimmed = getFa225DisplayGeometry(
      makeFeature({
        "مرجع CAD": "2D5CD7",
        name: "FA225",
      }),
    );
    expect(trimmed).not.toBeNull();
  });

  it("returns null for non-FA225 features", () => {
    expect(
      getFa225DisplayGeometry(makeFeature({ "مرجع CAD": "139205", "رقم المقسم": "M76" })),
    ).toBeNull();
  });
});
