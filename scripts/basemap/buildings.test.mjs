import assert from "node:assert/strict";
import { test } from "node:test";
import { VectorTile } from "@mapbox/vector-tile";
import { fromVectorTileJs } from "@maplibre/vt-pbf";
import { PbfReader } from "pbf";
import { PMTiles } from "pmtiles";
import { mergeTile, rawFields } from "./buildings.mjs";
import { archive, fileSource } from "./tiles.mjs";

// Closed square ring with positive (exterior) area in tile coordinates.
function square(x, y, size) {
  return [
    { x, y },
    { x: x + size, y },
    { x: x + size, y: y + size },
    { x, y: y + size },
    { x, y },
  ];
}

function encode(layers) {
  const out = {};
  for (const [name, features] of Object.entries(layers))
    out[name] = {
      version: 2,
      name,
      extent: 4096,
      length: features.length,
      feature: (i) => ({
        type: 3,
        id: undefined,
        properties: features[i].properties,
        extent: 4096,
        loadGeometry: () => features[i].rings,
      }),
    };
  return fromVectorTileJs({ layers: out });
}

function buildings(data) {
  const layer = new VectorTile(new PbfReader(data)).layers.building;
  return Array.from({ length: layer.length }, (_, i) => {
    const feature = layer.feature(i);
    // Decoded properties have a null prototype; copy them for deep equality.
    return { properties: { ...feature.properties }, rings: feature.loadGeometry().length };
  });
}

const base = encode({
  water: [{ properties: { class: "lake" }, rings: [square(3000, 3000, 500)] }],
  building: [
    { properties: { render_height: 5, render_min_height: 0 }, rings: [square(100, 100, 200)] },
  ],
});
const overture = encode({
  building: [
    { properties: { "@geometry_source": "OpenStreetMap" }, rings: [square(100, 100, 200)] },
    // Inside the OSM building: OSM wins.
    { properties: { "@geometry_source": "Microsoft ML Buildings" }, rings: [square(150, 150, 50)] },
    {
      properties: { "@geometry_source": "Microsoft ML Buildings" },
      rings: [square(1000, 1000, 80)],
    },
    {
      properties: { "@geometry_source": "Microsoft ML Buildings", height: 12 },
      rings: [square(2000, 2000, 80)],
    },
  ],
});

test("AI buildings fill gaps but never duplicate OSM buildings", () => {
  const { data, counts } = mergeTile(base, overture, 14);
  assert.deepEqual(counts, { osm: 1, covered: 1, added: { microsoft: 2 } });
  assert.deepEqual(buildings(data), [
    { properties: { render_height: 5, render_min_height: 0, source: "osm" }, rings: 1 },
    { properties: { render_height: 5, render_min_height: 0, source: "microsoft" }, rings: 1 },
    { properties: { render_height: 12, render_min_height: 0, source: "microsoft" }, rings: 1 },
  ]);
});

test("other layers are copied byte for byte", () => {
  const { data } = mergeTile(base, overture, 14);
  const before = rawFields(base).find((field) => field.name === "water").bytes;
  const after = rawFields(data).find((field) => field.name === "water").bytes;
  assert.deepEqual(after, before);
});

test("z13 buildings carry only their source, like Planetiler's z13 layer", () => {
  const { data } = mergeTile(base, overture, 13);
  const added = buildings(data).filter((feature) => feature.properties.source === "microsoft");
  assert.deepEqual(added, [{ properties: { source: "microsoft" }, rings: 2 }]);
});

test("merging an already merged tile changes nothing", () => {
  const once = mergeTile(base, overture, 14).data;
  assert.deepEqual(mergeTile(once, overture, 14).data, once);
});

test("tiles without buildings pass through unchanged", () => {
  const empty = encode({ water: [{ properties: {}, rings: [square(0, 0, 10)] }] });
  assert.equal(mergeTile(empty, undefined, 14).data, empty);
});

test("the committed basemap includes AI buildings in Jaramana", async (t) => {
  const { handle, source } = await fileSource(archive);
  t.after(() => handle.close());
  const tile = await new PMTiles(source).getZxy(14, 9846, 6573);
  const layer = new VectorTile(new PbfReader(new Uint8Array(tile.data))).layers.building;
  let rings = 0;
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    assert.ok(feature.properties.source, "every building has a source");
    rings += feature.loadGeometry().length;
  }
  // 55 OSM buildings before the merge; Overture 2026-09-23.1 adds about 1,350.
  assert.ok(rings >= 1000, `expected at least 1,000 building rings, got ${rings}`);
});
