import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { PMTiles } from "pmtiles";
import { fileSource, writeArchive } from "./tiles.mjs";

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
