import type { Layer, MapFeature, SelectableParcel } from "@damascus/shared";

// Parcel outlines for the agent flow (V4-6) and the review queue.

const layer = (id: string, color: string): Layer => ({
  id,
  name: id,
  color,
  kind: "general",
  published: false,
  version: 1,
  updatedAt: "2026-11-01T00:00:00Z",
});
// Published parcels in the map green, the agent's own outlines in gold.
export const PUBLISHED = layer("00000000-0000-4000-8000-00000000c001", "#1C6B4C");
export const MINE = layer("00000000-0000-4000-8000-00000000c002", "#C8961E");

/** Outlines as map features: the agent's own (`mine`) in gold, the rest in green. */
export function outlineFeatures(
  parcels: Pick<SelectableParcel, "id" | "geometry" | "mine">[],
): MapFeature[] {
  return parcels.flatMap((parcel) => {
    const parts =
      parcel.geometry.type === "Polygon"
        ? [parcel.geometry.coordinates]
        : parcel.geometry.coordinates;
    return parts.map((rings) => ({
      id: parcel.id,
      layerId: parcel.mine ? MINE.id : PUBLISHED.id,
      geometry: { type: "Polygon" as const, coordinates: [rings[0]!] },
      properties: {},
      version: 1,
      updatedAt: "2026-11-01T00:00:00Z",
    }));
  });
}
