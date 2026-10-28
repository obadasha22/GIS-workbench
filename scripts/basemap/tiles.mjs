// Shared PMTiles helpers for the basemap scripts. Only pmtiles and fflate are needed, so
// apps/web can unpack tiles before dev/build without the Planetiler toolchain.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "fflate";
import { PMTiles, zxyToTileId } from "pmtiles";
import { cache, hashFile, log, root } from "./lib.mjs";

// The committed archives are the single source of the served tiles.
export const archive = join(root, "apps", "web", "basemap", "damascus-rif.pmtiles");
export const output = join(root, "apps", "web", "public", "basemap");
export const tilesDir = join(output, "tiles");
export const landcoverArchive = join(root, "apps", "web", "basemap", "landcover.pmtiles");
export const terrainArchive = join(root, "apps", "web", "basemap", "terrain.pmtiles");
export const imageryArchive = join(root, "apps", "web", "basemap", "imagery.pmtiles");
export const landcoverDir = join(output, "landcover");
export const terrainDir = join(output, "terrain");
export const imageryDir = join(output, "imagery");
export const droneArchive = join(root, "apps", "web", "basemap", "drone.pmtiles");
export const droneDir = join(output, "drone");
export const populationArchive = join(root, "apps", "web", "basemap", "population.pmtiles");
export const populationDir = join(output, "population");

/**
 * Every archived layer and how it lands on disk. The basemap keeps gzip-compressed
 * `.pbf` tiles; raster archives are already compressed, so they are written as `.webp`.
 * Missing raster archives only warn: the app still runs before they have been built.
 */
export const tileArchives = {
  basemap: {
    archive,
    dir: tilesDir,
    extension: "pbf",
    gzip: true,
    required: true,
    rebuild: "node scripts/basemap/build-basemap.mjs tiles",
  },
  landcover: {
    archive: landcoverArchive,
    dir: landcoverDir,
    extension: "webp",
    gzip: false,
    required: false,
    rebuild: "pnpm build:landcover",
  },
  terrain: {
    archive: terrainArchive,
    dir: terrainDir,
    extension: "webp",
    gzip: false,
    required: false,
    rebuild: "pnpm build:terrain",
  },
  // Satellite tiles stay the JPEGs EOX serves; only tiles touching the region exist, so the
  // browser checks the index before asking for one.
  imagery: {
    archive: imageryArchive,
    dir: imageryDir,
    extension: "jpg",
    gzip: false,
    required: false,
    rebuild: "pnpm build:imagery",
  },
  // OpenAerialMap drone sets cut to their footprints (transparent outside), as WebP.
  drone: {
    archive: droneArchive,
    dir: droneDir,
    extension: "webp",
    gzip: false,
    required: false,
    rebuild: "pnpm build:drone",
  },
  // WorldPop people per km2, only where the region has people above the first class.
  population: {
    archive: populationArchive,
    dir: populationDir,
    extension: "webp",
    gzip: false,
    required: false,
    rebuild: "pnpm build:population",
  },
};

/** Web Mercator tile column for a longitude at a zoom (inclusive clamping). */
export function lonToTile(lon, zoom) {
  const count = 2 ** zoom;
  return Math.min(count - 1, Math.max(0, Math.floor(((lon + 180) / 360) * count)));
}

