import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sources } from "./lib.mjs";
import { applyBasemapQuality, poiIconExpression } from "./style-quality.mjs";
import { output } from "./tiles.mjs";

const stylePath = join(output, "style.json");
const sprites = JSON.parse(readFileSync(join(output, "sprites", "ofm.json"), "utf8"));
const style = () => JSON.parse(readFileSync(stylePath, "utf8"));

function evaluate(expression, properties) {
  if (!Array.isArray(expression)) return expression;
  const [operator, ...args] = expression;
  if (operator === "get") return properties[args[0]];
  if (operator === "literal") return args[0];
  if (operator === "match") {
    const input = evaluate(args[0], properties);
    const cases = args.slice(1, -1);
    for (let index = 0; index < cases.length; index += 2) {
      const labels = Array.isArray(cases[index]) ? cases[index] : [cases[index]];
      if (labels.includes(input)) return evaluate(cases[index + 1], properties);
    }
    return evaluate(args[args.length - 1], properties);
  }
  throw new Error(`Unsupported expression operator ${operator}`);
}

test("every POI class resolves to a bundled sprite", () => {
  const missing = [
    "office",
    "swimming_pool",
    "gate",
    "brownfield",
    "atm",
    "sports_centre",
    "border_control",
    "reservoir",
    "running",
    "lift_gate",
    "bollard",
    "basin",
    "water_park",
    "theme_park",
    "recycling",
    "horse_racing",
    "karting",
    "sally_port",
    "orienteering",
    "motor",
  ];
  const icon = poiIconExpression(Object.keys(sprites));
  for (const value of [...missing, "place_of_worship", "school", "park", "restaurant"]) {
    const key = evaluate(icon, { class: value });
    assert.equal(typeof key, "string", `${value} did not produce an icon key`);
    assert.ok(sprites[key], `${value} produced missing sprite ${key}`);
  }
  assert.equal(evaluate(icon, { class: "office" }), "commercial");
  assert.equal(evaluate(icon, { class: "swimming_pool" }), "swimming");
  assert.equal(evaluate(icon, { class: "totally-new-class" }), "default_1");
  assert.equal(evaluate(icon, { class: "shop", subclass: "florist" }), "florist");
  assert.equal(evaluate(icon, { class: "shop", subclass: "furniture" }), "furniture");
});

test("committed style uses the safe POI expression", () => {
  const committed = style();
  const icon = poiIconExpression(Object.keys(sprites));
  for (const id of ["poi_r20", "poi_r7", "poi_r1"]) {
    const poi = committed.layers.find((layer) => layer.id === id);
    assert.ok(poi, `missing ${id}`);
    assert.deepEqual(poi.layout["icon-image"], icon);
  }
});

test("committed style renders farmland, rock, scrub and landuse context", () => {
  const committed = style();
  const find = (id) => committed.layers.find((layer) => layer.id === id);
  assert.ok(find("landcover-baseline"), "missing baseline");
  assert.ok(find("landcover_farmland"), "missing farmland");
  assert.ok(find("landcover_rock"), "missing rock");
  assert.ok(find("landcover_scrub"), "missing scrub");
  assert.ok(find("landuse_commercial"), "missing commercial landuse");
  assert.ok(find("landuse_industrial"), "missing industrial landuse");
  assert.ok(find("landuse_university"), "missing university landuse");
  assert.equal(find("landcover_farmland").filter[1][1], "class");
  assert.equal(find("landcover_farmland").filter[2], "farmland");
  assert.equal(find("landcover_rock").filter[2], "rock");
});

test("buildings are opaque 2D fills without the translucent extrusion", () => {
  const committed = style();
  assert.equal(
    committed.layers.find((layer) => layer.id === "building-3d"),
    undefined,
  );
  const building = committed.layers.find((layer) => layer.id === "building");
  assert.equal(building.type, "fill");
  assert.equal(building.paint["fill-color"], "hsl(30,9%,76%)");
  assert.equal(building.paint["fill-opacity"], undefined);
});

test("road shields guard optional ref fields", () => {
  const committed = style();
  for (const id of ["highway-shield-non-us", "highway-shield-us-interstate", "road_shield_us"]) {
    const layer = committed.layers.find((item) => item.id === id);
    const text = JSON.stringify(layer.filter);
    assert.match(text, /"has","ref"/, `${id} does not require ref`);
    assert.match(text, /"coalesce",\["get","ref_length"\],99/, `${id} still compares null`);
  }
});

test("quality overrides are idempotent", () => {
  const first = style();
  const iconKeys = Object.keys(sprites);
  applyBasemapQuality(first, {
    iconKeys,
    landcoverAttribution: sources.worldcover.attribution,
  });
  const second = JSON.parse(JSON.stringify(first));
  applyBasemapQuality(second, {
    iconKeys,
    landcoverAttribution: sources.worldcover.attribution,
  });
  assert.deepEqual(second, first);
});

test("baseline metadata names the pinned source", () => {
  const committed = style();
  assert.match(committed.metadata["gis:landcover"], /WorldCover 2021 v200/);
  assert.match(committed.sources["landcover-baseline"].attribution, /esa-worldcover/);
  assert.equal(sources.worldcover.version, "v200");
});
