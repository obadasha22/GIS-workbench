// Shared PMTiles helpers for the basemap scripts. Only pmtiles and fflate are needed, so
// apps/web can unpack tiles before dev/build without the Planetiler toolchain.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "fflate";
import { PMTiles, zxyToTileId } from "pmtiles";
import { cache, hashFile, log, root } from "./lib.mjs";

// The committed archive is the single source of the served tiles.
export const archive = join(root, "apps", "web", "basemap", "damascus-rif.pmtiles");
export const output = join(root, "apps", "web", "public", "basemap");
export const tilesDir = join(output, "tiles");

/** Minimal pmtiles Source backed by a local file. */
export async function fileSource(path) {
  const handle = await open(path, "r");
  return {
    handle,
    source: {
      getKey: () => path,
      async getBytes(offset, length) {
        const data = Buffer.alloc(length);
        const { bytesRead } = await handle.read(data, 0, length, offset);
        return { data: data.buffer.slice(data.byteOffset, data.byteOffset + bytesRead) };
      },
    },
  };
}

/** Visit every stored tile of the archive within its header bounds. */
export async function eachTile(path, visit) {
  const { handle, source } = await fileSource(path);
  try {
    const pmtiles = new PMTiles(source);
    const header = await pmtiles.getHeader();
    for (let z = header.minZoom; z <= header.maxZoom; z++) {
      const n = 2 ** z;
      const tx = (lon) => Math.min(n - 1, Math.floor(((lon + 180) / 360) * n));
      const ty = (lat) => {
        const r = (lat * Math.PI) / 180;
        return Math.min(n - 1, Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n));
      };
      for (let x = tx(header.minLon); x <= tx(header.maxLon); x++)
        for (let y = ty(header.maxLat); y <= ty(header.minLat); y++) {
          const tile = await pmtiles.getZxy(z, x, y);
          if (tile) await visit(z, x, y, tile.data);
        }
    }
    return header;
  } finally {
    await handle.close();
  }
}

export function decompress(data) {
  const bytes = new Uint8Array(data);
  return bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
}

export async function retry(task) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= 6) throw error;
      await new Promise((wait) => setTimeout(wait, 2000 * attempt));
    }
  }
}

/**
 * A remote archive's tile from the cache folder `dir` (relative to the basemap cache), fetched
 * with an HTTP range request when missing. Missing tiles are cached as empty files.
 */
export async function cachedTile(remote, dir, { z, x, y }) {
  const file = join(cache, dir, `${z}`, `${x}`, `${y}.mvt`);
  if (existsSync(file)) {
    const cached = readFileSync(file);
    return cached.length ? new Uint8Array(cached) : undefined;
  }
  const tile = await retry(() => remote.getZxy(z, x, y));
  const data = tile ? decompress(tile.data) : new Uint8Array();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  return data.length ? data : undefined;
}

