// Merge AI-detected building footprints from Overture Maps into the basemap's building layer.
// OpenStreetMap buildings from Planetiler stay as they are. Overture buildings from other
// sources (mostly Microsoft ML Buildings) are added where no OSM building covers their
// centroid, so newer OSM tracing always wins. Every building carries `source` ("osm",
// "microsoft", ...); the style draws them alike. Merging is idempotent: buildings added by an
// earlier run are replaced, not duplicated.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { VectorTile } from "@mapbox/vector-tile";
import { fromVectorTileJs } from "@maplibre/vt-pbf";
import { gunzipSync } from "fflate";
import { PbfReader } from "pbf";
import { PMTiles } from "pmtiles";
import { cache, log, sources } from "./lib.mjs";
import { eachTile, fileSource, writeArchive } from "./tiles.mjs";

// The style draws buildings from z13 (merged footprints) and extrudes them from z14.
export const BUILDING_ZOOMS = new Set([13, 14]);
const LAYER = "building";
const OSM_SOURCE = "OpenStreetMap";
// Planetiler's OpenMapTiles default for buildings without a height or level count.
const DEFAULT_HEIGHT = 5;
const FLOOR_HEIGHT = 3;
const SOURCE_KEYS = {
  [OSM_SOURCE]: "osm",
  "Microsoft ML Buildings": "microsoft",
  "Google Open Buildings": "google",
  "Esri Community Maps": "esri",
};
const GRID = 128;

export function sourceKey(name) {
  return SOURCE_KEYS[name] ?? String(name).toLowerCase().split(/\s+/)[0];
}

function readVarint(bytes, at) {
  let value = 0;
  let scale = 1;
  let byte;
  do {
    byte = bytes[at.pos++];
    value += (byte & 0x7f) * scale;
    scale *= 128;
  } while (byte & 0x80);
  return value;
}

function skipField(bytes, at, wire) {
  if (wire === 0) readVarint(bytes, at);
  else if (wire === 1) at.pos += 8;
  else if (wire === 2) at.pos += readVarint(bytes, at);
  else if (wire === 5) at.pos += 4;
  else throw new Error(`Unsupported protobuf wire type ${wire}`);
}

function layerName(layer) {
  const at = { pos: 0 };
  while (at.pos < layer.length) {
    const key = readVarint(layer, at);
    if (key === 0x0a) {
      const length = readVarint(layer, at);
      return new TextDecoder().decode(layer.subarray(at.pos, at.pos + length));
    }
    skipField(layer, at, key & 7);
  }
  return "";
}

/** Top-level fields of an MVT tile as raw bytes; layers (field 3) carry their name. */
export function rawFields(bytes) {
  const fields = [];
  const at = { pos: 0 };
  while (at.pos < bytes.length) {
    const start = at.pos;
    const key = readVarint(bytes, at);
    if (key === 0x1a) {
      const length = readVarint(bytes, at);
      const name = layerName(bytes.subarray(at.pos, at.pos + length));
      at.pos += length;
      fields.push({ name, bytes: bytes.subarray(start, at.pos) });
    } else {
      skipField(bytes, at, key & 7);
      fields.push({ name: undefined, bytes: bytes.subarray(start, at.pos) });
    }
  }
  return fields;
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

// Exterior rings have positive area in tile coordinates (y down); holes are negative.
function ringArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  return sum / 2;
}

function centroid(ring) {
  let area = 0;
  let x = 0;
  let y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j].x * ring[i].y - ring[i].x * ring[j].y;
    area += f;
    x += (ring[j].x + ring[i].x) * f;
    y += (ring[j].y + ring[i].y) * f;
  }
  return area ? { x: x / (3 * area), y: y / (3 * area) } : ring[0];
}

function contains(ring, { x, y }) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Grid index of exterior rings answering "is this point inside any of them?". */
function coverage(rings) {
  const cells = new Map();
  const cell = (cx, cy) => `${cx},${cy}`;
  for (const ring of rings) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const { x, y } of ring) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    for (let cx = Math.floor(minX / GRID); cx <= Math.floor(maxX / GRID); cx++)
      for (let cy = Math.floor(minY / GRID); cy <= Math.floor(maxY / GRID); cy++) {
        const key = cell(cx, cy);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(ring);
      }
  }
  return (point) =>
    (cells.get(cell(Math.floor(point.x / GRID), Math.floor(point.y / GRID))) ?? []).some((ring) =>
      contains(ring, point),
    );
}

function heights(properties, detailed) {
  if (!detailed) return {};
  const floors = Number(properties.num_floors);
  const height = Number(properties.height);
  return {
    render_height: height > 0 ? height : floors > 0 ? floors * FLOOR_HEIGHT : DEFAULT_HEIGHT,
    render_min_height: Number(properties.min_height) > 0 ? Number(properties.min_height) : 0,
  };
}

/**
 * Merge one tile. `base` and `overture` are uncompressed MVT bytes; `z` decides whether
 * heights are written (z14, like Planetiler). Layers other than `building` are copied
 * byte-for-byte. Returns the new tile and counts of exterior rings.
 */
