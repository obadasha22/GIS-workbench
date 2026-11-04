// Build the place-search index (apps/web/public/data/search-index.json) from committed files
// only: the COD-AB boundaries and labels, the GeoNames names, the OSM names in the basemap
// archive and the Overture places extract. It downloads nothing, so the basemap refresh can
// rebuild it with new tiles.
// Usage: node scripts/basemap/build-search.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { FACILITY_KINDS, PLACE_KINDS } from "../../packages/shared/src/search.ts";
import { bbox, dataDir, hashFile, log, root } from "./lib.mjs";
import { extract } from "./overture-places.mjs";
import { interiorPoint } from "./places.mjs";
import { writePlacesIndex } from "./places-index.mjs";
import { geonamesKind, mergePlaces, osmPlaces, unglue, withoutAreaPages } from "./search-index.mjs";
import { archive, eachTile } from "./tiles.mjs";

const readJson = (name) => JSON.parse(readFileSync(join(dataDir, name), "utf8"));
const region = readJson("damascus-rif-union.geojson").features[0];
const adm1 = readJson("damascus-rif-adm1.geojson").features;
const adm2 = readJson("damascus-rif-adm2.geojson").features;
const adm3 = readJson("damascus-rif-adm3.geojson").features;
const neighbourhoods = readJson("damascus-rif-neighbourhoods.geojson").features;
const labels = readJson("damascus-rif-admin-labels.geojson").features;
const gazetteer = readJson("geonames-places.geojson").features;
const DAMASCUS = "SY01";

// Context lines ("ناحية التل، منطقة التل") are stored once and referenced by index.
const contexts = [];
const contextIds = new Map();
function context(ar, en) {
  const key = `${ar}\n${en}`;
  if (!contextIds.has(key)) {
    contextIds.set(key, contexts.length);
    contexts.push({ ar, en });
  }
  return contextIds.get(key);
}
const governorate = Object.fromEntries(
  adm1.map(({ properties: p }) => [p.adm1_pcode, { ar: p.adm1_name1, en: p.adm1_name }]),
);
// District and sub-district names with their unit term, as the map labels them.
const labelled = new Map(labels.map(({ properties: p }) => [p.pcode, p]));
const unitName = (pcode) => {
  const label = labelled.get(pcode);
  if (!label) throw new Error(`no admin label for ${pcode}`);
  return { ar: label["name:ar"], en: label["name:en"] };
};
const withBox = (features) =>
  features.map((feature) => ({ feature, box: bbox([feature.geometry]) }));
const containing = (areas, [x, y]) =>
  areas.find(
    ({ feature, box }) =>
      x >= box[0] &&
      x <= box[2] &&
      y >= box[1] &&
      y <= box[3] &&
      booleanPointInPolygon([x, y], feature),
  )?.feature;
const subdistrictAreas = withBox(adm3);
const neighbourhoodAreas = withBox(neighbourhoods);

/** "Neighbourhood, Damascus" in the city; "Sub-district, District" in Rif Dimashq. */
function contextAt(point) {
  const area = containing(subdistrictAreas, point);
  if (!area) return undefined;
  const { pcode, adm1_pcode: adm1Code, adm2_pcode: adm2Code } = area.properties;
  if (adm1Code === DAMASCUS) {
    const city = governorate[DAMASCUS];
    const quarter = containing(neighbourhoodAreas, point)?.properties;
    return quarter
      ? context(`${quarter["name:ar"]}، ${city.ar}`, `${quarter["name:en"]}, ${city.en}`)
      : context(city.ar, city.en);
  }
  const sub = unitName(pcode);
  const district = unitName(adm2Code);
  return context(`${sub.ar}، ${district.ar}`, `${sub.en}, ${district.en}`);
}

const labelPoints = new Map(labels.map((f) => [f.properties.pcode, f.geometry.coordinates]));
const pointOf = (pcode) => labelPoints.get(pcode);

// Administrative units, framed by their outline. Damascus is a single district and
// sub-district identical to the governorate, so only the governorate represents it.
const units = [
  ...adm1.map(({ properties: p, geometry }) => ({
    kind: "governorate",
    ar: p.adm1_name1,
    en: p.adm1_name,
    point: [p.center_lon, p.center_lat],
    bbox: bbox([geometry]),
    pcode: p.adm1_pcode,
    source: "ocha",
  })),
  ...adm2
    .filter((f) => f.properties.adm1_pcode !== DAMASCUS)
    .map(({ properties: p, geometry }) => ({
      kind: "district",
      ...unitName(p.pcode),
      point: pointOf(p.pcode),
      bbox: bbox([geometry]),
      pcode: p.pcode,
      context: context(governorate[p.adm1_pcode].ar, governorate[p.adm1_pcode].en),
      source: "ocha",
    })),
  ...adm3
    .filter((f) => f.properties.adm1_pcode !== DAMASCUS)
    .map(({ properties: p, geometry }) => {
      const district = unitName(p.adm2_pcode);
      return {
        kind: "subdistrict",
        ...unitName(p.pcode),
        point: pointOf(p.pcode),
        bbox: bbox([geometry]),
        pcode: p.pcode,
        context: context(district.ar, district.en),
        source: "ocha",
      };
    }),
];
// OCHA neighbourhoods keep their plain names; OSM labels a few of them instead of the map.
const quarters = neighbourhoods.map(({ properties: p, geometry }) => {
  const city = governorate[p.adm1_pcode];
  return {
    kind: "neighbourhood",
    ar: p["name:ar"],
    en: p["name:en"],
    point: pointOf(p.pcode) ?? interiorPoint(geometry),
    bbox: bbox([geometry]),
    pcode: p.pcode,
    context: context(city.ar, city.en),
    source: "ocha",
  };
});

