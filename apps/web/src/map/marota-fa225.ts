import type { MapFeature } from "@damascus/shared";
import { clipOrErasePolygon } from "./geo-ops";

// Display extent traced at the visible southern edge of the unpaved corridor
// in Esri/Vantor imagery from 2025-05-31. It spans the north side of FA225
// (DWG 2D5CD7) and applies only to fill. It has no surveyed right-of-way status.
const streetCorridor: GeoJSON.Polygon = {
  type: "Polygon",
  coordinates: [
    [
      [36.263329089, 33.498512207],
      [36.266722083, 33.498512207],
      [36.266722083, 33.498301957],
      [36.266212463, 33.498281827],
      [36.26578331, 33.498277354],
      [36.265380979, 33.498248277],
      [36.264978647, 33.498237093],
      [36.264549494, 33.498228146],
      [36.264227629, 33.498205779],
      [36.263825297, 33.498181175],
      [36.263329089, 33.498161045],
      [36.263329089, 33.498512207],
    ],
  ],
};

/** Called for registered Marota planning parcels in the map renderer. */
export function getFa225DisplayFill(
  feature: MapFeature,
): GeoJSON.Polygon | GeoJSON.MultiPolygon | null {
  const { geometry, properties } = feature;
  if (properties["مرجع CAD"] !== "2D5CD7" || properties["رقم المقسم"] !== "FA225") return null;
  if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") return null;
  return clipOrErasePolygon(geometry, streetCorridor, "erase");
}