export function mergeTile(base, overture, z) {
  const counts = { osm: 0, covered: 0, added: {} };
  const extra = overture && new VectorTile(new PbfReader(overture)).layers[LAYER];
  const fields = rawFields(base);
  const existing = fields.find((field) => field.name === LAYER);
  if (!extra && !existing) return { data: base, counts };

  const layer = existing && new VectorTile(new PbfReader(base)).layers[LAYER];
  const extent = layer?.extent ?? extra.extent;
  const features = [];
  const osmRings = [];
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i);
    // Buildings added by an earlier merge are rebuilt from Overture below.
    if (feature.properties.source !== undefined && feature.properties.source !== "osm") continue;
    const rings = feature.loadGeometry();
    for (const ring of rings)
      if (ringArea(ring) > 0) {
        osmRings.push(ring);
        counts.osm++;
      }
    features.push({
      id: feature.id,
      properties: { ...feature.properties, source: "osm" },
      rings,
    });
  }

  const covered = coverage(osmRings);
  const groups = new Map();
  const scale = extra ? extent / extra.extent : 1;
  for (let i = 0; i < (extra?.length ?? 0); i++) {
    const feature = extra.feature(i);
    const origin = feature.properties["@geometry_source"];
    if (feature.type !== 3 || origin === OSM_SOURCE) continue;
    const rings = feature.loadGeometry();
    if (scale !== 1)
      for (const ring of rings)
        for (const point of ring) {
          point.x = Math.round(point.x * scale);
          point.y = Math.round(point.y * scale);
        }
    const exterior = rings.filter((ring) => ringArea(ring) > 0);
    if (!exterior.length) continue;
    const largest = exterior.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
    if (covered(centroid(largest))) {
      counts.covered += exterior.length;
      continue;
    }
    const source = sourceKey(origin);
    const properties = { ...heights(feature.properties, z >= 14), source };
    const key = JSON.stringify(properties);
    if (!groups.has(key)) groups.set(key, { id: undefined, properties, rings: [] });
    groups.get(key).rings.push(...rings);
    counts.added[source] = (counts.added[source] ?? 0) + exterior.length;
  }
  // Same-property buildings share one multipolygon feature, as Planetiler stores OSM ones.
  features.push(...groups.values());

  const encoded = fromVectorTileJs({
    layers: {
      [LAYER]: {
        version: 2,
        name: LAYER,
        extent,
        length: features.length,
        feature: (i) => ({
          type: 3,
          id: features[i].id,
          properties: features[i].properties,
          extent,
          loadGeometry: () => features[i].rings,
        }),
      },
    },
  });
  const kept = fields.filter((field) => field.name !== LAYER).map((field) => field.bytes);
  return { data: concat([...kept, encoded]), counts };
}

function decompress(data) {
  const bytes = new Uint8Array(data);
  return bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
}

async function retry(task) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= 6) throw error;
      await new Promise((wait) => setTimeout(wait, 2000 * attempt));
    }
  }
}

/** Overture tile from the local cache, fetched with an HTTP range request when missing. */
async function overtureTile(remote, release, { z, x, y }) {
  const file = join(cache, "overture", release, `${z}`, `${x}`, `${y}.mvt`);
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

async function pool(items, limit, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

/**
 * Write `output`: the tiles of `input` with Overture buildings merged into z13–z14.
 * Returns z14 counts of exterior rings by source.
 */
export async function mergeBuildings(input, output) {
  const { release, url } = sources.overture;
  const remote = new PMTiles(url);
  const tiles = [];
  const header = await eachTile(input, (z, x, y, data) => {
    tiles.push({ z, x, y, data: new Uint8Array(data) });
  });
  const { handle, source } = await fileSource(input);
  let metadata;
  try {
    metadata = await new PMTiles(source).getMetadata();
  } finally {
    await handle.close();
  }

  const totals = { osm: 0, covered: 0, added: {} };
  const targets = tiles.filter((tile) => BUILDING_ZOOMS.has(tile.z));
  let done = 0;
  log(`merging Overture ${release} buildings into ${targets.length} tiles`);
  await pool(targets, 16, async (tile) => {
    const extra = await overtureTile(remote, release, tile);
    const { data, counts } = mergeTile(tile.data, extra, tile.z);
    tile.data = data;
    if (tile.z === 14) {
      totals.osm += counts.osm;
      totals.covered += counts.covered;
      for (const [key, n] of Object.entries(counts.added))
        totals.added[key] = (totals.added[key] ?? 0) + n;
    }
    if (++done % 500 === 0) log(`  ${done}/${targets.length} tiles`);
  });

  writeArchive(output, tiles, {
    header,
    metadata: { ...metadata, overture_release: release, building_sources: totals },
  });
  log(
    `z14 buildings: ${totals.osm} OSM, added ${JSON.stringify(totals.added)}, ` +
      `${totals.covered} skipped as already in OSM`,
  );
  return totals;
}
