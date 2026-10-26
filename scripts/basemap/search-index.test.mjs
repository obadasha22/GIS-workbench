import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { PLACE_KINDS } from "../../packages/shared/src/search.ts";
import { dataDir, hashFile } from "./lib.mjs";
import { extract } from "./overture-places.mjs";
import {
  geonamesKind,
  mergePlaces,
  osmKind,
  osmNamesOf,
  unglue,
  withoutAreaPages,
} from "./search-index.mjs";
import { archive } from "./tiles.mjs";

const read = (name) => JSON.parse(readFileSync(join(dataDir, name), "utf8"));

test("OSM features become search kinds, businesses included, stops and ATMs not", () => {
  assert.equal(osmKind("place", { class: "town" }), "town");
  assert.equal(osmKind("place", { class: "suburb" }), "neighbourhood");
  assert.equal(osmKind("place", { class: "state" }), null);
  assert.equal(osmKind("poi", { class: "hospital", subclass: "hospital" }), "hospital");
  assert.equal(osmKind("poi", { class: "hospital", subclass: "clinic" }), "clinic");
  assert.equal(osmKind("poi", { class: "hospital", subclass: "nursing_home" }), null);
  assert.equal(osmKind("poi", { class: "place_of_worship", subclass: "muslim" }), "mosque");
  assert.equal(osmKind("poi", { class: "place_of_worship", subclass: "christian" }), "church");
  assert.equal(osmKind("poi", { class: "bus", subclass: "bus_stop" }), null);
  assert.equal(osmKind("poi", { class: "bus", subclass: "bus_station" }), "station");
  assert.equal(osmKind("poi", { class: "restaurant", subclass: "restaurant" }), "restaurant");
  assert.equal(osmKind("poi", { class: "shop", subclass: "mobile_phone" }), "shop");
  assert.equal(osmKind("poi", { class: "shop", subclass: "travel_agency" }), "business");
  assert.equal(osmKind("poi", { class: "office", subclass: "company" }), "business");
  assert.equal(osmKind("poi", { class: "office", subclass: "ngo" }), "organization");
  assert.equal(osmKind("poi", { class: "office", subclass: "educational_institution" }), null);
  assert.equal(osmKind("poi", { class: "lodging", subclass: "hotel" }), "hotel");
  assert.equal(osmKind("poi", { class: "lodging", subclass: "dormitory" }), null);
  assert.equal(osmKind("poi", { class: "atm", subclass: "atm" }), null);
  assert.equal(osmKind("poi", { class: "parking", subclass: "parking" }), null);
  assert.equal(osmKind("mountain_peak", { class: "peak" }), "mountain");
});

test("OSM names: real translations only, no machine transliterations or junk", () => {
  // OpenMapTiles copies `name` into name_en and transliterates it into name:latin.
  assert.deepEqual(
    osmNamesOf({ name: "مشفى السلام", name_en: "مشفى السلام", "name:latin": "msẖfy̱ ạlslạm" }),
    { ar: "مشفى السلام", en: undefined },
  );
  assert.deepEqual(osmNamesOf({ name: "Four Seasons", "name:ar": "فور سيزنز" }), {
    ar: "فور سيزنز",
    en: "Four Seasons",
  });
  assert.equal(osmNamesOf({ name: "ggggg" }), null);
  assert.equal(osmNamesOf({ name: "x" }), null);
});

test("GeoNames codes refine the label kinds", () => {
  assert.equal(geonamesKind("water", "H.WAD"), "valley");
  assert.equal(geonamesKind("water", "H.SPNG"), "spring");
  assert.equal(geonamesKind("water", "H.CNL"), "water");
  assert.equal(geonamesKind("terrain", "T.MT"), "mountain");
  assert.equal(geonamesKind("terrain", "T.PLN"), "terrain");
  assert.equal(geonamesKind("locality", "P.PPL"), "village");
  assert.equal(geonamesKind("locality", "P.PPLA3"), "town");
});

