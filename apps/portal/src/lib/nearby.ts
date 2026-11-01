import { useEffect, useState } from "react";

/** The place kinds the listing page names, from the businesses file in `/data`. */
export const NEARBY_KINDS = [
  "hospital",
  "school",
  "university",
  "mosque",
  "pharmacy",
  "bank",
] as const;
export type NearbyKind = (typeof NEARBY_KINDS)[number];
export type Place = { kind: NearbyKind; name: string; nameEn: string | null; distanceM: number };

type PlaceFeature = {
  geometry: { type: string; coordinates: unknown } | null;
  properties: Record<string, unknown> | null;
};

/** Straight-line distance in metres (haversine). */
export function distanceM([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}

/** The nearest place of each kind, then the closest `count` of those. */
export function nearestPlaces(
  features: PlaceFeature[],
  from: [number, number],
  count = 3,
): Place[] {
  const best = new Map<NearbyKind, Place>();
  for (const feature of features) {
    const kind = feature.properties?.kind as NearbyKind;
    const name = feature.properties?.name;
    if (!NEARBY_KINDS.includes(kind) || typeof name !== "string") continue;
    if (feature.geometry?.type !== "Point") continue;
    const place: Place = {
      kind,
      name,
      nameEn:
        typeof feature.properties?.["name:en"] === "string"
          ? (feature.properties["name:en"] as string)
          : null,
      distanceM: distanceM(from, feature.geometry.coordinates as [number, number]),
    };
    const known = best.get(kind);
    if (!known || place.distanceM < known.distanceM) best.set(kind, place);
  }
  return [...best.values()].sort((a, b) => a.distanceM - b.distanceM).slice(0, count);
}

let places: Promise<PlaceFeature[]> | undefined;
/** The businesses file, read once per visit (about 270 KB). */
function loadPlaces(): Promise<PlaceFeature[]> {
  places ??= fetch("/data/businesses.geojson")
    .then((res) => (res.ok ? res.json() : { features: [] }))
    .then((data: { features?: PlaceFeature[] }) => data.features ?? [])
    .catch(() => {
      places = undefined;
      return [];
    });
  return places;
}

export function useNearby(from: [number, number]): Place[] | null {
  const [found, setFound] = useState<Place[] | null>(null);
  const [lon, lat] = from;
  useEffect(() => {
    let live = true;
    void loadPlaces().then((features) => live && setFound(nearestPlaces(features, [lon, lat])));
    return () => {
      live = false;
    };
  }, [lon, lat]);
  return found;
}