/** Web Mercator tile row for a latitude at a zoom (inclusive clamping, north is row 0). */
export function latToTile(lat, zoom) {
  const count = 2 ** zoom;
  const radians = (lat * Math.PI) / 180;
  return Math.min(
    count - 1,
    Math.max(0, Math.floor(((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2) * count)),
  );
}

/** Inclusive tile range covering a [west, south, east, north] bounding box at one zoom. */
export function tileRange([west, south, east, north], zoom) {
  const box = [west, south, east, north];
  if (!box.every(Number.isFinite) || west > east || south > north)
    throw new Error(`Invalid bounding box ${JSON.stringify(box)}`);
  const minX = lonToTile(west, zoom);
  const maxX = lonToTile(east, zoom);
  const minY = latToTile(north, zoom);
  const maxY = latToTile(south, zoom);
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  return { zoom, minX, maxX, minY, maxY, width, height, count: width * height };
}

/** Walk every tile of a range, row-major, with no gaps. */
export function* tilesInRange(range) {
  for (let x = range.minX; x <= range.maxX; x++)
    for (let y = range.minY; y <= range.maxY; y++) yield { z: range.zoom, x, y };
}

/** Longitude and latitude of a tile's north-west corner (pass x + 1, y + 1 for south-east). */
export function tileCorner(z, x, y) {
  const count = 2 ** z;
  return [
    (x / count) * 360 - 180,
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / count))) * 180) / Math.PI,
  ];
}

/**
 * Tiles of `box` at `zoom` that touch the polygon area: a tile counts when it holds one of
 * the outline's vertices or one of its corners lies inside. A straight edge across a tile
 * always leaves a corner on the inside, so no touching tile is missed.
 * `inside([lon, lat])` tests a point against the same area.
 */
export function tilesTouching(box, zoom, rings, inside) {
  const range = tileRange(box, zoom);
  const withVertex = new Set();
  for (const ring of rings)
    for (const [lon, lat] of ring)
      withVertex.add(`${lonToTile(lon, zoom)}/${latToTile(lat, zoom)}`);
  const corners = new Map();
  const cornerInside = (x, y) => {
    const key = `${x}/${y}`;
    if (!corners.has(key)) corners.set(key, inside(tileCorner(zoom, x, y)));
    return corners.get(key);
  };
  return [...tilesInRange(range)].filter(
    ({ x, y }) =>
      withVertex.has(`${x}/${y}`) ||
      cornerInside(x, y) ||
      cornerInside(x + 1, y) ||
      cornerInside(x, y + 1) ||
      cornerInside(x + 1, y + 1),
  );
}

/** Absolute path where an archive's tile is unpacked. */
export function tilePath(name, z, x, y) {
  const profile = tileArchives[name];
  if (!profile) throw new Error(`Unknown tile archive ${name}`);
  return join(profile.dir, String(z), String(x), `${y}.${profile.extension}`);
}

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

// PMTiles v3 tile type and tile compression codes (header bytes 99 and 98).
export const TILE_TYPES = { mvt: 1, png: 2, jpeg: 3, webp: 4, avif: 5 };
export const TILE_COMPRESSION = { none: 1, gzip: 2, brotli: 3, zstd: 4 };

function tileTypeCode(value) {
  const code = typeof value === "string" ? TILE_TYPES[value] : value;
  if (code === undefined) throw new Error(`Unknown tile type ${value}`);
  return code;
}

function compressionCode(value) {
  const code = typeof value === "string" ? TILE_COMPRESSION[value] : value;
  if (code === undefined) throw new Error(`Unknown tile compression ${value}`);
  return code;
}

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
 * Write a clustered PMTiles v3 archive.
 * `tiles` holds { z, x, y, data } with uncompressed tile bytes; identical tiles are stored
 * once. `header` supplies zooms, bounds and center (as returned by PMTiles.getHeader()).
 * Vector archives keep the default gzip/MVT combination; raster archives pass
 * `tileType: "webp", tileCompression: "none"` so the already-compressed bytes are stored
 * as-is.
 */