test("duplicates merge into the first source; units and other kinds stay apart", () => {
  const at = (lon, lat) => [lon, lat];
  const { kept, merged } = mergePlaces([
    { kind: "district", ar: "منطقة دوما", point: at(36.4, 33.57), source: "ocha", pcode: "SY0302" },
    { kind: "neighbourhood", ar: "القابون", point: at(36.32, 33.54), source: "ocha", pcode: "N1" },
    // OSM labels the same neighbourhood 400 m away and knows its English name.
    {
      kind: "neighbourhood",
      ar: "القابون",
      en: "Qaboun",
      point: at(36.324, 33.543),
      source: "osm",
    },
    { kind: "city", ar: "دوما", en: "Douma", point: at(36.4, 33.57), source: "osm" },
    // A hospital named after the town is a different place.
    { kind: "hospital", ar: "دوما", point: at(36.401, 33.571), source: "osm" },
    // The same hospital mapped twice, 100 m apart.
    { kind: "hospital", ar: "مشفى دوما", point: at(36.41, 33.58), source: "osm" },
    { kind: "hospital", ar: "مستشفى دوما", point: at(36.411, 33.58), source: "osm" },
    { kind: "hospital", ar: "مشفى دوما", point: at(36.5, 33.58), source: "osm" },
  ]);
  assert.equal(merged, 2);
  assert.deepEqual(
    kept.map((p) => [p.k, p.ar, p.p[0]]),
    [
      ["district", "منطقة دوما", 36.4],
      ["neighbourhood", "القابون", 36.32],
      ["city", "دوما", 36.4],
      ["hospital", "دوما", 36.401],
      ["hospital", "مشفى دوما", 36.41],
      ["hospital", "مشفى دوما", 36.5],
    ],
  );
  assert.equal(kept[1].en, "Qaboun");
  assert.deepEqual(kept[4].alt, ["مستشفى دوما"]);
  assert.equal(kept[1].id, "N1");
  assert.throws(
    () => mergePlaces([{ kind: "bakery", ar: "x", point: at(36, 33) }]),
    /unknown kind/,
  );
});

test("Overture pages named only after a nearby place are not businesses", () => {
  const places = [
    { kind: "neighbourhood", ar: "باب توما", en: "Bab Touma", point: [36.3155, 33.5108] },
    { kind: "hospital", ar: "مشفى الشامي", point: [36.29, 33.52] },
  ];
  const listings = [
    { kind: "organization", ar: "باب توما", en: "Bab Touma", point: [36.3013, 33.4993] },
    { kind: "cafe", en: "Bab Touma Café", point: [36.3127, 33.5124] },
    // Far from the neighbourhood, the same name is just a name.
    { kind: "shop", ar: "باب توما", point: [36.6, 33.9] },
    // Only settlements and areas count, not facilities.
    { kind: "clinic", ar: "مشفى الشامي", point: [36.2901, 33.52] },
  ];
  assert.deepEqual(
    withoutAreaPages(listings, places).map((p) => p.en ?? p.ar),
    ["Bab Touma Café", "باب توما", "مشفى الشامي"],
  );
});

test("an Overture business merges into the OSM one nearby, never into another trade", () => {
  const at = (lon, lat) => [lon, lat];
  const { kept, merged } = mergePlaces([
    { kind: "restaurant", ar: "المير", point: at(36.3, 33.5), source: "osm" },
    { kind: "pharmacy", ar: "صيدلية الشام", point: at(36.31, 33.5), source: "osm" },
    // Overture calls it a café and adds the trade word; 150 m away it is the same place.
    {
      kind: "restaurant",
      ar: "مطعم المير",
      en: "Almeer Restaurant",
      point: at(36.3016, 33.5),
      source: "overture",
    },
    { kind: "cafe", ar: "المير", point: at(36.3, 33.501), source: "overture" },
    // Same bare name, another trade: a restaurant next to the pharmacy is a different place.
    { kind: "restaurant", ar: "مطعم الشام", point: at(36.3101, 33.5), source: "overture" },
    // The same restaurant name 1 km away is another branch.
    { kind: "restaurant", ar: "مطعم المير", point: at(36.311, 33.508), source: "overture" },
  ]);
  assert.equal(merged, 2);
  assert.deepEqual(
    kept.map((p) => [p.k, p.ar, p.s]),
    [
      ["restaurant", "المير", "osm"],
      ["pharmacy", "صيدلية الشام", "osm"],
      ["restaurant", "مطعم الشام", "overture"],
      ["restaurant", "مطعم المير", "overture"],
    ],
  );
  assert.equal(kept[0].en, "Almeer Restaurant");
  assert.deepEqual(kept[0].alt, ["مطعم المير"]);
});

