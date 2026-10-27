/**
 * What a click on the basemap hit: the most useful feature under the pointer, described for
 * the identify card. Named places and points of interest come first, then buildings, roads
 * and finally land use and land cover.
 */
export type Hit = {
  source: string;
  sourceLayer?: string;
  properties: Record<string, unknown>;
};
export type IdentifySource = "osm" | "ai" | "geonames" | "ocha" | "worldcover" | "overture";
export type Identified = {
  name?: string;
  /**
   * Keys under `identify.kinds`, most specific first (an OpenStreetMap subclass, then its
   * class); the first with a translation is shown.
   */
  kinds: string[];
  /** Road number such as M5, when the road has one. */
  ref?: string;
  source: IdentifySource;
};

const named = new Set([
  "poi",
  "place",
  "housenumber",
  "transportation_name",
  "water_name",
  "aerodrome_label",
  "mountain_peak",
]);
const surfaces = new Set(["water", "waterway", "park", "landuse", "landcover", "aeroway"]);
// ESA WorldCover classes.
const worldcover: Record<number, string> = {
  10: "trees",
  20: "shrubland",
  30: "grassland",
  40: "cropland",
  50: "built_up",
  60: "bare",
  70: "snow",
  80: "water",
  90: "wetland",
};

function rank(hit: Hit) {
  if (hit.source === "gazetteer" || hit.source === "admin-labels" || hit.source === "businesses")
    return 0;
  if (hit.source === "openmaptiles" && hit.sourceLayer) {
    if (named.has(hit.sourceLayer)) return 0;
    if (hit.sourceLayer === "building") return 1;
    if (hit.sourceLayer === "transportation") return 2;
    if (surfaces.has(hit.sourceLayer)) return 3;
  }
  if (hit.source === "landcover-baseline") return 4;
  return null;
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** The name in the interface language, falling back to the local name and then the other. */
export function localName(properties: Record<string, unknown>, language: string) {
  return (
    text(properties[`name:${language}`]) ??
    text(properties.name) ??
    text(properties["name:ar"]) ??
    text(properties["name:en"])
  );
}

export function identify(hits: Hit[], language: string): Identified | null {
  let best: Hit | undefined;
  let bestRank = Infinity;
  // Hits come top-most first; a later hit wins only with a better rank.
  for (const hit of hits) {
    const value = rank(hit);
    if (value !== null && value < bestRank) [best, bestRank] = [hit, value];
  }
  if (!best) return null;
  const p = best.properties;
  if (best.source === "gazetteer")
    return { name: localName(p, language), kinds: [String(p.kind ?? "area")], source: "geonames" };
  if (best.source === "admin-labels")
    return { name: localName(p, language), kinds: [String(p.level ?? "area")], source: "ocha" };
  if (best.source === "businesses")
    return { name: localName(p, language), kinds: [String(p.kind)], source: "overture" };
  if (best.source === "landcover-baseline")
    return { kinds: [worldcover[Number(p.class)] ?? "land"], source: "worldcover" };
  const layer = best.sourceLayer!;
  if (layer === "housenumber")
    return { name: text(p.housenumber), kinds: ["housenumber"], source: "osm" };
  if (layer === "building")
    return { kinds: ["building"], source: p.source === "microsoft" ? "ai" : "osm" };
  const kinds =
    layer === "aerodrome_label"
      ? ["aerodrome"]
      : [text(p.subclass), text(p.class), layer].filter(
          (kind, index, all): kind is string => !!kind && all.indexOf(kind) === index,
        );
  return {
    name: localName(p, language),
    kinds,
    ...(text(p.ref) && { ref: text(p.ref) }),
    source: "osm",
  };
}
