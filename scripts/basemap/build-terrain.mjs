// Build the terrain (DEM) archive from Mapzen/Tilezen Terrarium tiles.
// Usage: pnpm build:terrain
// Downloads only the missing tiles, re-encodes them as lossless WebP with
// scripts/basemap/raster_tiles.py, then packs apps/web/basemap/terrain.pmtiles.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { bbox, cache, hashFile, log, pythonRuntime, root, sources } from "./lib.mjs";
import {
  pool,
  readTileFiles,
  retry,
  terrainArchive,
  tileRange,
  tilesInRange,
  writeArchive,
} from "./tiles.mjs";

const SIZE_BUDGET = 8 * 1024 * 1024;
const unionPath = join(root, "apps", "web", "public", "data", "damascus-rif-union.geojson");
const union = JSON.parse(readFileSync(unionPath, "utf8"));
const bounds = bbox(union.features.map((feature) => feature.geometry));
const terrain = sources.terrain;
const [minZoom, maxZoom] = terrain.zooms;
const cacheDir = join(cache, "terrain");
const work = join(cache, "work", "terrain-tiles");
const roundedWork = join(cache, "work", "terrain-tiles-rounded");
const metaPath = join(root, "apps", "web", "basemap", "terrain.meta.json");
const userAgent = "damascus-gis-basemap/0.1 (+https://github.com/obadasha22/GIS)";

const runtime = pythonRuntime();
if (!runtime) {
  console.error(
    "Terrain needs Python with numpy and rasterio.\n" +
      "Create the local environment with:\n" +
      "  py -3.13 -m venv .cache/basemap/pyenv\n" +
      "  .cache/basemap/pyenv/Scripts/python -m pip install numpy rasterio\n" +
      "or set WORLDCOVER_PYTHON.",
  );
  process.exit(1);
}

const wanted = [];
for (let zoom = minZoom; zoom <= maxZoom; zoom++) {
  for (const tile of tilesInRange(tileRange(bounds, zoom))) {
    const file = join(cacheDir, String(tile.z), String(tile.x), `${tile.y}.png`);
    wanted.push({ ...tile, file });
  }
}
const isCached = (tile) => existsSync(tile.file) && statSync(tile.file).size > 0;
const missing = wanted.filter((tile) => !isCached(tile));
log(`terrain: ${missing.length} of ${wanted.length} tiles need downloading`);

async function download({ z, x, y, file }) {
  const url = terrain.urlTemplate
    .replace("{z}", String(z))
    .replace("{x}", String(x))
    .replace("{y}", String(y));
  const response = await fetch(url, {
    headers: { "User-Agent": userAgent, Accept: "image/png" },
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  mkdirSync(dirname(file), { recursive: true });
  const part = `${file}.part`;
  writeFileSync(part, bytes);
  renameSync(part, file);
}

await pool(missing, 5, (tile) => retry(() => download(tile)));
const absent = wanted.filter((tile) => !isCached(tile));
if (absent.length)
  throw new Error(`Still missing ${absent.length} terrain tiles, e.g. ${absent[0].file}`);
log(`terrain: ${missing.length} downloaded, ${wanted.length - missing.length} already cached`);

function render(roundMetres, output) {
  rmSync(output, { recursive: true, force: true });
  const args = [
    join(root, "scripts", "basemap", "raster_tiles.py"),
    "terrain",
    "--input",
    cacheDir,
    "--output",
    output,
    "--zooms",
    `${minZoom}-${maxZoom}`,
    "--tile-size",
    "256",
  ];
  if (roundMetres) args.push("--round-metres");
  const result = spawnSync(runtime, args, { cwd: root, encoding: "utf8" });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  return JSON.parse(result.stdout.trim().split(/\r?\n/).pop());
}

function pack(summary, output, rounded) {
  // The cache may predate this bounding box; pack only the tiles the header claims.
  const expected = new Set(wanted.map(({ z, x, y }) => `${z}/${x}/${y}`));
  const tiles = readTileFiles(output, "webp").filter((tile) =>
    expected.has(`${tile.z}/${tile.x}/${tile.y}`),
  );
  if (tiles.length !== wanted.length)
    throw new Error(`Expected ${wanted.length} terrain tiles, found ${tiles.length}`);
  const tileBytes = tiles.reduce((sum, tile) => sum + tile.data.length, 0);
  const header = {
    minZoom: summary.minzoom,
    maxZoom: summary.maxzoom,
    minLon: bounds[0],
    minLat: bounds[1],
    maxLon: bounds[2],
    maxLat: bounds[3],
    centerZoom: Math.min(summary.maxzoom, 8),
    centerLon: (bounds[0] + bounds[2]) / 2,
    centerLat: (bounds[1] + bounds[3]) / 2,
  };
  const metadata = {
    name: "terrain",
    format: "webp",
    encoding: "terrarium",
    tileSize: summary.tileSize,
    minzoom: summary.minzoom,
    maxzoom: summary.maxzoom,
    attribution: terrain.attribution,
    rounded,
    source: terrain.title,
  };
  const options = { header, metadata, tileType: "webp", tileCompression: "none" };
  const packed = writeArchive(terrainArchive, tiles, options);
  return { ...packed, tileBytes };
}

let summary = render(false, work);
let packed = pack(summary, work, false);
const initialBytes = packed.bytes;
let rounded = false;
if (packed.bytes > SIZE_BUDGET) {
  log(
    `terrain archive is ${(packed.bytes / 2 ** 20).toFixed(2)} MiB, over the 8 MiB budget; ` +
      "rerunning with --round-metres",
  );
  rounded = true;
  summary = render(true, roundedWork);
  packed = pack(summary, roundedWork, true);
  log(`terrain archive with rounded metres is ${(packed.bytes / 2 ** 20).toFixed(2)} MiB`);
  if (packed.bytes > SIZE_BUDGET)
    log("warning: still over 8 MiB; consider dropping z11 as the last resort in the plan");
}

const meta = {
  id: "terrain-terrarium",
  title: terrain.title,
  archive: "apps/web/basemap/terrain.pmtiles",
  archiveBytes: packed.bytes,
  archiveSha256: await hashFile(terrainArchive),
  format: "webp",
  encoding: "terrarium",
  tileSize: summary.tileSize,
  zooms: summary.zooms,
  minzoom: summary.minzoom,
  maxzoom: summary.maxzoom,
  count: packed.tiles,
  bytes: packed.tileBytes,
  lossless: true,
  roundedMetres: rounded,
  initialArchiveBytes: initialBytes,
  bounds,
  source: terrain.title,
  publisher: terrain.publisher,
  license: terrain.license,
  licenseUrl: terrain.licenseUrl,
  attribution: terrain.attribution,
  urlTemplate: terrain.urlTemplate,
  retrieved: terrain.retrieved,
  union: "apps/web/public/data/damascus-rif-union.geojson",
  unionSha256: await hashFile(unionPath),
  built: new Date().toISOString().slice(0, 10),
};
writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
log(
  `wrote ${terrainArchive} (${(packed.bytes / 2 ** 20).toFixed(2)} MiB, ` +
    `${packed.tiles} tiles) and ${metaPath}`,
);