export function writeArchive(path, tiles, options = {}) {
  const { header, metadata, tileType = MVT, tileCompression = GZIP } = options;
  const type = tileTypeCode(tileType);
  const compression = compressionCode(tileCompression);
  const sorted = tiles
    .map((tile) => ({ ...tile, tileId: zxyToTileId(tile.z, tile.x, tile.y) }))
    .sort((a, b) => a.tileId - b.tileId);
  const entries = [];
  const contents = [];
  const stored = new Map();
  let dataLength = 0;
  for (const tile of sorted) {
    // mtime 0 keeps gzip output byte-for-byte reproducible; raster tiles stay untouched.
    const data =
      compression === GZIP
        ? gzipSync(new Uint8Array(tile.data), { level: 9, mtime: 0 })
        : new Uint8Array(tile.data);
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
  view.setUint8(98, compression);
  view.setUint8(99, type);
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
  return {
    tiles: sorted.length,
    entries: entries.length,
    contents: contents.length,
    bytes: statSync(path).size,
  };
}

/** Number of unpacked tile files currently on disk for one archive. */
export function countTiles(dir = tilesDir, extension = "pbf") {
  try {
    const files = readdirSync(dir, { recursive: true });
    return files.filter((file) => String(file).endsWith(`.${extension}`)).length;
  } catch {
    return 0;
  }
}

/** Read `{z}/{x}/{y}.<extension>` files from a build folder as writeArchive input. */
export function readTileFiles(dir, extension = "pbf") {
  const pattern = new RegExp(`^(\\d+)[\\\\/](\\d+)[\\\\/](\\d+)\\.${extension}$`);
  const tiles = [];
  for (const file of readdirSync(dir, { recursive: true })) {
    const match = String(file).match(pattern);
    if (!match) continue;
    tiles.push({
      z: Number(match[1]),
      x: Number(match[2]),
      y: Number(match[3]),
      data: readFileSync(join(dir, String(file))),
    });
  }
  return tiles;
}

/**
 * Write z/x/y tiles and their index. Static assets ignore Range requests, so the browser
 * reads individual tiles; the index lets it skip tiles that do not exist instead of
 * receiving the SPA fallback page. Vector tiles are gzipped (today's behaviour); raster
 * tiles are written as-is. index.json is written last, so an interrupted run is detected
 * and redone.
 */
export async function unpackTiles(source = archive, dir = tilesDir, options = {}) {
  const { extension = "pbf", gzip = true } = options;
  rmSync(dir, { recursive: true, force: true });
  const index = {};
  let count = 0;
  let bytes = 0;
  const header = await eachTile(source, (z, x, y, payload) => {
    const target = join(dir, `${z}`, `${x}`, `${y}.${extension}`);
    mkdirSync(dirname(target), { recursive: true });
    const data = gzip
      ? gzipSync(new Uint8Array(payload), { level: 9, mtime: 0 })
      : new Uint8Array(payload);
    writeFileSync(target, data);
    count++;
    bytes += data.byteLength;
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
  const kind = gzip ? "gzip" : extension;
  log(`unpacked ${count} tiles (${(bytes / 2 ** 20).toFixed(2)} MiB ${kind}) into ${dir}`);
}

/**
 * Unpack one archive when its index does not match it. A missing required archive fails;
 * a missing optional raster archive only warns, so dev works before the rasters exist.
 */
export async function unpackIfChanged(name) {
  const profile = tileArchives[name];
  if (!profile) throw new Error(`Unknown tile archive ${name}`);
  if (!existsSync(profile.archive)) {
    if (profile.required)
      throw new Error(`Missing ${profile.archive}. Rebuild it with: ${profile.rebuild}`);
    log(`skipping ${name}: ${profile.archive} is missing (build it with ${profile.rebuild})`);
    return false;
  }
  const sha256 = await hashFile(profile.archive);
  let current;
  try {
    current = JSON.parse(readFileSync(join(profile.dir, "index.json"), "utf8"));
  } catch {
    current = undefined;
  }
  if (
    current?.archiveSha256 === sha256 &&
    current.count === countTiles(profile.dir, profile.extension)
  ) {
    log(`${name} tiles match the archive (${current.count} tiles)`);
    return false;
  }
  await unpackTiles(profile.archive, profile.dir, profile);
  return true;
}
