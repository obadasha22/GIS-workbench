// Build the raster land-cover archive from the pinned ESA WorldCover tiles.
// Usage: pnpm build:landcover
// Requires Python 3.11+ with numpy and rasterio, or the local .cache/basemap/pyenv.
import { spawnSync } from "node:child_process";
import { rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cache, ensureSource, hashFile, log, pythonRuntime, root, sources } from "./lib.mjs";
import { landcoverArchive, readTileFiles, writeArchive } from "./tiles.mjs";

const union = join(root, "apps", "web", "public", "data", "damascus-rif-union.geojson");
const work = join(cache, "work", "landcover-tiles");
const metaPath = join(root, "apps", "web", "basemap", "landcover.meta.json");

for (const tile of sources.worldcover.tiles) await ensureSource(tile);

const runtime = pythonRuntime();
if (!runtime) {
  console.error(
    "Land cover needs Python with numpy and rasterio.\n" +
      "Create the local environment with:\n" +
      "  py -3.13 -m venv .cache/basemap/pyenv\n" +
      "  .cache/basemap/pyenv/Scripts/python -m pip install numpy rasterio\n" +
      "or set WORLDCOVER_PYTHON.",
  );
  process.exit(1);
}

// A full rebuild keeps the packed archive free of tiles from an earlier palette or zoom set.
rmSync(work, { recursive: true, force: true });
const result = spawnSync(
  runtime,
  [
    join(root, "scripts", "basemap", "raster_tiles.py"),
    "landcover",
    "--cache",
    cache,
    "--sources",
    join(root, "scripts", "basemap", "sources.json"),
    "--union",
    union,
    "--output",
    work,
    "--zooms",
    "6-11",
    "--tile-size",
    "512",
    "--quality",
    "80",
  ],
  { cwd: root, encoding: "utf8" },
);
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

const summary = JSON.parse(result.stdout.trim().split(/\r?\n/).pop());
const tiles = readTileFiles(work, "webp");
if (tiles.length !== summary.tiles)
  throw new Error(`Expected ${summary.tiles} land-cover tiles, found ${tiles.length}`);

const header = {
  minZoom: summary.minzoom,
  maxZoom: summary.maxzoom,
  minLon: summary.bounds[0],
  minLat: summary.bounds[1],
  maxLon: summary.bounds[2],
  maxLat: summary.bounds[3],
  centerZoom: Math.min(summary.maxzoom, 8),
  centerLon: summary.center[0],
  centerLat: summary.center[1],
};
const metadata = {
  name: "landcover",
  format: "webp",
  encoding: "rgba",
  tileSize: summary.tileSize,
  minzoom: summary.minzoom,
  maxzoom: summary.maxzoom,
  attribution: sources.worldcover.attribution,
  palette: summary.palette,
  source: sources.worldcover.title,
};
const options = { header, metadata, tileType: "webp", tileCompression: "none" };
const packed = writeArchive(landcoverArchive, tiles, options);

const meta = {
  id: "worldcover-2021-v200-raster",
  title: "ESA WorldCover 2021 v200 raster land-cover tiles",
  archive: "apps/web/basemap/landcover.pmtiles",
  archiveBytes: packed.bytes,
  archiveSha256: await hashFile(landcoverArchive),
  format: "webp",
  tileSize: summary.tileSize,
  zooms: summary.zooms,
  minzoom: summary.minzoom,
  maxzoom: summary.maxzoom,
  count: summary.tiles,
  bytes: summary.bytes,
  quality: summary.quality,
  bounds: summary.bounds,
  palette: summary.palette,
  classNames: summary.classNames,
  source: sources.worldcover.title,
  publisher: sources.worldcover.publisher,
  license: sources.worldcover.license,
  licenseUrl: sources.worldcover.licenseUrl,
  attribution: sources.worldcover.attribution,
  retrieved: sources.worldcover.retrieved,
  sources: sources.worldcover.tiles.map((tile) => ({
    tile: tile.tile,
    url: tile.url,
    file: tile.file,
    bytes: statSync(join(cache, tile.file)).size,
    sha256: tile.sha256,
  })),
  union: "apps/web/public/data/damascus-rif-union.geojson",
  unionSha256: await hashFile(union),
  built: new Date().toISOString().slice(0, 10),
};
writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
log(
  `wrote ${landcoverArchive} (${(packed.bytes / 2 ** 20).toFixed(2)} MiB, ` +
    `${packed.tiles} tiles) and ${metaPath}`,
);
