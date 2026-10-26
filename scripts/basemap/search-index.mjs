// Searchable places for the map's place search: OCHA units, OpenStreetMap places, landmarks,
// facilities and businesses from the committed basemap, the committed GeoNames names and the
// committed Overture places extract. Pure helpers here; build-search.mjs writes the index.
import { VectorTile } from "@mapbox/vector-tile";
import { gunzipSync } from "fflate";
import { PbfReader } from "pbf";
import {
  BUSINESS_KINDS,
  FACILITY_KINDS,
  foldName,
  PLACE_KINDS,
  prepareName,
} from "../../packages/shared/src/search.ts";
import { distanceMetres } from "./places.mjs";

const ARABIC = /[؀-ۿ]/;
// OSM place classes; states and countries are left to COD-AB.
const PLACE = {
  city: "city",
  town: "town",
  village: "village",
  hamlet: "hamlet",
  isolated_dwelling: "hamlet",
  suburb: "neighbourhood",
  quarter: "neighbourhood",
  neighbourhood: "neighbourhood",
};
// OpenMapTiles poi class (and subclass, "*" for any other) -> kind. Stops, ATMs, parking,
// dormitories and the like stay out.
const POI = {
  hospital: { hospital: "hospital", clinic: "clinic" },
  doctors: "clinic",
  dentist: "clinic",
  pharmacy: "pharmacy",
  school: { school: "school" },
  college: "university",
  place_of_worship: { muslim: "mosque", christian: "church", "": "worship" },
  office: {
    government: "government",
    diplomatic: "government",
    ngo: "organization",
    association: "organization",
    political_party: "organization",
    financial: "bank",
    educational_institution: null,
    "*": "business",
  },
  town_hall: "government",
  police: "police",
  castle: "heritage",
  monument: "heritage",
  museum: "museum",
  park: { park: "park" },
  cemetery: "cemetery",
  bus: { bus_station: "station" },
  railway: { station: "station" },
  restaurant: "restaurant",
  fast_food: "restaurant",
  cafe: "cafe",
  ice_cream: "cafe",
  beer: "cafe",
  bar: { nightclub: "entertainment", "*": "cafe" },
  lodging: { dormitory: null, alpine_hut: null, "*": "hotel" },
  bank: "bank",
  fuel: "fuel",
  grocery: "shop",
  bakery: "shop",
  butcher: "shop",
  clothing_store: "shop",
  alcohol_shop: "shop",
  shop: { travel_agency: "business", copyshop: "business", beauty: "business", "*": "shop" },
  car: { car_repair: "business", "*": "shop" },
  hairdresser: "business",
  laundry: "business",
  veterinary: "business",
  sports_centre: "sport",
  stadium: "sport",
  swimming_pool: "sport",
  pitch: "sport",
  cinema: "entertainment",
  theatre: "entertainment",
  art_gallery: "entertainment",
  zoo: "entertainment",
  theme_park: "entertainment",
  water_park: "entertainment",
};
// GeoNames codes -> kinds; the label build already sorted rows into its seven kinds.
const GEONAMES_CODE = {
  "P.PPLA3": "town",
  "H.SPNG": "spring",
  "H.SPNGS": "spring",
  "H.WLL": "well",
  "H.WLLS": "well",
  "H.WTRH": "well",
  "H.WAD": "valley",
  "H.WADS": "valley",
  "H.WADX": "valley",
  "T.VAL": "valley",
  "T.GRGE": "valley",
};
const MOUNTAIN = new Set(["MT", "MTS", "HLL", "HLLS", "PK", "PKS", "RDGE", "SPUR", "CONE", "BUTE"]);
const GEONAMES_KIND = {
  neighbourhood: "neighbourhood",
  locality: "village",
  water: "water",
  area: "area",
  heritage: "heritage",
  farm: "farm",
};

