// Businesses and facilities from the Overture Maps places theme (mostly Meta's place pages)
// for the place search. Pure helpers here; build-overture-places.mjs writes the committed
// extract and build-search.mjs merges it after OpenStreetMap, so OSM always wins.
// Only the name, kind, position and confidence are kept: phones, emails, websites and social
// links are dropped, and so is anything not licensed for redistribution without a notice.
import { join } from "node:path";
import { root } from "./lib.mjs";

/** The committed extract: build input for the search index, not served to the app. */
export const extract = join(root, "apps", "web", "basemap", "overture-places.json");

const ARABIC = /[؀-ۿ]/;
const LATIN = /[A-Za-z]/;
// Below this Overture confidence (0-1, the likelihood that the place exists) a listing is
// dropped. Scores are not calibrated across providers; in this region nearly all are Meta's.
export const MIN_CONFIDENCE = 0.5;
// Licences that allow redistribution without carrying a notice file. Foursquare's records
// (Apache-2.0) are left out rather than shipping its NOTICE.
const LICENSES = new Set(["CDLA-Permissive-2.0", "CC0-1.0"]);

// Overture basic_category -> kind. Categories not listed fall back to their top-level group
// (taxonomy.hierarchy[0]) in GROUPS; null drops them. Historic sites, mountains and rivers
// here are copies of gazetteer names that GeoNames already supplies, and mislabelled.
const CATEGORY = {
  restaurant: "restaurant",
  casual_eatery: "restaurant",
  fast_food_restaurant: "restaurant",
  food_truck_stand: "restaurant",
  food_and_drink: "restaurant",
  cafe: "cafe",
  coffee_shop: "cafe",
  lounge: "cafe",
  bar: "cafe",
  smoothie_juice_bar: "cafe",
  non_alcoholic_beverage_venue: "cafe",
  pharmacy_and_drug_store: "pharmacy",
  hospital: "hospital",
  emergency_department: "hospital",
  hotel: "hotel",
  lodging: "hotel",
  resort: "hotel",
  private_lodging: "hotel",
  college_university: "university",
  campus_building: "university",
  library: null,
  research_institute: null,
  bank_or_credit_union: "bank",
  financial_service: "bank",
  farm: "farm",
  senior_living_facility: null,
  gas_station: "fuel",
  airport: "airport",
  train_station: "station",
  travel_and_transportation: null,
  government_office: "government",
  embassy: "government",
  police_station: "police",
  public_plaza: null,
  public_fountain: null,
  public_restroom: null,
  military_site: null,
  jail_or_prison: null,
  electric_utility_provider: null,
  muslim_place_of_worship: "mosque",
  christian_place_of_worship: "church",
  religious_organization: "worship",
  monument: "heritage",
  historic_site: null,
  cultural_center: null,
  park: "park",
  playground: null,
  museum: "museum",
  art_gallery: "entertainment",
  stadium_arena: "sport",
  adult_entertainment_venue: null,
  astrological_advising: null,
};
const GROUPS = {
  food_and_drink: "restaurant",
  shopping: "shop",
  health_care: "clinic",
  lodging: "hotel",
  education: "school",
  services_and_business: "business",
  lifestyle_services: "business",
  travel_and_transportation: "business",
  community_and_government: "organization",
  sports_and_recreation: "sport",
  arts_and_entertainment: "entertainment",
};

/** The search kind of an Overture place, or null when it is not kept. */
export function overtureKind(category, hierarchy = []) {
  if (category && Object.hasOwn(CATEGORY, category)) return CATEGORY[category];
  if (!category) return null;
  return GROUPS[hierarchy[0]] ?? null;
}

// Romanized gazetteer spellings (BGN/PCGN: Jabal al Ḩalīfah, ‘Ayn aş Şafrā') and Swedish
// Wikipedia stubs ("berg i Syrien") that Meta copied in. GeoNames already has these places.
const GAZETTEER = /[āīūḩḨşŞţŢḑḐẓẒḍḌ‘]|z̧|Z̧|\bi Syrien\b/u;

const SEPARATOR = /\s+[-–—|/]\s*|\s*[-–—|/]\s+|\s*\|\s*/;

function tidy(text) {
  return text
    .replace(/\s+/g, " ")
    .replace(/^[\s.,،؛:;\-–—|/]+|[\s.,،؛:;\-–—|/]+$/g, "")
    .trim();
}

const script = (text) =>
  ARABIC.test(text) && LATIN.test(text) ? "mixed" : ARABIC.test(text) ? "ar" : "latin";

/**
 * Arabic and English names from one bilingual primary name: "صيدلية أنس - Anas Pharmacy" or
 * "Golden Age School مدرسة العمر الذهبي" split into both; a name that does not split cleanly
 * stays whole under its main script. A Latin part counts as English only with two words or
 * more, so "مركز الخشي الطبي Kmc" stays one Arabic name.
 */
export function splitName(primary) {
  const name = tidy(String(primary ?? ""));
  if (!name) return null;
  if (script(name) !== "mixed") return script(name) === "ar" ? { ar: name } : { en: name };
  let parts = name.split(SEPARATOR).map(tidy).filter(Boolean);
  if (parts.length !== 2 || parts.some((part) => script(part) === "mixed")) {
    // Two runs of different scripts with no separator between them.
    const runs =
      /^([^؀-ۿ]*[A-Za-z][^؀-ۿ]*?)\s+([؀-ۿ].*)$|^([^A-Za-z]*[؀-ۿ][^A-Za-z]*?)\s+([A-Za-z].*)$/u.exec(
        name,
      );
    parts = runs ? runs.slice(1).filter(Boolean).map(tidy) : [];
  }
  const ar = parts.find((part) => script(part) === "ar");
  const en = parts.find((part) => script(part) === "latin");
  if (parts.length === 2 && ar && en && en.split(" ").length >= 2) return { ar, en };
  return { ar: name };
}

function parse(text, fallback) {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * One tile feature's properties -> a search candidate { id, kind, ar?, en?, confidence,
 * dataset }, or { drop: reason }.
 */
export function overturePlace(properties) {
  const sources = parse(properties.sources, []);
  const records = sources.filter((source) => source.dataset !== "Overture");
  if (!records.length || records.some((source) => !LICENSES.has(source.license)))
    return { drop: "license" };
  if (["permanently_closed", "temporarily_closed"].includes(properties.operating_status))
    return { drop: "closed" };
  const taxonomy = parse(properties.taxonomy, {});
  const kind = overtureKind(properties.basic_category, taxonomy.hierarchy);
  if (!kind) return { drop: "category" };
  const confidence = Number(properties.confidence);
  if (!(confidence >= MIN_CONFIDENCE)) return { drop: "confidence" };
  const primary = parse(properties.names, {}).primary ?? properties["@name"];
  if (GAZETTEER.test(String(primary ?? ""))) return { drop: "gazetteer" };
  const names = splitName(primary);
  const usable = (name) => name && name.replace(/[^\p{L}]/gu, "").length >= 2;
  if (!names || !(usable(names.ar) || usable(names.en))) return { drop: "name" };
  return {
    id: String(properties.id),
    kind,
    ...names,
    confidence: Math.round(confidence * 100) / 100,
    dataset: records[0].dataset,
  };
}
