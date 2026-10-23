// Extract the Overture places inside the region into the committed file
// apps/web/basemap/overture-places.json, which build-search.mjs merges after OpenStreetMap.
// It reads the release's places.pmtiles over HTTP range requests (tiles are cached under
// .cache/basemap/overture-places/<release>), because Overture deletes a release's files 60
// days after publishing it; the committed extract keeps the search rebuildable offline.
// Usage: node scripts/basemap/build-overture-places.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { VectorTile } from "@mapbox/vector-tile";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { PbfReader } from "pbf";
import { PMTiles } from "pmtiles";
import { bbox, dataDir, log, root, sources } from "./lib.mjs";
import { extract, MIN_CONFIDENCE, overturePlace } from "./overture-places.mjs";
import { cachedTile, pool } from "./tiles.mjs";

// The places archive stores every place at z14 only.
const ZOOM = 14;

const region = JSON.parse(readFileSync(join(dataDir, "damascus-rif-union.geojson"), "utf8"))
  .features[0];
const [west, south, east, north] = bbox([region.geometry]);
const n = 2 ** ZOOM;
const tileX = (lon) => Math.floor(((lon + 180) / 360) * n);
const tileY = (lat) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n);
};
const tiles = [];
for (let x = tileX(west); x <= tileX(east); x++)
  for (let y = tileY(north); y <= tileY(south); y++) tiles.push({ z: ZOOM, x, y });

const { release, url } = sources.overturePlaces;
const remote = new PMTiles(url);
const seen = new Set();
const places = [];
const dropped = {};
let done = 0;
log(`reading Overture ${release} places from ${tiles.length} z${ZOOM} tiles`);
await pool(tiles, 24, async (tile) => {
  const data = await cachedTile(remote, join("overture-places", release), tile);
  if (++done % 2000 === 0) log(`  ${done}/${tiles.length} tiles`);
  const layer = data && new VectorTile(new PbfReader(data)).layers.place;
  for (let i = 0; layer && i < layer.length; i++) {
    const feature = layer.feature(i);
    // Points near a tile edge repeat in the neighbouring tile's buffer.
    const id = String(feature.properties.id);
    if (seen.has(id)) continue;
    const { geometry } = feature.toGeoJSON(tile.x, tile.y, tile.z);
    if (geometry.type !== "Point" || !booleanPointInPolygon(geometry.coordinates, region)) continue;
    seen.add(id);
    const place = overturePlace(feature.properties);
    if (place.drop) {
      dropped[place.drop] = (dropped[place.drop] ?? 0) + 1;
      continue;
    }
    const round = (v) => Math.round(v * 1e5) / 1e5;
    places.push({ ...place, point: geometry.coordinates.map(round) });
  }
});

places.sort((a, b) => a.id.localeCompare(b.id));
const tally = (key) =>
  Object.fromEntries(
    Object.entries(
      places.reduce((counts, p) => ({ ...counts, [p[key]]: (counts[p[key]] ?? 0) + 1 }), {}),
    ).sort((a, b) => b[1] - a[1]),
  );
writeFileSync(
  extract,
  `${JSON.stringify({
    version: 1,
    notice:
      "Businesses and facilities for the place search. Listings come from public pages and may be out of date; positions are approximate. Contact details are not kept.",
    generatedBy: "scripts/basemap/build-overture-places.mjs",
    source: sources.overturePlaces,
    minConfidence: MIN_CONFIDENCE,
    counts: {
      inRegion: seen.size,
      kept: places.length,
      dropped,
      byKind: tally("kind"),
      byDataset: tally("dataset"),
    },
    places,
  })}\n`,
);
log(`${places.length} of ${seen.size} places kept -> ${relative(root, extract)}`);
log(`dropped: ${JSON.stringify(dropped)}`);
