import { describe, expect, it } from "vitest";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import type { MapFeature } from "@damascus/shared";
import { getFa225Plan } from "./marota-fa225";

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

describe("getFa225Plan", () => {
  it("uses the stepped DWG footprint and keeps the mapped street outside it", () => {
    const plan = getFa225Plan(
      makeFeature({
        "مرجع CAD": "2D5CD7",
        "رقم المقسم": "FA225",
      }),
    );
    expect(plan).not.toBeNull();
    const footprint = plan!.footprint;
    expect(footprint.coordinates[0]).toHaveLength(21);
    expect(plan!.divisions.coordinates).toHaveLength(2);
    expect(plan!.hatch.coordinates.length).toBeGreaterThan(40);
    expect(plan!.landscape.coordinates).toHaveLength(12);
    expect(booleanPointInPolygon([36.2636, 33.498288], footprint)).toBe(false);
    expect(booleanPointInPolygon([36.26512, 33.498309], footprint)).toBe(false);
    expect(booleanPointInPolygon([36.2664, 33.498356], footprint)).toBe(false);
    expect(booleanPointInPolygon(plan!.label, footprint)).toBe(true);
  });

  it("matches when FA225 is identified via name as well as رقم المقسم", () => {
    const plan = getFa225Plan(
      makeFeature({
        "مرجع CAD": "2D5CD7",
        name: "FA225",
      }),
    );
    expect(plan).not.toBeNull();
  });

  it("returns null for non-FA225 features", () => {
    expect(getFa225Plan(makeFeature({ "مرجع CAD": "139205", "رقم المقسم": "M76" }))).toBeNull();
  });
});
