import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { PMTiles, zxyToTileId } from "pmtiles";
import {
  fileSource,
  tileArchives,
  tilePath,
  tileRange,
  tilesInRange,
  tilesTouching,
  unpackTiles,
  writeArchive,
} from "./tiles.mjs";

const header = {
  minZoom: 0,
  maxZoom: 14,
  minLon: 35.79,
  minLat: 32.64,
  maxLon: 39.15,
  maxLat: 34.26,
  centerZoom: 8,
  centerLon: 36.3,
  centerLat: 33.5,
};

function fixture(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "damascus-pmtiles-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "test.pmtiles");
}

function folder(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "damascus-unpacked-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function read(t, file) {
  const { handle, source } = await fileSource(file);
  t.after(() => handle.close());
  return new PMTiles(source);
}

test("tiles, header and metadata survive a round trip", async (t) => {
  const file = fixture(t);
  const tiles = [
    { z: 0, x: 0, y: 0, data: new TextEncoder().encode("root") },
    { z: 14, x: 9846, y: 6573, data: new TextEncoder().encode("jaramana") },
    { z: 13, x: 4923, y: 3286, data: new TextEncoder().encode("z13") },
  ];
  writeArchive(file, tiles, { header, metadata: { name: "test", vector_layers: [] } });
  const archive = await read(t, file);
  const stored = await archive.getHeader();
  assert.equal(stored.specVersion, 3);
  assert.equal(stored.minZoom, 0);
  assert.equal(stored.maxZoom, 14);
  assert.equal(stored.tileCompression, 2);
  assert.equal(stored.tileType, 1);
  assert.equal(stored.clustered, true);
  assert.ok(Math.abs(stored.minLon - header.minLon) < 1e-6);
  assert.ok(Math.abs(stored.centerLat - header.centerLat) < 1e-6);
  assert.deepEqual(await archive.getMetadata(), { name: "test", vector_layers: [] });
  for (const tile of tiles) {
    const found = await archive.getZxy(tile.z, tile.x, tile.y);
    assert.deepEqual(new Uint8Array(found.data), tile.data, `${tile.z}/${tile.x}/${tile.y}`);
  }
  assert.equal(await archive.getZxy(14, 9846, 6574), undefined);
});

test("large archives use leaf directories and store repeated tiles once", async (t) => {
  const file = fixture(t);
  const tiles = [];
  // Gaps and irregular sizes keep the directory from compressing into the root limit.
  const size = (x, y) => 1 + ((x * 7919 + y * 104_729) % 4093);
  const data = (x, y) => new TextEncoder().encode(`${x}/${y};${"x".repeat(size(x, y))}`);
  for (let x = 0; x < 200; x++)
    for (let y = 0; y < 200; y++)
      tiles.push({ z: 14, x: 9700 + x * 3, y: 6500 + y * 2, data: data(x, y) });
  // A run of identical tiles is stored once and addressed with a run length.
  for (let x = 0; x < 64; x++)
    tiles.push({ z: 12, x: 2400 + x, y: 1640, data: new TextEncoder().encode("same") });
  const result = writeArchive(file, tiles, { header, metadata: {} });
  assert.equal(result.tiles, tiles.length);
  assert.equal(result.contents, 200 * 200 + 1);

  const archive = await read(t, file);
  const stored = await archive.getHeader();
  assert.ok(stored.leafDirectoryLength > 0, "expected leaf directories");
  assert.ok(stored.rootDirectoryOffset + stored.rootDirectoryLength <= 16_384);
  for (const [x, y] of [
    [0, 0],
    [199, 199],
    [57, 133],
  ]) {
    const found = await archive.getZxy(14, 9700 + x * 3, 6500 + y * 2);
    assert.deepEqual(new Uint8Array(found.data), data(x, y));
  }
  for (const x of [0, 31, 63]) {
    const found = await archive.getZxy(12, 2400 + x, 1640);
    assert.equal(new TextDecoder().decode(found.data), "same");
  }
});

test("tileRange covers the bounding box with no holes or duplicates", () => {
  const bbox = [35.816, 32.664, 39.125, 34.242];
  let previous = 0;
  for (let zoom = 5; zoom <= 11; zoom++) {
    const range = tileRange(bbox, zoom);
    assert.equal(range.count, range.width * range.height, `z${zoom} count`);
    assert.ok(range.count >= previous, `z${zoom} shrank`);
    assert.equal(range.width, range.maxX - range.minX + 1);
    assert.equal(range.height, range.maxY - range.minY + 1);
    const ids = new Set();
    const keys = new Set();
    for (const tile of tilesInRange(range)) {
      assert.ok(tile.x >= range.minX && tile.x <= range.maxX, `z${zoom} x outside`);
      assert.ok(tile.y >= range.minY && tile.y <= range.maxY, `z${zoom} y outside`);
      ids.add(zxyToTileId(tile.z, tile.x, tile.y));
      keys.add(`${tile.z}/${tile.x}/${tile.y}`);
    }
    assert.equal(keys.size, range.count, `z${zoom} has a hole`);
    assert.equal(ids.size, range.count, `z${zoom} tile ids are not unique`);
    previous = range.count;
  }
});

