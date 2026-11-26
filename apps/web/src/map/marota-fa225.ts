import type { MapFeature } from "@damascus/shared";
import { clipOrErasePolygon } from "./geo-ops";

// Display corridor north of FA225 (DWG 2D5CD7). The south edge extends nearby
// DWG curb linework (1CC1F4, Y ≈ -74023) across the gap and is consistent with
// the unpaved corridor in 2025-05-31 imagery. Use the Plan 101 registration.
// The saved parcel keeps the original CAD geometry for editing and measurements.
const northRoadCorridor: GeoJSON.Polygon = {
  type: "Polygon",
  coordinates: [
    [
      [36.263172435, 33.498218589],
      [36.266829836, 33.498304568],
      [36.266819882, 33.498601977],
      [36.263162468, 33.498515998],
      [36.263172435, 33.498218589],
    ],
  ],
};

/** Returns FA225's display geometry clear of the street, or null for other features. */
export function getFa225DisplayGeometry(
  feature: Pick<MapFeature, "geometry" | "properties">,
): GeoJSON.Polygon | GeoJSON.MultiPolygon | null {
  const { geometry, properties } = feature;
  if (
    properties["مرجع CAD"] !== "2D5CD7" ||
    (properties["رقم المقسم"] !== "FA225" && properties["name"] !== "FA225")
  ) {
    return null;
  }
  if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") return null;
  return clipOrErasePolygon(geometry, northRoadCorridor, "erase");
}
