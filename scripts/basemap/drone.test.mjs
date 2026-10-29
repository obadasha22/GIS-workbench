import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import {
  droneAttribution,
  droneBounds,
  droneSets,
  droneTiles,
  validateDroneSets,
} from "./drone.mjs";
import { root } from "./lib.mjs";

const set = droneSets.sets[0];

test("the committed drone sets are valid, credited and inside the region", () => {
  validateDroneSets(droneSets);
  const union = JSON.parse(
    readFileSync(join(root, "apps", "web", "public", "data", "damascus-rif-union.geojson"), "utf8"),
  );
  for (const drone of droneSets.sets) {
    assert.match(drone.attribution, /OpenAerialMap/);
    for (const point of drone.footprint)
      assert.ok(booleanPointInPolygon(point, union.features[0]), `${drone.id} leaves the region`);
  }
});

test("invalid sets are refused", () => {
  const bad = (patch) => ({ zooms: [16, 21], sets: [{ ...set, ...patch }] });
  assert.throws(() => validateDroneSets(bad({ license: "CC BY-NC 4.0" })), /only CC BY/);
  assert.throws(() => validateDroneSets(bad({ tms: "http://x/{z}/{x}/{y}" })), /https/);
  assert.throws(() => validateDroneSets(bad({ footprint: set.footprint.slice(0, -1) })), /closed/);
  assert.throws(() => validateDroneSets(bad({ attribution: "" })), /attribution/);
  assert.throws(() => validateDroneSets({ zooms: [16, 21], sets: [set, set] }), /Duplicate/);
  assert.throws(() => validateDroneSets({ zooms: [16, 23], sets: [set] }), /above 22/);
});

test("tiles cover the footprint at every zoom and nothing far outside it", () => {
  const tiles = droneTiles(set, [16, 21]);
  const zooms = new Set(tiles.map((tile) => tile.z));
  assert.deepEqual(
    [...zooms].sort((a, b) => a - b),
    [16, 17, 18, 19, 20, 21],
  );
  // Douma's ~550 x 510 m footprint: 1,224 tiles at z21 is the whole bounding box.
  assert.ok(tiles.filter((tile) => tile.z === 21).length <= 1224);
  assert.equal(new Set(tiles.map(({ z, x, y }) => `${z}/${x}/${y}`)).size, tiles.length);
});

test("bounds and credits combine every set", () => {
  const other = {
    ...set,
    id: "other",
    attribution: "Other",
    footprint: [
      [36.3, 33.5],
      [36.31, 33.5],
      [36.31, 33.51],
      [36.3, 33.5],
    ],
  };
  assert.deepEqual(droneBounds([set, other]), [36.3, 33.5, 36.396895, 33.574456]);
  assert.equal(droneAttribution([set, other]), `${set.attribution} | Other`);
});
