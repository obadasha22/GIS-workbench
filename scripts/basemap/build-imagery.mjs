// Build the satellite imagery archive from EOxCloudless 2025 tiles.
// Usage: pnpm build:imagery [--dry-run]
// Downloads only the missing tiles that touch the region (z0-13, plus z14 over the map's
// opening view), then packs the JPEGs EOX serves, unchanged, into
// apps/web/basemap/imagery.pmtiles. --dry-run only counts the tiles.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { bbox, cache, hashFile, log, root, sources } from "./lib.mjs";
import { imageryArchive, pool, retry, tilesTouching, writeArchive } from "./tiles.mjs";

// GitHub refuses files over 100 MB; stay well under it.
const SIZE_BUDGET = 90 * 1024 * 1024;
const unionPath = join(root, "apps", "web", "public", "data", "damascus-rif-union.geojson");
const union = JSON.parse(readFileSync(unionPath, "utf8"));
const region = union.features[0];
const bounds = bbox(union.features.map((feature) => feature.geometry));
const imagery = sources.imagery;
const [minZoom, maxZoom] = imagery.zooms;
const detail = imagery.detail;
const cacheDir = join(cache, "imagery");
const metaPath = join(root, "apps", "web", "basemap", "imagery.meta.json");
const userAgent = "damascus-gis-basemap/0.1 (+https://github.com/obadasha22/GIS)";

const rings =
  region.geometry.type === "Polygon"
    ? region.geometry.coordinates
    : region.geometry.coordinates.flat();
const inside = (point) => booleanPointInPolygon(point, region);
const wanted = [];
for (let zoom = minZoom; zoom <= maxZoom; zoom++)
  wanted.push(...tilesTouching(bounds, zoom, rings, inside));
wanted.push(...tilesTouching(detail.bbox, detail.zoom, rings, inside));
for (const tile of wanted)
  tile.file = join(cacheDir, String(tile.z), String(tile.x), `${tile.y}.jpg`);

const isCached = (tile) => existsSync(tile.file) && statSync(tile.file).size > 0;
const missing = wanted.filter((tile) => !isCached(tile));
log(`imagery: ${missing.length} of ${wanted.length} tiles need downloading`);
if (process.argv.includes("--dry-run")) process.exit(0);

let done = 0;
async function download({ z, x, y, file }) {
  const url = imagery.urlTemplate
    .replace("{z}", String(z))
    .replace("{x}", String(x))
    .replace("{y}", String(y));
  const response = await fetch(url, {
    headers: { "User-Agent": userAgent, Accept: "image/jpeg" },
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  // A JPEG starts with FF D8; anything else is an error page, not a tile.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error(`Not a JPEG: ${url}`);
  mkdirSync(dirname(file), { recursive: true });
  const part = `${file}.part`;
  writeFileSync(part, bytes);
  renameSync(part, file);
  if (++done % 250 === 0) log(`imagery: ${done} of ${missing.length} downloaded`);
}

// A few requests at a time: the tiles come from EOX's free service.
await pool(missing, 4, (tile) => retry(() => download(tile)));
const absent = wanted.filter((tile) => !isCached(tile));
if (absent.length)
  throw new Error(`Still missing ${absent.length} imagery tiles, e.g. ${absent[0].file}`);
log(`imagery: ${missing.length} downloaded, ${wanted.length - missing.length} already cached`);

const tiles = wanted.map(({ z, x, y, file }) => ({ z, x, y, data: readFileSync(file) }));
const tileBytes = tiles.reduce((sum, tile) => sum + tile.data.length, 0);
const header = {
  minZoom,
  maxZoom: detail.zoom,
  minLon: bounds[0],
  minLat: bounds[1],
  maxLon: bounds[2],
  maxLat: bounds[3],
  centerZoom: 10,
  centerLon: (detail.bbox[0] + detail.bbox[2]) / 2,
  centerLat: (detail.bbox[1] + detail.bbox[3]) / 2,
};
const metadata = {
  name: "imagery",
  format: "jpg",
  tileSize: 256,
  minzoom: minZoom,
  maxzoom: detail.zoom,
  attribution: imagery.attribution,
  source: imagery.title,
  detail,
};
const packed = writeArchive(imageryArchive, tiles, {
  header,
  metadata,
  tileType: "jpeg",
  tileCompression: "none",
});
if (packed.bytes > SIZE_BUDGET)
  throw new Error(`imagery archive is ${(packed.bytes / 2 ** 20).toFixed(1)} MiB, over 90 MiB`);

const meta = {
  id: "imagery-eoxcloudless-2025",
  title: imagery.title,
  archive: "apps/web/basemap/imagery.pmtiles",
  archiveBytes: packed.bytes,
  archiveSha256: await hashFile(imageryArchive),
  format: "jpg",
  tileSize: 256,
  zooms: imagery.zooms,
  detail,
  count: packed.tiles,
  bytes: tileBytes,
  bounds,
  source: imagery.title,
  publisher: imagery.publisher,
  license: imagery.license,
  licenseUrl: imagery.licenseUrl,
  attribution: imagery.attribution,
  urlTemplate: imagery.urlTemplate,
  retrieved: imagery.retrieved,
  union: "apps/web/public/data/damascus-rif-union.geojson",
  unionSha256: await hashFile(unionPath),
  built: new Date().toISOString().slice(0, 10),
};
writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
log(
  `wrote ${imageryArchive} (${(packed.bytes / 2 ** 20).toFixed(2)} MiB, ` +
    `${packed.tiles} tiles) and ${metaPath}`,
);
