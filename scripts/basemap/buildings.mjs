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
  if (!name) return "unknown";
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

/** Grid index of exterior rings; returns candidate rings intersecting a bounding box. */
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
  return (minX, minY, maxX, maxY) => {
    const found = new Set();
    for (let cx = Math.floor(minX / GRID); cx <= Math.floor(maxX / GRID); cx++)
      for (let cy = Math.floor(minY / GRID); cy <= Math.floor(maxY / GRID); cy++)
        for (const ring of cells.get(cell(cx, cy)) ?? []) found.add(ring);
    return [...found];
  };
}

function bboxOf(ring) {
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
  return [minX, minY, maxX, maxY];
}

function verticesInside(ring, polygon) {
  let count = 0;
  for (const point of ring) if (contains(polygon, point)) count++;
  return count;
}

// Centroid-only matching misses offset duplicates. Requiring two interior vertices from
// either ring keeps shared walls from being treated as duplicates while catching real
// overlaps. This is deliberately an approximation, not a full polygon boolean.
function overlaps(a, b) {
  return verticesInside(a, b) >= 2 || verticesInside(b, a) >= 2;
}

function classification(query, footprint) {
  const [minX, minY, maxX, maxY] = bboxOf(footprint);
  const candidates = query(minX, minY, maxX, maxY);
  if (candidates.some((ring) => contains(ring, centroid(footprint)))) return "centroid";
  if (candidates.some((ring) => overlaps(footprint, ring))) return "overlap";
  return undefined;
}

const SEAM = 32;

// Overture tiles are clipped at tile edges. When a clipped footprint sits next to an OSM
// ring in the neighbouring tile, centroid and vertex tests cannot see the match. This
// conservative bounding-box check catches that seam case without touching footprints that
// are wholly inside the tile.
function seamHit(query, footprint) {
  const [minX, minY, maxX, maxY] = bboxOf(footprint);
  const clipped = minX <= 1 || minY <= 1 || maxX >= 4095 || maxY >= 4095;
  if (!clipped) return false;
  const candidates = query(minX - SEAM, minY - SEAM, maxX + SEAM, maxY + SEAM);
  return candidates.some((ring) => {
    const [a, b, c, d] = bboxOf(ring);
    return (
      Math.max(minX - SEAM, a) < Math.min(maxX + SEAM, c) &&
      Math.max(minY - SEAM, b) < Math.min(maxY + SEAM, d)
    );
  });
}

function heights(properties, detailed) {
  if (!detailed) return {};
  const floors = Number(properties.num_floors);
  const height = Number(properties.height);
  const known = height > 0 || floors > 0;
  return {
    render_height: height > 0 ? height : floors > 0 ? floors * FLOOR_HEIGHT : DEFAULT_HEIGHT,
    render_min_height: Number(properties.min_height) > 0 ? Number(properties.min_height) : 0,
    height_known: known,
    height_source: known ? String(properties["@height_source"] ?? "overture") : "fallback",
  };
}

/**
 * Merge one tile. `base` and `overture` are uncompressed MVT bytes; `z` decides whether
 * heights are written (z14, like Planetiler). Layers other than `building` are copied
 * byte-for-byte. Returns the new tile and counts of exterior rings.
 */