export function geonamesKind(kind, code) {
  if (GEONAMES_CODE[code]) return GEONAMES_CODE[code];
  if (kind === "terrain") return MOUNTAIN.has(code.slice(2)) ? "mountain" : "terrain";
  return GEONAMES_KIND[kind] ?? null;
}

export function osmKind(layer, properties) {
  const { class: type, subclass = "" } = properties;
  if (layer === "place") return PLACE[type] ?? null;
  if (layer === "mountain_peak") return "mountain";
  if (layer === "water_name" || layer === "waterway") return "water";
  if (layer === "aerodrome_label") return "airport";
  if (layer !== "poi") return null;
  const rule = POI[type];
  if (typeof rule === "string" || !rule) return rule ?? null;
  return Object.hasOwn(rule, subclass) ? rule[subclass] : (rule["*"] ?? null);
}

/** A usable spelling: at least two letters and not one letter repeated (OSM has "ggggg"). */
function usable(name) {
  const compact = foldName(String(name ?? "")).replace(/[^\p{L}]/gu, "");
  return compact.length >= 2 && !/^(.)\1+$/u.test(compact) ? String(name).trim() : undefined;
}

const GLUE = /(?<=[؀-ۿ])(?=[A-Za-z])|(?<=[A-Za-z])(?=[؀-ۿ])/;
const LATIN = /[A-Za-z]/;

/**
 * Some OSM and Overture names glue an Arabic and a Latin name with no space ("مشفى القطيفة
 * الوطنيQatif National Hospital"), which hides their twin from the merge and reads badly.
 * Two glued runs become the Arabic and English names (a stray letter is dropped); a name with
 * more runs only gets a space at each seam.
 */
export function unglue(place) {
  const result = { ...place };
  for (const field of ["ar", "en"]) {
    const name = place[field];
    if (!name || !GLUE.test(name)) continue;
    const runs = name.split(new RegExp(GLUE, "g")).map((run) => run.trim());
    const ar = runs.find((run) => ARABIC.test(run) && !LATIN.test(run));
    const en = runs.find((run) => LATIN.test(run) && !ARABIC.test(run));
    if (runs.length === 2 && ar && en) {
      result.ar = usable(ar) ?? (field === "ar" ? undefined : place.ar);
      result.en = (field === "en" ? undefined : place.en) ?? usable(en);
    } else result[field] = runs.join(" ");
  }
  return result;
}

/**
 * Arabic and English names of an OSM feature. Without name:ar or name:en, `name` counts only
 * in its own script: OpenMapTiles copies it into name_en, and name:latin is a machine
 * transliteration nobody types.
 */
export function osmNamesOf(properties) {
  const { name } = properties;
  const local = typeof name === "string" ? name : undefined;
  const ar =
    usable(properties["name:ar"]) ?? (ARABIC.test(local ?? "") ? usable(local) : undefined);
  const en =
    usable(properties["name:en"]) ?? (local && !ARABIC.test(local) ? usable(local) : undefined);
  return ar || en ? { ar, en } : null;
}

const LAYERS = ["place", "mountain_peak", "water_name", "waterway", "aerodrome_label", "poi"];

function middlePoint(geometry) {
  if (geometry.type === "Point") return geometry.coordinates;
  if (geometry.type === "MultiPoint") return geometry.coordinates[0];
  const lines =
    geometry.type === "LineString"
      ? [geometry.coordinates]
      : geometry.type === "MultiLineString" || geometry.type === "Polygon"
        ? geometry.coordinates
        : geometry.coordinates.flat();
  const line = lines.reduce((a, b) => (b.length > a.length ? b : a));
  return line[Math.floor(line.length / 2)];
}

