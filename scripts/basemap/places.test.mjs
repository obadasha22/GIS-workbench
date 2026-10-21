import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { dataDir, sources } from "./lib.mjs";
import {
  dedupe,
  interiorPoint,
  kindOf,
  KINDS,
  nameKeys,
  normalizeName,
  parseGeoNames,
} from "./places.mjs";

const read = (name) => JSON.parse(readFileSync(join(dataDir, name), "utf8"));
const shares = (a, b) => [...nameKeys([a])].some((key) => nameKeys([b]).has(key));
// A GeoNames row: id, name, asciiname, alternatenames, lat, lon, class, code, country, ...
const row = (id, name, alternates, lat, lon, featureClass, code) =>
  [id, name, name, alternates, lat, lon, featureClass, code, "SY"].join("\t");

test("names match across spelling variants but not across places", () => {
  assert.ok(shares("أبو رمانة", "أبو رومانة"), "long vowel variant");
  assert.ok(shares("الشيخ محي الدين", "الشيخ محيى الدين"), "alef maqsura variant");
  assert.ok(shares("جديدة عرطوز", "جديدة عرطوز"));
  assert.equal(normalizeName("الزبداني"), normalizeName("زبداني"));
  assert.equal(normalizeName("Al Mazzah"), normalizeName("Mazzah"));
  assert.equal(normalizeName("Kafr Sūsah"), normalizeName("kafr susah"));
  assert.ok(!shares("دوما", "داريا"));
  assert.ok(!shares("قطنا", "قطيفة"));
});

test("only supported GeoNames codes become labels", () => {
  assert.equal(kindOf("P", "PPLX"), "neighbourhood");
  assert.equal(kindOf("P", "PPL"), "locality");
  assert.equal(kindOf("T", "MT"), "terrain");
  assert.equal(kindOf("H", "WAD"), "water");
  assert.equal(kindOf("L", "LCTY"), "area");
  assert.equal(kindOf("V", "CULT"), "area");
  assert.equal(kindOf("S", "RUIN"), "heritage");
  assert.equal(kindOf("S", "FRM"), "farm");
  for (const [featureClass, code] of [
    ["S", "MSQE"],
    ["S", "HTL"],
    ["S", "DIP"],
    ["L", "MILB"],
    ["R", "ST"],
    ["A", "ADM2"],
    ["P", "PPLH"],
    ["H", "POOL"],
    ["H", "RSVT"],
  ])
    assert.equal(kindOf(featureClass, code), null, `${featureClass}.${code} should be skipped`);
});

test("GeoNames rows keep the Arabic alternate and refile fields named as land", () => {
  const village = parseGeoNames(row(1, "Ḩarnah", "Harnah,حرنة", 33.6, 36.4, "P", "PPL"));
  assert.equal(village.kind, "locality");
  assert.equal(village.arabic, "حرنة");
  assert.equal(village.english, "Ḩarnah");
  assert.deepEqual(village.point, [36.4, 33.6]);
  const field = parseGeoNames(row(2, "أرض عيار", "", 33.5, 36.3, "P", "PPLX"));
  assert.equal(field.kind, "area");
  const farm = parseGeoNames(row(3, "مزرعة مزينون", "", 33.5, 36.3, "P", "PPLX"));
  assert.equal(farm.kind, "farm");
  assert.equal(parseGeoNames(row(4, "Semiramis Hotel", "", 33.5, 36.3, "S", "HTL")), null);
});

test("names OSM already shows are dropped, but a shop's name never hides a place", () => {
  const at = (lon, lat) => [lon, lat];
  const candidate = (id, name, kind, point) => ({ id, kind, point, keys: nameKeys([name]) });
  const osm = [
    { layer: "place", point: at(36.3, 33.5), keys: nameKeys(["جديدة عرطوز"]) },
    { layer: "poi", point: at(36.4, 33.6), keys: nameKeys(["المزة"]) },
    { layer: "place", point: at(36.5, 33.7), keys: nameKeys(["عين منين"]) },
  ];
  const others = [{ point: at(36.6, 33.8), keys: nameKeys(["القصاع"]) }];
  const { kept, counts } = dedupe(
    [
      candidate(1, "جديدة عرطوز", "locality", at(36.31, 33.5)), // same name 930 m away
      candidate(2, "المزة", "neighbourhood", at(36.401, 33.6)), // only a POI shares the name
      candidate(3, "حارة جديدة", "locality", at(36.501, 33.7)), // 90 m from another OSM place
      candidate(4, "القصاع", "neighbourhood", at(36.605, 33.8)), // COD-AB already labels it
      candidate(5, "وادي الهوشة", "water", at(36.7, 33.9)),
      candidate(6, "وادي الهوشة", "water", at(36.705, 33.9)), // repeat 460 m away
    ],
    osm,
    others,
  );
  assert.deepEqual(
    kept.map(({ id }) => id),
    [2, 5],
  );
  assert.deepEqual(counts, { kept: 2, osm: 1, other: 1, crowded: 1, repeated: 1 });
});