test("tileRange includes both tiles when an edge lands on a boundary", () => {
  const edges = tileRange([-180, -85.05112878, 0, 85.05112878], 1);
  assert.deepEqual(
    [edges.minX, edges.maxX, edges.minY, edges.maxY],
    [0, 1, 0, 1],
    "both halves of the world at z1",
  );
  assert.equal(edges.count, 4);

  const point = tileRange([0, 0, 0, 0], 1);
  assert.deepEqual([point.minX, point.minY, point.count], [1, 1, 1]);
  assert.throws(() => tileRange([1, 0, 0, 1], 1), /Invalid bounding box/);
});

test("each archive unpacks to its own folder and extension", () => {
  assert.deepEqual(
    {
      extension: tileArchives.basemap.extension,
      gzip: tileArchives.basemap.gzip,
      required: tileArchives.basemap.required,
    },
    { extension: "pbf", gzip: true, required: true },
  );
  for (const name of ["landcover", "terrain"]) {
    assert.equal(tileArchives[name].extension, "webp", `${name} extension`);
    assert.equal(tileArchives[name].gzip, false, `${name} is not gzipped`);
    assert.equal(tileArchives[name].required, false, `${name} is optional`);
    assert.equal(tileArchives[name].dir, path.join(path.dirname(tileArchives.basemap.dir), name));
  }
  assert.match(tilePath("basemap", 6, 38, 25), /6[\\/]38[\\/]25\.pbf$/);
  assert.match(
    tilePath("landcover", 6, 38, 25),
    /basemap[\\/]landcover[\\/]6[\\/]38[\\/]25\.webp$/,
  );
  assert.match(tilePath("terrain", 5, 19, 12), /basemap[\\/]terrain[\\/]5[\\/]19[\\/]12\.webp$/);
  assert.throws(() => tilePath("contours", 1, 0, 0), /Unknown tile archive/);
});

test("raster archives store raw WebP and unpack without gzip", async (t) => {
  const file = fixture(t);
  const dir = folder(t);
  const rasterHeader = {
    minZoom: 1,
    maxZoom: 1,
    minLon: -180,
    minLat: -85.05112878,
    maxLon: 180,
    maxLat: 85.05112878,
    centerZoom: 1,
    centerLon: 0,
    centerLat: 0,
  };
  const first = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
  const second = new Uint8Array([0x52, 0x49, 0x46, 0x46, 5, 6, 7, 8]);
  writeArchive(
    file,
    [
      { z: 1, x: 0, y: 0, data: first },
      { z: 1, x: 1, y: 0, data: second },
    ],
    {
      header: rasterHeader,
      metadata: { name: "test-raster", format: "webp" },
      tileType: "webp",
      tileCompression: "none",
    },
  );
  const archive = await read(t, file);
  const stored = await archive.getHeader();
  assert.equal(stored.tileType, 4);
  assert.equal(stored.tileCompression, 1);
  assert.deepEqual(new Uint8Array((await archive.getZxy(1, 0, 0)).data), first);

  await unpackTiles(file, dir, { extension: "webp", gzip: false });
  assert.deepEqual(new Uint8Array(readFileSync(path.join(dir, "1", "0", "0.webp"))), first);
  assert.deepEqual(new Uint8Array(readFileSync(path.join(dir, "1", "1", "0.webp"))), second);
  const index = JSON.parse(readFileSync(path.join(dir, "index.json"), "utf8"));
  assert.equal(index.count, 2);
  assert.equal(index.archiveSha256.length, 64);
});

test("imagery unpacks the raw JPEGs next to the other rasters", () => {
  const { imagery, basemap } = tileArchives;
  assert.deepEqual([imagery.extension, imagery.gzip, imagery.required], ["jpg", false, false]);
  assert.equal(imagery.dir, path.join(path.dirname(basemap.dir), "imagery"));
  assert.match(
    tilePath("imagery", 14, 9843, 6570),
    /basemap[\\/]imagery[\\/]14[\\/]9843[\\/]6570\.jpg$/,
  );
});

test("tilesTouching keeps the tiles a region reaches and drops the rest of its box", () => {
  const world = [-180, -85, 180, 85];
  const square = ([west, south, east, north]) => ({
    rings: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
    inside: ([lon, lat]) => lon >= west && lon <= east && lat >= south && lat <= north,
  });
  // Wholly inside the north-west quarter: no other tile holds a vertex or an inside corner.
  const small = square([-170, 10, -10, 80]);
  assert.deepEqual(
    tilesTouching(world, 1, small.rings, small.inside).map(({ x, y }) => [x, y]),
    [[0, 0]],
  );
  // The middle tiles hold no vertex of the region, but their corners are inside it.
  const large = square([-179, -84, 179, 84]);
  const reached = tilesTouching(world, 2, large.rings, large.inside);
  assert.equal(reached.length, 16);
  assert.ok(reached.some(({ x, y }) => x === 1 && y === 1));
});
