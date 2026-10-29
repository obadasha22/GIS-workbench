// Build the drone imagery archive from the OpenAerialMap sets in drone-sets.json.
// Usage: pnpm build:drone [--dry-run]
// Downloads only the missing tiles that touch each set's footprint, cuts them to it with
// scripts/basemap/raster_tiles.py (later sets over earlier ones), then packs
// apps/web/basemap/drone.pmtiles. --dry-run only counts the tiles.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  droneAttribution,
  droneBounds,
  droneSets,
  droneTiles,
  validateDroneSets,
} from "./drone.mjs";
import { cache, hashFile, log, pythonRuntime, root } from "./lib.mjs";
import { droneArchive, pool, readTileFiles, retry, writeArchive } from "./tiles.mjs";

// Each committed megabyte stays in the repository history; keep the archive small.
const SIZE_BUDGET = 40 * 1024 * 1024;
const work = join(cache, "work", "drone-tiles");
const metaPath = join(root, "apps", "web", "basemap", "drone.meta.json");
const userAgent = "damascus-gis-basemap/0.1 (+https://github.com/obadasha22/GIS)";

validateDroneSets(droneSets);
const { zooms, sets } = droneSets;
const wanted = sets.flatMap((set) =>
  droneTiles(set, zooms).map((tile) => ({
    ...tile,
    set,
    base: join(cache, "drone", set.id, String(tile.z), String(tile.x), String(tile.y)),
  })),
);
// OpenAerialMap sends JPEG inside a set and PNG with transparency on its edges; a tile it
// has no data for (404) is cached as an empty marker so it is not asked for again.
const CACHED = [".jpg", ".png", ".empty"];
const isCached = (tile) => CACHED.some((extension) => existsSync(`${tile.base}${extension}`));
const missing = wanted.filter((tile) => !isCached(tile));
log(`drone: ${missing.length} of ${wanted.length} tiles need downloading (${sets.length} sets)`);
if (process.argv.includes("--dry-run")) process.exit(0);

const runtime = pythonRuntime();
if (!runtime) {
  console.error(
    "Drone imagery needs Python with numpy and rasterio.\n" +
      "Create the local environment with:\n" +
      "  py -3.13 -m venv .cache/basemap/pyenv\n" +
      "  .cache/basemap/pyenv/Scripts/python -m pip install numpy rasterio\n" +
      "or set BASEMAP_PYTHON.",
  );
  process.exit(1);
}

let done = 0;
async function download({ z, x, y, set, base }) {
  const url = set.tms.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
  const response = await fetch(url, {
    headers: { "User-Agent": userAgent, Accept: "image/jpeg, image/png" },
    signal: AbortSignal.timeout(120_000),
  });
  mkdirSync(dirname(base), { recursive: true });
  if (response.status === 404) {
    writeFileSync(`${base}.empty`, "");
    return;
  }
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  // JPEG starts with FF D8 and PNG with 89 50; anything else is an error page, not a tile.
  const extension =
    bytes[0] === 0xff && bytes[1] === 0xd8
      ? ".jpg"
      : bytes[0] === 0x89 && bytes[1] === 0x50
        ? ".png"
        : "";
  if (!extension) throw new Error(`Not a JPEG or PNG: ${url}`);
  const file = `${base}${extension}`;
  const part = `${file}.part`;
  writeFileSync(part, bytes);
  renameSync(part, file);
  if (++done % 250 === 0) log(`drone: ${done} of ${missing.length} downloaded`);
}

// A few requests at a time: the tiles come from OpenAerialMap's free service.
await pool(missing, 4, (tile) => retry(() => download(tile)));
const absent = wanted.filter((tile) => !isCached(tile));
if (absent.length)
  throw new Error(`Still missing ${absent.length} drone tiles, e.g. ${absent[0].base}`);
log(`drone: ${missing.length} downloaded, ${wanted.length - missing.length} already cached`);

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const job = join(work, "job.json");
writeFileSync(
  job,
  JSON.stringify({
    sets: sets.map((set) => ({
      id: set.id,
      cache: join(cache, "drone", set.id),
      footprint: set.footprint,
    })),
  }),
);
const output = join(work, "tiles");
const result = spawnSync(
  runtime,
  [join(root, "scripts", "basemap", "raster_tiles.py"), "drone", "--job", job, "--output", output],
  { cwd: root, encoding: "utf8" },
);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
const summary = JSON.parse(result.stdout.trim().split(/\r?\n/).pop());

// The cache may hold tiles of zooms or sets no longer listed; pack only the wanted ones.
const expected = new Set(wanted.map(({ z, x, y }) => `${z}/${x}/${y}`));
const tiles = readTileFiles(output, "webp").filter((tile) =>
  expected.has(`${tile.z}/${tile.x}/${tile.y}`),
);
const tileBytes = tiles.reduce((sum, tile) => sum + tile.data.length, 0);
const bounds = droneBounds(sets);
const attribution = droneAttribution(sets);
const header = {
  minZoom: zooms[0],
  maxZoom: zooms[1],
  minLon: bounds[0],
  minLat: bounds[1],
  maxLon: bounds[2],
  maxLat: bounds[3],
  centerZoom: zooms[0],
  centerLon: (bounds[0] + bounds[2]) / 2,
  centerLat: (bounds[1] + bounds[3]) / 2,
};
const metadata = {
  name: "drone",
  format: "webp",
  tileSize: summary.tileSize,
  minzoom: zooms[0],
  maxzoom: zooms[1],
  attribution,
  sets: sets.map((set) => set.id),
};
const packed = writeArchive(droneArchive, tiles, {
  header,
  metadata,
  tileType: "webp",
  tileCompression: "none",
});
if (packed.bytes > SIZE_BUDGET)
  throw new Error(
    `drone archive is ${(packed.bytes / 2 ** 20).toFixed(1)} MiB, over 40 MiB; ` +
      "lower the top zoom in drone-sets.json",
  );

const meta = {
  id: "drone-openaerialmap",
  title: "OpenAerialMap drone imagery",
  archive: "apps/web/basemap/drone.pmtiles",
  archiveBytes: packed.bytes,
  archiveSha256: await hashFile(droneArchive),
  format: "webp",
  tileSize: summary.tileSize,
  quality: summary.quality,
  zooms,
  count: packed.tiles,
  bytes: tileBytes,
  bounds,
  attribution,
  sets: sets.map(
    ({ id, title, acquired, gsd, provider, license, licenseUrl, oamId, retrieved }) => ({
      id,
      title,
      acquired,
      gsd,
      provider,
      license,
      licenseUrl,
      oamId,
      retrieved,
    }),
  ),
  built: new Date().toISOString().slice(0, 10),
};
writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
log(
  `wrote ${droneArchive} (${(packed.bytes / 2 ** 20).toFixed(2)} MiB, ` +
    `${packed.tiles} tiles) and ${metaPath}`,
);