// OSM: every searchable feature at z14, once per layer and id, inside the region.
const osm = new Map();
await eachTile(archive, (z, x, y, data) => {
  if (z !== 14) return;
  for (const place of osmPlaces(new Uint8Array(data), z, x, y))
    if (!osm.has(place.key) && booleanPointInPolygon(place.point, region))
      osm.set(place.key, place);
});
log(`${osm.size} searchable OSM features at z14`);

const geonames = gazetteer.map(({ properties: p, geometry }) => ({
  kind: geonamesKind(p.kind, p.code),
  ar: p["name:ar"],
  en: p["name:en"],
  point: geometry.coordinates,
  source: "geonames",
  id: p.id,
}));
const unknown = geonames.filter((place) => !place.kind);
if (unknown.length) throw new Error(`unmapped GeoNames codes: ${unknown.map((p) => p.id)}`);

// Businesses and facilities from Overture, after everything else, so OSM always wins.
const listings = JSON.parse(readFileSync(extract, "utf8")).places.map((p) => ({
  kind: p.kind,
  ar: p.ar,
  en: p.en,
  point: p.point,
  source: "overture",
  id: p.id,
}));
const overture = withoutAreaPages(listings, [...units, ...quarters, ...osm.values(), ...geonames]);
log(`${listings.length - overture.length} Overture pages named after a nearby place dropped`);

// Priority: the map's own names (OSM places and landmarks) before the gazetteer, and
// facilities last, so a hospital named after its town never stands in for the town.
const rank = (place) =>
  place.source === "ocha"
    ? 0
    : place.source === "geonames"
      ? 2
      : place.source === "overture"
        ? 4
        : FACILITY_KINDS.has(place.kind)
          ? 3
          : 1;
const order = (a, b) =>
  rank(a) - rank(b) ||
  PLACE_KINDS.indexOf(a.kind) - PLACE_KINDS.indexOf(b.kind) ||
  String(a.key ?? a.id ?? a.pcode).localeCompare(String(b.key ?? b.id ?? b.pcode));
const candidates = [...units, ...quarters, ...osm.values(), ...geonames, ...overture]
  .map(unglue)
  .sort(order);
for (const place of candidates)
  if (place.kind !== "governorate") place.context ??= contextAt(place.point);

const { kept, merged } = mergePlaces(candidates);
const count = (key, values) =>
  Object.fromEntries(values.map((value) => [value, kept.filter((p) => p[key] === value).length]));
const output = join(dataDir, "search-index.json");
const index = {
  version: 1,
  notice:
    "Place names for search and orientation. GeoNames points are gazetteer positions, not surveyed; OCHA boundaries are humanitarian, not legal; Overture business listings may be out of date.",
  generatedBy: "scripts/basemap/build-search.mjs",
  osmArchiveSha256: await hashFile(archive),
  overtureExtractSha256: await hashFile(extract),
  counts: {
    places: kept.length,
    merged,
    bySource: count("s", ["ocha", "osm", "geonames", "overture"]),
    byKind: count("k", PLACE_KINDS),
  },
  contexts,
  places: kept,
};
writeFileSync(output, `${JSON.stringify(index)}\n`);
log(`${kept.length} places (${merged} duplicates merged) -> ${relative(root, output)}`);
writePlacesIndex(index);

// Overture places that no OCHA, OSM or GeoNames entry already names, for the map's business
// layers (addBusinesses in style-quality.mjs). On the map a wrong position is worse than a
// missing pin: pages without an address sit on a shared city point (one Damascus point holds
// about 200), and low-confidence entries are often in the wrong category. Search keeps them.
const MAP_MIN_CONFIDENCE = 0.7;
const extracted = JSON.parse(readFileSync(extract, "utf8")).places;
const placeKey = ({ point, ar, en }) => `${point}|${ar ?? ""}|${en ?? ""}`;
const confidence = new Map(extracted.map((place) => [placeKey(place), place.confidence]));
const sharing = new Map();
for (const { point } of extracted) sharing.set(`${point}`, (sharing.get(`${point}`) ?? 0) + 1);
const businesses = kept.filter(
  (place) =>
    place.s === "overture" &&
    (sharing.get(`${place.p}`) ?? 0) < 3 &&
    (confidence.get(placeKey({ point: place.p, ar: place.ar, en: place.en })) ?? 0) >=
      MAP_MIN_CONFIDENCE,
);
const businessesOutput = join(dataDir, "businesses.geojson");
writeFileSync(
  businessesOutput,
  `${JSON.stringify({
    type: "FeatureCollection",
    features: businesses.map((place) => ({
      type: "Feature",
      properties: {
        kind: place.k,
        ...(place.ar && { "name:ar": place.ar }),
        ...(place.en && { "name:en": place.en }),
        name: place.ar ?? place.en,
      },
      geometry: { type: "Point", coordinates: place.p },
    })),
  })}\n`,
);
log(`${businesses.length} businesses -> ${relative(root, businessesOutput)}`);
