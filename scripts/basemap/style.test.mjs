import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { droneBounds, droneSets } from "./drone.mjs";
import { sources } from "./lib.mjs";
import {
  applyBasemapQuality,
  BUSINESS_ICONS,
  BUSINESS_LAYERS,
  DETAIL_MINZOOM,
  GAZETTEER_LAYERS,
  poiIconExpression,
} from "./style-quality.mjs";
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

test("buildings keep an opaque 2D fill while the 3D extrusion stays hidden", () => {
  const committed = style();
  const extrusion = committed.layers.find((layer) => layer.id === "building-3d");
  assert.equal(extrusion.type, "fill-extrusion");
  assert.equal(extrusion.layout.visibility, "none");
  const building = committed.layers.find((layer) => layer.id === "building");
  assert.equal(building.type, "fill");
  assert.equal(building.paint["fill-color"], "#ddd7cd");
  assert.equal(building.paint["fill-opacity"], undefined);
});

test("buildings and residential areas stay visible at street zooms", () => {
  const committed = style();
  const find = (id) => committed.layers.find((layer) => layer.id === id);
  assert.equal(find("building").minzoom, 13);
  assert.equal(find("building").maxzoom, undefined, "buildings vanish above the cap");
  assert.equal(find("landuse_residential_detail").maxzoom, undefined);
});

test("names, POIs and house numbers appear at the sparse-data thresholds", () => {
  const committed = style();
  const find = (id) => committed.layers.find((layer) => layer.id === id);
  for (const [id, minzoom] of Object.entries(DETAIL_MINZOOM))
    assert.equal(find(id).minzoom, minzoom, `${id} minzoom`);
  const housenumber = find("housenumber");
  assert.equal(housenumber["source-layer"], "housenumber");
  assert.equal(housenumber.minzoom, 17);
  // The UI rewrites any symbol whose text field mentions a name; house numbers must not match.
  assert.doesNotMatch(JSON.stringify(housenumber.layout["text-field"]), /name/);
  const index = (id) => committed.layers.findIndex((layer) => layer.id === id);
  assert.ok(index("housenumber") > index("building"), "house numbers draw above the buildings");
});

