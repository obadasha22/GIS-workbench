// Build the population density archive from the WorldPop Syria 2020 GeoTIFF.
// Usage: pnpm build:population
// Downloads the 113 MB GeoTIFF once (checked against sources.json when a checksum is pinned),
// renders people per km2 with scripts/basemap/raster_tiles.py, then packs
// apps/web/basemap/population.pmtiles.
import { spawnSync } from "node:child_process";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { bbox, cache, hashFile, log, pythonRuntime, root, sources } from "./lib.mjs";
import { populationArchive, readTileFiles, retry, writeArchive } from "./tiles.mjs";

const SIZE_BUDGET = 8 * 1024 * 1024;
const unionPath = join(root, "apps", "web", "public", "data", "damascus-rif-union.geojson");
const union = JSON.parse(readFileSync(unionPath, "utf8"));
const bounds = bbox(union.features.map((feature) => feature.geometry));
const worldpop = sources.worldpop;
const [minZoom, maxZoom] = worldpop.zooms;
const tif = join(cache, worldpop.file);
const work = join(cache, "work", "population-tiles");
const metaPath = join(root, "apps", "web", "basemap", "population.meta.json");
const userAgent = "damascus-gis-basemap/0.1 (+https://github.com/obadasha22/GIS)";

const runtime = pythonRuntime();
if (!runtime) {
  console.error(
    "Population tiles need Python with numpy and rasterio.\n" +
      "Create the local environment with:\n" +
      "  py -3.13 -m venv .cache/basemap/pyenv\n" +
      "  .cache/basemap/pyenv/Scripts/python -m pip install numpy rasterio\n" +
      "or set BASEMAP_PYTHON.",
  );
  process.exit(1);
}

if (!existsSync(tif)) {
  log(`population: downloading ${worldpop.url}`);
  await retry(async () => {
    const response = await fetch(worldpop.url, {
      headers: { "User-Agent": userAgent },
      signal: AbortSignal.timeout(600_000),
    });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    mkdirSync(dirname(tif), { recursive: true });
    const part = `${tif}.part`;
    await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
    renameSync(part, tif);
  });
}
const sha256 = await hashFile(tif);
if (worldpop.sha256 && sha256 !== worldpop.sha256)
  throw new Error(`WorldPop checksum ${sha256} does not match sources.json ${worldpop.sha256}`);
if (!worldpop.sha256) log(`population: pin "sha256": "${sha256}" in sources.json worldpop`);

rmSync(work, { recursive: true, force: true });
const result = spawnSync(
  runtime,
  [
    join(root, "scripts", "basemap", "raster_tiles.py"),
    "population",
    "--input",
    tif,
    "--union",
    unionPath,
    "--output",
    work,
    "--zooms",
    `${minZoom}-${maxZoom}`,
  ],
  { cwd: root, encoding: "utf8" },
);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
const summary = JSON.parse(result.stdout.trim().split(/\r?\n/).pop());

const tiles = readTileFiles(work, "webp");
const tileBytes = tiles.reduce((sum, tile) => sum + tile.data.length, 0);
const header = {
  minZoom,
  maxZoom,
  minLon: bounds[0],
  minLat: bounds[1],
  maxLon: bounds[2],
  maxLat: bounds[3],
  centerZoom: 9,
  centerLon: (bounds[0] + bounds[2]) / 2,
  centerLat: (bounds[1] + bounds[3]) / 2,
};
const metadata = {
  name: "population",
  format: "webp",
  tileSize: summary.tileSize,
  minzoom: minZoom,
  maxzoom: maxZoom,
  attribution: worldpop.attribution,
  source: worldpop.title,
  classes: summary.classes,
};
const packed = writeArchive(populationArchive, tiles, {
  header,
  metadata,
  tileType: "webp",
  tileCompression: "none",
});
if (packed.bytes > SIZE_BUDGET)
  throw new Error(`population archive is ${(packed.bytes / 2 ** 20).toFixed(1)} MiB, over 8 MiB`);

const meta = {
  id: "population-worldpop-2020",
  title: worldpop.title,
  archive: "apps/web/basemap/population.pmtiles",
  archiveBytes: packed.bytes,
  archiveSha256: await hashFile(populationArchive),
  format: "webp",
  tileSize: summary.tileSize,
  quality: summary.quality,
  zooms: worldpop.zooms,
  count: packed.tiles,
  bytes: tileBytes,
  bounds,
  unit: "people per km2",
  classes: summary.classes,
  source: worldpop.title,
  publisher: worldpop.publisher,
  license: worldpop.license,
  licenseUrl: worldpop.licenseUrl,
  attribution: worldpop.attribution,
  url: worldpop.url,
  sourceSha256: sha256,
  retrieved: worldpop.retrieved,
  union: "apps/web/public/data/damascus-rif-union.geojson",
  unionSha256: await hashFile(unionPath),
  built: new Date().toISOString().slice(0, 10),
};
writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
log(
  `wrote ${populationArchive} (${(packed.bytes / 2 ** 20).toFixed(2)} MiB, ` +
    `${packed.tiles} tiles) and ${metaPath}`,
);