export function mergeTile(base, overture, z, neighborRings = []) {
  const counts = {
    osm: 0,
    covered: 0,
    coveredCentroid: 0,
    coveredOverlap: 0,
    seamCovered: 0,
    added: {},
  };
  const extra = overture && new VectorTile(new PbfReader(overture)).layers[LAYER];
  const fields = rawFields(base);
  const existing = fields.find((field) => field.name === LAYER);
  if (!extra && !existing) return { data: base, counts };

  const layer = existing && new VectorTile(new PbfReader(base)).layers[LAYER];
  const extent = layer?.extent ?? extra.extent;
  if (neighborRings.length && extent !== 4096)
    throw new Error(`Expected building extent 4096, got ${extent}`);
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
    const sourceId =
      feature.properties.source_id ?? (feature.id === undefined ? undefined : `osm:${feature.id}`);
    const properties = { ...feature.properties, source: "osm" };
    if (z >= 14) {
      if (sourceId !== undefined) properties.source_id = sourceId;
      properties.height_source = "planetiler";
      properties.height_known = false;
    }
    features.push({ id: feature.id, properties, rings });
  }

  const local = coverage(osmRings);
  const seam = coverage(neighborRings);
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
    let match;
    let seamMatch = false;
    for (const ring of exterior) {
      const localMatch = classification(local, ring);
      if (localMatch) {
        match = localMatch;
        break;
      }
      if (seamHit(seam, ring)) {
        match = "overlap";
        seamMatch = true;
        break;
      }
    }
    if (match) {
      counts.covered += exterior.length;
      if (match === "centroid") counts.coveredCentroid += exterior.length;
      else counts.coveredOverlap += exterior.length;
      if (seamMatch) counts.seamCovered += exterior.length;
      continue;
    }
    const source = sourceKey(origin);
    const sourceId = feature.properties.id ?? feature.id;
    const properties = { ...heights(feature.properties, z >= 14), source };
    if (sourceId !== undefined) properties.source_id = sourceId;
    if (z >= 14) {
      // Detail tiles keep one feature per Overture UUID so identity survives overzoom.
      features.push({ id: undefined, properties, rings });
    } else {
      const group = groups.get(source) ?? {
        id: undefined,
        properties: { source, source_count: 0 },
        rings: [],
      };
      if (group.properties.source_id === undefined && sourceId !== undefined)
        group.properties.source_id = sourceId;
      group.properties.source_count += 1;
      group.rings.push(...rings);
      groups.set(source, group);
    }
    counts.added[source] = (counts.added[source] ?? 0) + exterior.length;
  }
  // At z13 same-source buildings share one multipolygon feature, as Planetiler stores OSM ones.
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

  const totals = {
    osm: 0,
    covered: 0,
    coveredCentroid: 0,
    coveredOverlap: 0,
    seamCovered: 0,
    added: {},
  };
  const targets = tiles.filter((tile) => BUILDING_ZOOMS.has(tile.z));
  const byKey = new Map(tiles.map((tile) => [`${tile.z}/${tile.x}/${tile.y}`, tile]));
  const ringCache = new Map();

  function exteriorRings(tile) {
    const key = `${tile.z}/${tile.x}/${tile.y}`;
    if (ringCache.has(key)) return ringCache.get(key);
    const layer = new VectorTile(new PbfReader(tile.data)).layers[LAYER];
    const rings = [];
    if (layer) {
      if (layer.extent !== 4096)
        throw new Error(`Expected building extent 4096, got ${layer.extent}`);
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        if (feature.properties.source !== undefined && feature.properties.source !== "osm")
          continue;
        for (const ring of feature.loadGeometry()) if (ringArea(ring) > 0) rings.push(ring);
      }
    }
    ringCache.set(key, rings);
    return rings;
  }

  function neighborRings(tile) {
    const rings = [];
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1]) {
        if (!dx && !dy) continue;
        const neighbor = byKey.get(`${tile.z}/${tile.x + dx}/${tile.y + dy}`);
        if (!neighbor) continue;
        for (const ring of exteriorRings(neighbor))
          rings.push(ring.map((point) => ({ x: point.x + dx * 4096, y: point.y + dy * 4096 })));
      }
    return rings;
  }

  let done = 0;
  log(`merging Overture ${release} buildings into ${targets.length} tiles`);
  await pool(targets, 16, async (tile) => {
    const extra = await overtureTile(remote, release, tile);
    const { data, counts } = mergeTile(tile.data, extra, tile.z, neighborRings(tile));
    tile.data = data;
    if (tile.z === 14) {
      totals.osm += counts.osm;
      totals.covered += counts.covered;
      totals.coveredCentroid += counts.coveredCentroid;
      totals.coveredOverlap += counts.coveredOverlap;
      totals.seamCovered += counts.seamCovered;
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
      `${totals.covered} skipped as already in OSM ` +
      `(${totals.coveredCentroid} centroid, ${totals.coveredOverlap} overlap, ` +
      `${totals.seamCovered} seam)`,
  );
  return totals;
}