/** Searchable OSM features of one tile, keyed by layer and OSM id across tile buffers. */
export function osmPlaces(bytes, z, x, y) {
  const data = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  const tile = new VectorTile(new PbfReader(data));
  const found = [];
  for (const layerName of LAYERS) {
    const layer = tile.layers[layerName];
    for (let i = 0; layer && i < layer.length; i++) {
      const feature = layer.feature(i);
      const kind = osmKind(layerName, feature.properties);
      const names = kind && osmNamesOf(feature.properties);
      if (!names) continue;
      const point = middlePoint(feature.toGeoJSON(x, y, z).geometry);
      // Rivers are split across tiles under one id; one point per name and tile is enough.
      const key =
        layerName === "waterway"
          ? `${layerName}:${names.ar ?? names.en}`
          : `${layerName}:${feature.id ?? `${point}`}`;
      found.push({ key, kind, ...names, point, source: "osm" });
    }
  }
  return found;
}

const SETTLEMENT = new Set(["city", "town", "village", "hamlet", "neighbourhood"]);
const NATURE = new Set(["mountain", "valley", "terrain", "water", "spring", "well"]);
const LAND = new Set(["area", "farm"]);
const HERITAGE = new Set(["heritage", "museum"]);
const UNITS = new Set(["governorate", "district", "subdistrict"]);

function group(kind) {
  for (const [name, kinds] of [
    ["settlement", SETTLEMENT],
    ["nature", NATURE],
    ["land", LAND],
    ["heritage", HERITAGE],
    ["business", BUSINESS_KINDS],
  ])
    if (kinds.has(kind)) return name;
  return kind;
}
// Two same-named entries closer than this (metres) are one place. Settlement points differ
// most between sources; buildings are small, and a business moves between pages and maps.
const RADIUS = { settlement: 2500, nature: 2000, land: 1000, heritage: 500, business: 250 };

// Words a business name may carry or leave out, in folded form: "مطعم المير" is "المير", and
// "Four Seasons Hotel Damascus" is "Four Seasons Hotel".
const BUSINESS_WORDS = new Set([
  ...["مطعم", "مطاعم", "مقهي", "كافيه", "كافي", "صيدليه", "فندق", "مصرف", "بنك", "شركه"],
  ...["مؤسسه", "محل", "محلات", "مركز", "عياده", "سوبرماركت", "مول", "معرض", "مكتب"],
  ...["restaurant", "cafe", "coffee", "pharmacy", "hotel", "bank", "company", "co", "shop"],
  ...["store", "center", "centre", "clinic", "market", "supermarket", "mall", "office"],
  ...["دمشق", "بدمشق", "سوريا", "سوريه", "damascus", "syria"],
]);

/**
 * Match keys as search sees names (so مشفى and مستشفى meet), plus for Arabic a consonant
 * skeleton of at least three letters for spelling variants. Latin skeletons are too loose to
 * merge places on (Zahreh and Zohour are neighbours), but a facility's Latin skeleton is kept
 * by kind, for the few hundred metres facilities merge over: Umayyad and Omayyad Mosque. A
 * business also gets its name without generic words, keyed by kind so that "مطعم الشام" never
 * meets "صيدلية الشام".
 */
function searchKeys(names, kind) {
  const keys = new Set();
  for (const name of names) {
    if (!name) continue;
    const { tokens, compact, skeletons } = prepareName(name);
    if (!compact) continue;
    keys.add(compact);
    const skeleton = skeletons.join(" ");
    if (ARABIC.test(compact)) {
      if (skeletons.join("").length >= 3) keys.add(`~${skeleton}`);
    } else if (FACILITY_KINDS.has(kind) && skeletons.join("").length >= 4)
      keys.add(`${kind}~${skeleton}`);
    if (!BUSINESS_KINDS.has(kind)) continue;
    const bare = tokens.filter((token) => !BUSINESS_WORDS.has(token)).join("");
    if (bare.length >= 3) keys.add(`${kind}:${bare}`);
  }
  return keys;
}

