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
        id: features[i].id,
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
    {
      id: 123,
      properties: { render_height: 5, render_min_height: 0 },
      rings: [square(100, 100, 200)],
    },
  ],
});
const overture = encode({
  building: [
    {
      properties: { id: "osm-skip", "@geometry_source": "OpenStreetMap" },
      rings: [square(100, 100, 200)],
    },
    // Inside the OSM building: OSM wins.
    {
      properties: { id: "nested", "@geometry_source": "Microsoft ML Buildings" },
      rings: [square(150, 150, 50)],
    },
    {
      properties: { id: "gap", "@geometry_source": "Microsoft ML Buildings" },
      rings: [square(1000, 1000, 80)],
    },
    {
      properties: { id: "tall", "@geometry_source": "Microsoft ML Buildings", height: 12 },
      rings: [square(2000, 2000, 80)],
    },
  ],
});

test("AI buildings fill gaps but never duplicate OSM buildings", () => {
  const { data, counts } = mergeTile(base, overture, 14);
  assert.deepEqual(counts, {
    osm: 1,
    covered: 1,
    coveredCentroid: 1,
    coveredOverlap: 0,
    seamCovered: 0,
    added: { microsoft: 2 },
  });
  assert.deepEqual(buildings(data), [
    {
      properties: {
        render_height: 5,
        render_min_height: 0,
        source: "osm",
        source_id: "osm:123",
        height_source: "planetiler",
        height_known: false,
      },
      rings: 1,
    },
    {
      properties: {
        render_height: 5,
        render_min_height: 0,
        height_known: false,
        height_source: "fallback",
        source: "microsoft",
        source_id: "gap",
      },
      rings: 1,
    },
    {
      properties: {
        render_height: 12,
        render_min_height: 0,
        height_known: true,
        height_source: "overture",
        source: "microsoft",
        source_id: "tall",
      },
      rings: 1,
    },
  ]);
});

test("offset duplicates are caught by vertex overlap, not just centroids", () => {
  const shifted = encode({
    building: [
      {
        properties: { id: "offset", "@geometry_source": "Microsoft ML Buildings" },
        rings: [square(280, 150, 80)],
      },
    ],
  });
  const { counts } = mergeTile(base, shifted, 14);
  assert.equal(counts.covered, 1);
  assert.equal(counts.coveredCentroid, 0);
  assert.equal(counts.coveredOverlap, 1);
  assert.deepEqual(counts.added, {});
});

test("clipped footprints at a tile seam use neighbour coverage", () => {
  const empty = encode({ water: [{ properties: {}, rings: [square(0, 0, 10)] }] });
  const clipped = encode({
    building: [
      {
        properties: { id: "seam", "@geometry_source": "Microsoft ML Buildings" },
        rings: [square(4000, 1000, 96)],
      },
    ],
  });
  const neighbour = square(0, 1000, 96).map(({ x, y }) => ({ x: x + 4096, y }));
  const { counts } = mergeTile(empty, clipped, 14, [neighbour]);
  assert.equal(counts.covered, 1);
  assert.equal(counts.seamCovered, 1);
  assert.deepEqual(counts.added, {});
});

test("other layers are copied byte for byte", () => {
  const { data } = mergeTile(base, overture, 14);
  const before = rawFields(base).find((field) => field.name === "water").bytes;
  const after = rawFields(data).find((field) => field.name === "water").bytes;
  assert.deepEqual(after, before);
});

test("z13 buildings stay grouped and only carry source plus a representative id", () => {
  const { data } = mergeTile(base, overture, 13);
  const added = buildings(data).filter((feature) => feature.properties.source === "microsoft");
  assert.deepEqual(added, [
    { properties: { source: "microsoft", source_count: 2, source_id: "gap" }, rings: 2 },
  ]);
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
  let withId = 0;
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    assert.ok(feature.properties.source, "every building has a source");
    assert.equal(typeof feature.properties.height_known, "boolean");
    if (feature.properties.source_id) withId++;
    rings += feature.loadGeometry().length;
  }
  // 55 OSM buildings before the merge; Overture 2026-09-23.1 adds about 1,350.
  assert.ok(rings >= 1000, `expected at least 1,000 building rings, got ${rings}`);
  assert.ok(withId > 0, "merged buildings preserve source ids");
});