test("GeoNames labels sit between the shapes and the OSM labels", () => {
  const committed = style();
  const ids = committed.layers.map((layer) => layer.id);
  const gazetteer = GAZETTEER_LAYERS.map(({ id }) => ids.indexOf(id));
  assert.ok(
    gazetteer.every((at) => at >= 0),
    "a GeoNames layer is missing",
  );
  const lastShape = committed.layers.findLastIndex((layer) => layer.type !== "symbol");
  assert.ok(Math.min(...gazetteer) > lastShape, "a fill or line would cover GeoNames labels");
  for (const id of ["label_other", "label_village", "poi_r1", "highway-name-minor"])
    assert.ok(Math.max(...gazetteer) < ids.indexOf(id), `GeoNames labels would beat ${id}`);
  assert.deepEqual(committed.sources.gazetteer, {
    type: "geojson",
    data: "/data/geonames-places.geojson",
    attribution: sources.geonames.attribution,
  });
  const kinds = GAZETTEER_LAYERS.flatMap((spec) => spec.kinds).sort();
  assert.deepEqual(kinds, [
    "area",
    "farm",
    "heritage",
    "locality",
    "neighbourhood",
    "terrain",
    "water",
  ]);
  for (const { id } of GAZETTEER_LAYERS) {
    const layer = committed.layers.find((item) => item.id === id);
    assert.match(
      JSON.stringify(layer.layout["text-field"]),
      /name/,
      `${id} skips the language switch`,
    );
  }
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

test("baseline metadata names the pinned source", () => {
  const committed = style();
  assert.match(committed.metadata["gis:landcover"], /WorldCover 2021 v200/);
  assert.match(committed.sources["landcover-raster"].attribution, /esa-worldcover/);
  assert.equal(sources.worldcover.version, "v200");
});

test("land-cover and terrain sources are bounded same-origin rasters", () => {
  const committed = style();
  const landcover = committed.sources["landcover-raster"];
  assert.equal(landcover.type, "raster");
  assert.equal(landcover.tileSize, 512);
  assert.equal(landcover.minzoom, 6);
  assert.equal(landcover.maxzoom, 11);
  assert.deepEqual(landcover.tiles, ["basemap://landcover/{z}/{x}/{y}"]);

  const terrain = committed.sources["terrain-dem"];
  assert.equal(terrain.type, "raster-dem");
  assert.equal(terrain.encoding, "terrarium");
  assert.equal(terrain.tileSize, 256);
  assert.equal(terrain.minzoom, 5);
  assert.equal(terrain.maxzoom, 11);
  assert.deepEqual(terrain.tiles, ["basemap://terrain/{z}/{x}/{y}"]);

  for (const source of [landcover, terrain]) {
    assert.equal(source.bounds.length, 4);
    assert.ok(source.bounds.every(Number.isFinite), "raster bounds must be finite numbers");
  }

  for (const source of Object.values(committed.sources)) {
    for (const url of source.tiles ?? []) {
      assert.ok(url.startsWith("basemap://"), `source tile URL points outside the app: ${url}`);
    }
  }
});

test("quality layers keep their required drawing order", () => {
  const committed = style();
  const layers = committed.layers;
  const index = (id) => layers.findIndex((layer) => layer.id === id);
  const background = index("background");
  const baseline = index("landcover-baseline");
  const hillshade = index("hillshade");
  const waterwayTunnel = index("waterway_tunnel");
  const shadow = index("building-shadow");
  const building = index("building");
  const building3d = index("building-3d");

  assert.equal(baseline, background + 1, "the raster baseline must follow the background");
  assert.ok(hillshade < waterwayTunnel, "hillshade must draw below waterways");

  const landcoverAndLanduseFills = layers
    .filter(
      (layer) =>
        layer.type === "fill" &&
        (layer.id.startsWith("landcover_") || layer.id.startsWith("landuse_")),
    )
    .map((layer) => index(layer.id));
  assert.ok(
    landcoverAndLanduseFills.every((at) => at < hillshade),
    "hillshade must draw above every land-cover and land-use fill",
  );

  assert.equal(shadow + 1, building, "the building shadow must sit immediately below buildings");
  assert.ok(building3d > building, "the 3D extrusion must follow the flat building fill");
  assert.equal(layers[building3d].type, "fill-extrusion");
  assert.equal(layers[building3d].layout.visibility, "none");
});

test("dark and hybrid overrides target existing layers and valid paint properties", () => {
  const committed = style();
  const layers = new Map(committed.layers.map((layer) => [layer.id, layer]));
  const paintPrefixes = {
    background: ["background-"],
    fill: ["fill-"],
    line: ["line-"],
    symbol: ["text-", "icon-"],
    raster: ["raster-"],
    hillshade: ["hillshade-"],
    "fill-extrusion": ["fill-extrusion-"],
  };

  for (const key of ["gis:dark", "gis:hybrid"]) {
    for (const [id, overrides] of Object.entries(committed.metadata[key])) {
      const layer = layers.get(id);
      assert.ok(layer, `${key} override names missing layer ${id}`);
      const prefixes = paintPrefixes[layer.type];
      assert.ok(prefixes, `${key} override names unsupported layer type ${layer.type}`);
      for (const property of Object.keys(overrides)) {
        assert.ok(
          prefixes.some((prefix) => property.startsWith(prefix)),
          `${id}.${property} is not a ${layer.type} paint property`,
        );
      }
    }
  }
});

test("hybrid keeps every road and name light over the satellite photo", () => {
  const committed = style();
  const hybrid = committed.metadata["gis:hybrid"];
  for (const layer of committed.layers) {
    if (layer.type === "line" && layer["source-layer"] === "transportation") {
      assert.ok(hybrid[layer.id], `road ${layer.id} has no hybrid paint`);
    }
    if (layer.type === "symbol" && layer.layout?.["text-field"] && !/shield/.test(layer.id)) {
      assert.equal(hybrid[layer.id]?.["text-color"]?.startsWith("#"), true, layer.id);
    }
  }
});

test("quality overrides reproduce the committed style idempotently", () => {
  const committed = style();
  const options = {
    iconKeys: Object.keys(sprites),
    landcoverAttribution: sources.worldcover.attribution,
    placesAttribution: sources.geonames.attribution,
    imagery: sources.imagery,
    drone: droneSets,
    populationAttribution: sources.worldpop.attribution,
    businessesAttribution: sources.overturePlaces.attribution,
  };
  const first = applyBasemapQuality(structuredClone(committed), options);
  assert.deepEqual(first, committed);
  const second = applyBasemapQuality(structuredClone(first), options);
  assert.deepEqual(second, committed);
});

test("zoom expression stops are strictly ascending", () => {
  const committed = style();
  const failures = [];

  function visit(node, path) {
    if (!Array.isArray(node)) {
      if (node && typeof node === "object") {
        for (const [key, value] of Object.entries(node)) visit(value, `${path}.${key}`);
      }
      return;
    }

    if (node[0] === "interpolate" && node[2]?.[0] === "zoom") {
      const stops = node.slice(3).filter((_, index) => index % 2 === 0);
      for (let index = 1; index < stops.length; index++) {
        if (!(stops[index] > stops[index - 1]))
          failures.push(`${path}: ${stops[index - 1]} then ${stops[index]}`);
      }
    } else if (node[0] === "step" && node[1]?.[0] === "zoom") {
      const stops = node.slice(3).filter((_, index) => index % 2 === 0);
      for (let index = 1; index < stops.length; index++) {
        if (!(stops[index] > stops[index - 1]))
          failures.push(`${path}: ${stops[index - 1]} then ${stops[index]}`);
      }
    }

    node.forEach((value, index) => visit(value, `${path}[${index}]`));
  }

  visit(committed.layers, "layers");
  assert.deepEqual(failures, [], `non-ascending zoom stops:\n${failures.join("\n")}`);
});

test("satellite imagery is two hidden same-origin rasters above the hillshade", () => {
  const committed = style();
  const index = (id) => committed.layers.findIndex((layer) => layer.id === id);
  const { zooms, detail } = sources.imagery;
  const region = committed.sources.imagery;
  const close = committed.sources["imagery-detail"];
  assert.deepEqual(region.tiles, ["basemap://imagery/{z}/{x}/{y}"]);
  assert.deepEqual(close.tiles, region.tiles);
  assert.deepEqual([region.minzoom, region.maxzoom], zooms);
  assert.deepEqual([close.minzoom, close.maxzoom], [detail.zoom, detail.zoom]);
  assert.deepEqual(close.bounds, detail.bbox);
  assert.match(region.attribution, /EOxCloudless/);
  assert.equal(index("imagery"), index("hillshade") + 1);
  assert.equal(index("imagery-detail"), index("imagery") + 1);
  assert.equal(committed.layers[index("imagery-detail")].minzoom, detail.zoom);
  for (const id of ["imagery", "imagery-detail"])
    assert.equal(committed.layers[index(id)].layout.visibility, "none", `${id} starts hidden`);
});

test("drone sets are one hidden same-origin raster right above the satellite photo", () => {
  const committed = style();
  const index = (id) => committed.layers.findIndex((layer) => layer.id === id);
  const source = committed.sources.drone;
  assert.deepEqual(source.tiles, ["basemap://drone/{z}/{x}/{y}"]);
  assert.deepEqual([source.minzoom, source.maxzoom], droneSets.zooms);
  assert.deepEqual(source.bounds, droneBounds(droneSets.sets));
  assert.match(source.attribution, /OpenAerialMap/);
  assert.equal(index("drone"), index("imagery-detail") + 1);
  assert.equal(committed.layers[index("drone")].layout.visibility, "none");
});

test("population density is a hidden translucent raster above the photos, below the roads", () => {
  const committed = style();
  const index = (id) => committed.layers.findIndex((layer) => layer.id === id);
  const source = committed.sources.population;
  assert.deepEqual(source.tiles, ["basemap://population/{z}/{x}/{y}"]);
  assert.deepEqual([source.minzoom, source.maxzoom], sources.worldpop.zooms);
  assert.match(source.attribution, /WorldPop.*CC BY 4\.0/);
  assert.equal(index("population"), index("drone") + 1);
  assert.ok(index("population") < index("water"));
  const population = committed.layers[index("population")];
  assert.equal(population.layout.visibility, "none");
  assert.ok(population.paint["raster-opacity"] < 1);
});

test("Overture businesses draw once each, below the OSM POIs, with bundled icons", () => {
  const committed = style();
  const index = (id) => committed.layers.findIndex((layer) => layer.id === id);
  assert.equal(committed.sources.businesses.data, "/data/businesses.geojson");
  const layers = BUSINESS_LAYERS.map(({ id }) => committed.layers[index(id)]);
  assert.deepEqual(
    layers.map((layer) => layer.minzoom),
    [15, 16],
  );
  assert.ok(index("business") < index("poi_r20"), "OSM POIs win label collisions");
  for (const [kind, icon] of Object.entries(BUSINESS_ICONS)) {
    assert.ok(sprites[icon], `${kind} uses missing sprite ${icon}`);
    const drawn = layers.filter((layer) => evaluate(layer.filter, { kind }));
    assert.equal(drawn.length, 1, `${kind} is drawn by exactly one layer`);
  }

  const data = JSON.parse(readFileSync(join(output, "..", "data", "businesses.geojson"), "utf8"));
  assert.ok(data.features.length > 0);
  const stacked = new Map();
  for (const { properties, geometry } of data.features) {
    assert.ok(BUSINESS_ICONS[properties.kind], `unknown business kind ${properties.kind}`);
    assert.ok(properties.name, "every business has a name");
    const key = `${geometry.coordinates}`;
    stacked.set(key, (stacked.get(key) ?? 0) + 1);
  }
  assert.ok(Math.max(...stacked.values()) < 3, "shared city points are left off the map");
});