test("labels for concave areas fall inside them", () => {
  // A U shape whose centroid lies in the open notch.
  const u = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [3, 0],
        [3, 3],
        [2, 3],
        [2, 1],
        [1, 1],
        [1, 3],
        [0, 3],
        [0, 0],
      ],
    ],
  };
  assert.ok(booleanPointInPolygon(interiorPoint(u), u));
  const square = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
        [0, 0],
      ],
    ],
  };
  assert.deepEqual(interiorPoint(square), [1, 1]);
});

test("committed district, sub-district and neighbourhood areas come from COD-AB", () => {
  const levels = {
    "damascus-rif-adm2.geojson": 10,
    "damascus-rif-adm3.geojson": 37,
    "damascus-rif-neighbourhoods.geojson": 100,
  };
  for (const [file, count] of Object.entries(levels)) {
    const { features } = read(file);
    assert.equal(features.length, count, file);
    for (const { properties } of features) {
      assert.match(properties["name:ar"], /[؀-ۿ]/, `${properties.pcode} Arabic name`);
      assert.ok(properties["name:en"], `${properties.pcode} English name`);
      assert.equal(properties.name, properties["name:ar"]);
      assert.ok(["SY01", "SY03"].includes(properties.adm1_pcode), properties.pcode);
      assert.doesNotMatch(properties.name, /_/);
    }
  }
  const provenance = read("damascus-rif-source.json");
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(provenance.lowerLevels).map(([key, { count }]) => [key, count]),
    ),
    { adm2: 10, adm3: 37, neighbourhoods: 100 },
  );
});

test("committed labels lie inside their areas and the region", () => {
  const region = read("damascus-rif-union.geojson").features[0];
  const areas = new Map(
    [
      ...read("damascus-rif-adm2.geojson").features,
      ...read("damascus-rif-adm3.geojson").features,
      ...read("damascus-rif-neighbourhoods.geojson").features,
    ].map((feature) => [feature.properties.pcode, feature]),
  );
  const labels = read("damascus-rif-admin-labels.geojson").features;
  const provenance = read("places-source.json").adminLabels;
  const count = (level) => labels.filter((f) => f.properties.level === level).length;
  assert.equal(count("district"), 9);
  assert.equal(count("subdistrict"), 36);
  assert.equal(count("neighbourhood"), provenance.neighbourhoods);
  assert.equal(provenance.neighbourhoods + provenance.neighbourhoodsShownByOsm, 100);
  for (const label of labels) {
    const area = areas.get(label.properties.pcode);
    assert.ok(area, `${label.properties.pcode} has no area`);
    assert.ok(booleanPointInPolygon(label.geometry, area), `${label.properties.pcode} outside`);
  }
  const places = read("geonames-places.geojson").features;
  const ids = new Set();
  for (const { properties, geometry } of places) {
    assert.ok(KINDS.includes(properties.kind), properties.kind);
    assert.ok(properties["name:en"], `${properties.id} needs an English name`);
    // The Arabic map shows only Arabic spellings, never a transliteration fallback.
    assert.equal(properties.name, properties["name:ar"], `${properties.id} name fallback`);
    if (properties.name) assert.match(properties.name, /[؀-ۿ]/);
    assert.ok(booleanPointInPolygon(geometry, region), `${properties.id} outside the region`);
    assert.ok(!ids.has(properties.id), `${properties.id} repeated`);
    ids.add(properties.id);
  }
});

test("GeoNames provenance matches the pinned source and the committed file", () => {
  const { geonames } = read("places-source.json");
  assert.equal(geonames.sha256, sources.geonames.sha256);
  assert.equal(geonames.license, "CC BY 4.0");
  const places = read("geonames-places.geojson").features;
  assert.equal(geonames.kept, places.length);
  for (const kind of KINDS)
    assert.equal(
      geonames.byKind[kind],
      places.filter((f) => f.properties.kind === kind).length,
      kind,
    );
});
