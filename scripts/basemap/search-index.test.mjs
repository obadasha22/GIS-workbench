import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { PLACE_KINDS } from "../../packages/shared/src/search.ts";
import { dataDir, hashFile } from "./lib.mjs";
import { geonamesKind, mergePlaces, osmKind, osmNamesOf } from "./search-index.mjs";
import { archive } from "./tiles.mjs";

const read = (name) => JSON.parse(readFileSync(join(dataDir, name), "utf8"));

test("OSM features become search kinds, shops and food do not", () => {
  assert.equal(osmKind("place", { class: "town" }), "town");
  assert.equal(osmKind("place", { class: "suburb" }), "neighbourhood");
  assert.equal(osmKind("place", { class: "state" }), null);
  assert.equal(osmKind("poi", { class: "hospital", subclass: "hospital" }), "hospital");
  assert.equal(osmKind("poi", { class: "hospital", subclass: "clinic" }), null);
  assert.equal(osmKind("poi", { class: "place_of_worship", subclass: "muslim" }), "mosque");
  assert.equal(osmKind("poi", { class: "place_of_worship", subclass: "christian" }), "church");
  assert.equal(osmKind("poi", { class: "bus", subclass: "bus_stop" }), null);
  assert.equal(osmKind("poi", { class: "bus", subclass: "bus_station" }), "station");
  assert.equal(osmKind("poi", { class: "restaurant", subclass: "restaurant" }), null);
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
  assert.throws(() => mergePlaces([{ kind: "shop", ar: "x", point: at(36, 33) }]), /unknown kind/);
});

test("the committed index matches the committed basemap and stays inside the region", async () => {
  const index = read("search-index.json");
  const region = read("damascus-rif-union.geojson").features[0];
  assert.equal(index.version, 1);
  assert.equal(index.osmArchiveSha256, await hashFile(archive));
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