export async function pool(items, limit, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

const HEADER_BYTES = 127;
// Readers fetch the header and root directory in one 16 KiB request.
const ROOT_LIMIT = 16_384 - HEADER_BYTES;
const GZIP = 2;
const MVT = 1;

function writeVarint(bytes, value) {
  while (value >= 0x80) {
    bytes.push((value % 0x80) | 0x80);
    value = Math.floor(value / 0x80);
  }
  bytes.push(value);
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** PMTiles v3 directory: tile IDs as deltas, then run lengths, lengths and offsets. */
function serializeDirectory(entries) {
  const bytes = [];
  writeVarint(bytes, entries.length);
  let lastId = 0;
  for (const entry of entries) {
    writeVarint(bytes, entry.tileId - lastId);
    lastId = entry.tileId;
  }
  for (const entry of entries) writeVarint(bytes, entry.runLength);
  for (const entry of entries) writeVarint(bytes, entry.length);
  entries.forEach((entry, i) => {
    const previous = entries[i - 1];
    // 0 means "directly after the previous entry"; other offsets are stored plus one.
    const contiguous = previous && entry.offset === previous.offset + previous.length;
    writeVarint(bytes, contiguous ? 0 : entry.offset + 1);
  });
  return gzipSync(Uint8Array.from(bytes), { level: 9, mtime: 0 });
}

/** Root directory, plus leaf directories when the entries do not fit the root limit. */
function directories(entries) {
  const single = serializeDirectory(entries);
  if (single.length <= ROOT_LIMIT) return { rootDirectory: single, leaves: new Uint8Array() };
  for (let size = 4096; ; size *= 2) {
    const pointers = [];
    const leaves = [];
    let offset = 0;
    for (let i = 0; i < entries.length; i += size) {
      const leaf = serializeDirectory(entries.slice(i, i + size));
      pointers.push({ tileId: entries[i].tileId, offset, length: leaf.length, runLength: 0 });
      leaves.push(leaf);
      offset += leaf.length;
    }
    const rootDirectory = serializeDirectory(pointers);
    if (rootDirectory.length <= ROOT_LIMIT) return { rootDirectory, leaves: concat(leaves) };
  }
}

/**
 * Write a clustered PMTiles v3 archive of gzip-compressed vector tiles.
 * `tiles` holds { z, x, y, data } with uncompressed MVT bytes; identical tiles are stored once.
 * `header` supplies zooms, bounds and center (as returned by PMTiles.getHeader()).
 */
export function writeArchive(path, tiles, { header, metadata }) {
  const sorted = tiles
    .map((tile) => ({ ...tile, tileId: zxyToTileId(tile.z, tile.x, tile.y) }))
    .sort((a, b) => a.tileId - b.tileId);
  const entries = [];
  const contents = [];
  const stored = new Map();
  let dataLength = 0;
  for (const tile of sorted) {
    const data = gzipSync(new Uint8Array(tile.data), { level: 9, mtime: 0 });
    const key = createHash("sha256").update(data).digest("hex");
    let at = stored.get(key);
    if (!at) {
      at = { offset: dataLength, length: data.length };
      stored.set(key, at);
      contents.push(data);
      dataLength += data.length;
    }
    const last = entries[entries.length - 1];
    if (last && last.offset === at.offset && last.tileId + last.runLength === tile.tileId)
      last.runLength++;
    else entries.push({ tileId: tile.tileId, offset: at.offset, length: at.length, runLength: 1 });
  }
  const { rootDirectory, leaves } = directories(entries);
  const meta = gzipSync(new TextEncoder().encode(JSON.stringify(metadata)), {
    level: 9,
    mtime: 0,
  });
  const metadataOffset = HEADER_BYTES + rootDirectory.length;
  const leavesOffset = metadataOffset + meta.length;
  const dataOffset = leavesOffset + leaves.length;

  const head = new Uint8Array(HEADER_BYTES);
  const view = new DataView(head.buffer);
  head.set(new TextEncoder().encode("PMTiles"), 0);
  view.setUint8(7, 3);
  const u64 = [
    HEADER_BYTES,
    rootDirectory.length,
    metadataOffset,
    meta.length,
    leavesOffset,
    leaves.length,
    dataOffset,
    dataLength,
    sorted.length,
    entries.length,
    contents.length,
  ];
  u64.forEach((value, i) => view.setBigUint64(8 + i * 8, BigInt(value), true));
  view.setUint8(96, 1);
  view.setUint8(97, GZIP);
  view.setUint8(98, GZIP);
  view.setUint8(99, MVT);
  view.setUint8(100, header.minZoom);
  view.setUint8(101, header.maxZoom);
  const e7 = (degrees) => Math.round(degrees * 1e7);
  view.setInt32(102, e7(header.minLon), true);
  view.setInt32(106, e7(header.minLat), true);
  view.setInt32(110, e7(header.maxLon), true);
  view.setInt32(114, e7(header.maxLat), true);
  view.setUint8(118, header.centerZoom);
  view.setInt32(119, e7(header.centerLon), true);
  view.setInt32(123, e7(header.centerLat), true);

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, concat([head, rootDirectory, meta, leaves, ...contents]));
  return { tiles: sorted.length, entries: entries.length, contents: contents.length };
}

/** Number of unpacked tile files currently on disk. */
export function countTiles(dir = tilesDir) {
  try {
    return readdirSync(dir, { recursive: true }).filter((file) => String(file).endsWith(".pbf"))
      .length;
  } catch {
    return 0;
  }
}

/**
 * Write gzip-compressed z/x/y tiles and their index. Static assets ignore Range requests, so
 * the browser reads individual tiles; the index lets it skip tiles that do not exist instead
 * of receiving the SPA fallback page. index.json is written last, so an interrupted run is
 * detected and redone.
 */
export async function unpackTiles(source = archive, dir = tilesDir) {
  rmSync(dir, { recursive: true, force: true });
  const index = {};
  let count = 0;
  let bytes = 0;
  const header = await eachTile(source, (z, x, y, data) => {
    const target = join(dir, `${z}`, `${x}`, `${y}.pbf`);
    mkdirSync(dirname(target), { recursive: true });
    // mtime 0 keeps the gzip output byte-for-byte reproducible.
    const gz = gzipSync(new Uint8Array(data), { level: 9, mtime: 0 });
    writeFileSync(target, gz);
    count++;
    bytes += gz.byteLength;
    const column = ((index[z] ??= {})[x] ??= []);
    const last = column[column.length - 1];
    if (last && last[1] === y - 1) last[1] = y;
    else column.push([y, y]);
  });
  writeFileSync(
    join(dir, "index.json"),
    `${JSON.stringify({
      minzoom: header.minZoom,
      maxzoom: header.maxZoom,
      bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
      archiveSha256: await hashFile(source),
      count,
      tiles: index,
    })}\n`,
  );
  log(`unpacked ${count} tiles (${(bytes / 2 ** 20).toFixed(2)} MiB gzip) into ${dir}`);
}