/** Mutable point grid of 0.02 degree cells; a cell is at least 1.8 km wide at these latitudes. */
function pointGrid() {
  const cell = 0.02;
  const cells = new Map();
  const key = (lon, lat) => `${Math.floor(lon / cell)}:${Math.floor(lat / cell)}`;
  return {
    add(entry) {
      const k = key(...entry.point);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(entry);
    },
    near([lon, lat], radius) {
      const reach = Math.ceil(radius / 1800);
      const [cx, cy] = [Math.floor(lon / cell), Math.floor(lat / cell)];
      const found = [];
      for (let dx = -reach; dx <= reach; dx++)
        for (let dy = -reach; dy <= reach; dy++)
          for (const entry of cells.get(`${cx + dx}:${cy + dy}`) ?? [])
            if (distanceMetres([lon, lat], entry.point) <= radius) found.push(entry);
      return found;
    },
  };
}

/**
 * Overture listings named only after a settlement or area within `radius` metres ("باب توما",
 * "Sergaya"): pages about the place, not businesses in it. Returns the others.
 */
export function withoutAreaPages(listings, places, radius = 5000) {
  const grid = pointGrid();
  for (const place of places)
    if (SETTLEMENT.has(place.kind) || UNITS.has(place.kind) || LAND.has(place.kind))
      grid.add({
        point: place.point,
        keys: searchKeys([place.ar, place.en, ...(place.alt ?? [])]),
      });
  return listings.filter((listing) => {
    const names = [listing.ar, listing.en].filter(Boolean).map((name) => prepareName(name).compact);
    return !grid.near(listing.point, radius).some((entry) => names.some((n) => entry.keys.has(n)));
  });
}

/**
 * Merge candidates in priority order: a later candidate that shares a name with a kept one
 * of the same group nearby only adds its spellings (missing language, alternate names).
 * Administrative units never merge: "منطقة دوما" is not the town of Douma. Other OCHA areas
 * (neighbourhoods) absorb same-named points but never each other.
 */
export function mergePlaces(candidates) {
  const kept = [];
  const grid = pointGrid();
  let merged = 0;
  for (const candidate of candidates) {
    if (!PLACE_KINDS.includes(candidate.kind)) throw new Error(`unknown kind ${candidate.kind}`);
    const keys = searchKeys([candidate.ar, candidate.en, ...(candidate.alt ?? [])], candidate.kind);
    const unit = UNITS.has(candidate.kind);
    const twin =
      !unit &&
      !candidate.pcode &&
      grid
        .near(candidate.point, RADIUS[group(candidate.kind)] ?? 300)
        .find(
          (entry) =>
            group(entry.place.kind) === group(candidate.kind) &&
            [...keys].some((key) => entry.keys.has(key)),
        );
    if (twin) {
      absorb(twin.place, candidate);
      for (const key of keys) twin.keys.add(key);
      merged++;
      continue;
    }
    const place = { ...candidate, alt: [...(candidate.alt ?? [])] };
    kept.push(place);
    if (!unit) grid.add({ point: place.point, keys, place });
  }
  return { kept: kept.map(finish), merged };
}

function absorb(place, other) {
  for (const language of ["ar", "en"])
    if (!place[language] && other[language]) place[language] = other[language];
  const seen = new Set([place.ar, place.en, ...place.alt].filter(Boolean).map(foldName));
  for (const name of [other.ar, other.en, ...(other.alt ?? [])])
    if (name && !seen.has(foldName(name)) && place.alt.length < 4) {
      place.alt.push(name);
      seen.add(foldName(name));
    }
}

const round = (n) => Math.round(n * 1e5) / 1e5;

/** The compact JSON shape the web app reads (see apps/web/src/map/place-search.ts). */
function finish(place) {
  return {
    k: place.kind,
    ...(place.ar && { ar: place.ar }),
    ...(place.en && { en: place.en }),
    ...(place.alt?.length && { alt: place.alt }),
    p: place.point.map(round),
    ...(place.bbox && { b: place.bbox.map(round) }),
    ...(place.pcode && { id: place.pcode }),
    ...(place.context !== undefined && { c: place.context }),
    s: place.source,
  };
}