test("Latin spelling variants merge for nearby facilities of one kind only", () => {
  const at = (lon, lat) => [lon, lat];
  const { kept, merged } = mergePlaces([
    { kind: "mosque", ar: "الجامع الأموي", en: "Omayyad Mosque", point: at(36.3, 33.5) },
    { kind: "neighbourhood", en: "Zahreh", point: at(36.31, 33.5) },
    { kind: "mosque", en: "Umayyad Mosque", point: at(36.301, 33.5), source: "overture" },
    // Another kind with the same skeleton, and two settlements, stay apart.
    { kind: "school", en: "Omayyad School", point: at(36.3005, 33.5) },
    { kind: "neighbourhood", en: "Zohour", point: at(36.3101, 33.5) },
  ]);
  assert.equal(merged, 1);
  assert.deepEqual(kept[0].alt, ["Umayyad Mosque"]);
  assert.deepEqual(
    kept.map((p) => p.en),
    ["Omayyad Mosque", "Zahreh", "Omayyad School", "Zohour"],
  );
});

test("glued Arabic and Latin names come apart, so their twin merges", () => {
  const at = (lon, lat) => [lon, lat];
  const glued = { kind: "hospital", ar: "مشفى القطيفة الوطنيQatif National Hospital" };
  assert.deepEqual(unglue(glued), {
    kind: "hospital",
    ar: "مشفى القطيفة الوطني",
    en: "Qatif National Hospital",
  });
  assert.deepEqual(unglue({ kind: "mosque", ar: "lمسجد الفرقان" }), {
    kind: "mosque",
    ar: "مسجد الفرقان",
    en: undefined,
  });
  assert.equal(unglue({ kind: "cafe", ar: "Xzone زونX" }).ar, "Xzone زون X");
  const plain = { kind: "hospital", ar: "مشفى رنكوس Rankous hospital", en: "Rankous" };
  assert.deepEqual(unglue(plain), plain);
  const { kept, merged } = mergePlaces(
    [
      { kind: "hospital", ar: "مشفى القطيفة الوطني", point: at(36.58621, 33.72488) },
      { ...glued, point: at(36.58506, 33.7249) },
    ].map(unglue),
  );
  assert.equal(merged, 1);
  assert.equal(kept[0].ar, "مشفى القطيفة الوطني");
});

test("the committed index matches the committed basemap and stays inside the region", async () => {
  const index = read("search-index.json");
  const region = read("damascus-rif-union.geojson").features[0];
  assert.equal(index.version, 1);
  assert.equal(index.osmArchiveSha256, await hashFile(archive));
  assert.equal(index.overtureExtractSha256, await hashFile(extract));
  assert.ok(index.counts.bySource.overture > 0);
  assert.equal(index.counts.places, index.places.length);
  for (const place of index.places) {
    assert.ok(PLACE_KINDS.includes(place.k), place.k);
    assert.ok(place.ar || place.en);
    assert.ok(booleanPointInPolygon(place.p, region), `${place.ar ?? place.en} outside`);
    if (place.c !== undefined) assert.ok(index.contexts[place.c]);
  }
  const units = index.places.filter((p) =>
    ["governorate", "district", "subdistrict"].includes(p.k),
  );
  assert.deepEqual(
    units.map((p) => p.k).reduce((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {}),
    { governorate: 2, district: 9, subdistrict: 36 },
  );
  for (const unit of units) assert.ok(unit.id && unit.b, unit.ar);
  assert.equal(index.places.filter((p) => p.s === "ocha" && p.k === "neighbourhood").length, 100);
});
