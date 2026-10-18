// Build the self-hosted Damascus + Rif Dimashq vector basemap.
// Usage: node scripts/basemap/build-basemap.mjs <tiles|measure|assets|unpack>
//   tiles    clip the pinned OSM extract to the buffered union with osmium, then run
//            Planetiler (OpenMapTiles profile) into .cache/basemap/work/basemap.pmtiles
//   measure  report the archive size and tiles per zoom
//   assets   write the self-hosted style, sprites and glyphs to apps/web/public/basemap
//   unpack   write z/x/y tiles and their index to apps/web/public/basemap/tiles
// Requires Java 21+ and either osmium on PATH or Docker. Run prepare-boundaries.mjs first.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname, join } from "node:path";
import buffer from "@turf/buffer";
import { gzipSync } from "fflate";
import { PMTiles } from "pmtiles";
import { cache, dataDir, ensureSource, hashFile, log, root, sources } from "./lib.mjs";

const work = join(cache, "work");
const archive = join(work, "basemap.pmtiles");
const output = join(root, "apps", "web", "public", "basemap");
const MAXZOOM = 14;
// Glyph ranges always shipped for Arabic/English labels: Latin, Greek/Cyrillic, Arabic and
// its supplements and presentation forms, general punctuation and letter-like symbols.
const BASE_RANGES = [
  0, 256, 512, 768, 1024, 1536, 1792, 2048, 7680, 8192, 8448, 64256, 64512, 64768, 65024,
];
// Small margin so features crossing the edge are kept; the map's edge mask hides the rest.
const CLIP_BUFFER_KM = 2;
const OSMIUM_IMAGE = "damascus-gis-osmium:trixie";

function run(command, args, options = {}) {
  log(`$ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status}`);
}

function available(command, args) {
  const result = spawnSync(command, args, { stdio: "ignore" });
  return !result.error && result.status === 0;
}

function writeClip() {
  const union = JSON.parse(readFileSync(join(dataDir, "damascus-rif-union.geojson"), "utf8"));
  const clip = buffer(union.features[0], CLIP_BUFFER_KM, { units: "kilometers" });
  if (!clip || !["Polygon", "MultiPolygon"].includes(clip.geometry.type))
    throw new Error("Buffering the union failed");
  writeFileSync(join(work, "clip.geojson"), JSON.stringify(clip));
  // Planetiler reads Osmosis .poly files: one section per ring, holes prefixed with "!".
  const polygons =
    clip.geometry.type === "Polygon" ? [clip.geometry.coordinates] : clip.geometry.coordinates;
  const lines = ["damascus-rif"];
  polygons.forEach((polygon, p) =>
    polygon.forEach((ring, r) => {
      lines.push(`${r ? "!" : ""}${p + 1}_${r}`);
      for (const [x, y] of ring) lines.push(`   ${x.toFixed(7)} ${y.toFixed(7)}`);
      lines.push("END");
    }),
  );
  lines.push("END");
  writeFileSync(join(work, "clip.poly"), `${lines.join("\n")}\n`);
}

function clipOsm(osm) {
  const args = (input, polygon, output) => [
    "extract",
    "--polygon",
    polygon,
    "--strategy",
    "smart",
    "--set-bounds",
    "--overwrite",
    "--output",
    output,
    input,
  ];
  if (available("osmium", ["--version"])) {
    run("osmium", args(osm, join(work, "clip.geojson"), join(work, "region.osm.pbf")));
    return;
  }
  if (!available("docker", ["version"]))
    throw new Error("osmium is not on PATH and Docker is not running");
  if (!available("docker", ["image", "inspect", OSMIUM_IMAGE]))
    run("docker", [
      "build",
      "--file",
      join(import.meta.dirname, "osmium.Dockerfile"),
      "--tag",
      OSMIUM_IMAGE,
      import.meta.dirname,
    ]);
  const inside = (file) => `/data/${file}`;
  run("docker", [
    "run",
    "--rm",
    "--volume",
    `${cache}:/data`,
    OSMIUM_IMAGE,
    ...args(inside(sources.osm.file), inside("work/clip.geojson"), inside("work/region.osm.pbf")),
  ]);
}

async function tiles() {
  mkdirSync(work, { recursive: true });
  const osm = await ensureSource(sources.osm);
  const jar = await ensureSource(sources.planetiler);
  const extra = {};
  for (const [name, source] of Object.entries(sources.planetilerSources))
    extra[name] = await ensureSource(source);
  if (!available("java", ["--version"])) throw new Error("Java 21+ is required for Planetiler");
  writeClip();
  clipOsm(osm);
  run(
    "java",
    [
      "-Xmx6g",
      "-jar",
      jar,
      `--osm_path=${join(work, "region.osm.pbf")}`,
      `--water_polygons_path=${extra.water_polygons}`,
      `--natural_earth_path=${extra.natural_earth}`,
      `--lake_centerlines_path=${extra.lake_centerlines}`,
      `--polygon=${join(work, "clip.poly")}`,
      `--maxzoom=${MAXZOOM}`,
      "--languages=ar,en",
      `--tmpdir=${join(work, "tmp")}`,
      `--output=${archive}`,
      "--force",
    ],
    { cwd: work },
  );
  await measure();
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

async function measure() {
  const perZoom = {};
  let bytes = 0;
  const header = await eachTile(archive, (z, _x, _y, data) => {
    perZoom[z] = (perZoom[z] ?? 0) + 1;
    bytes += data.byteLength;
  });
  const total = Object.values(perZoom).reduce((a, b) => a + b, 0);
  const size = statSync(archive).size;
  log(`archive ${(size / 2 ** 20).toFixed(2)} MiB (${size} bytes), limit 25 MiB per file`);
  log(
    `tiles ${total} (${(bytes / 2 ** 20).toFixed(2)} MiB of tile data); per zoom ${JSON.stringify(perZoom)}`,
  );
  log(`header bounds ${[header.minLon, header.minLat, header.maxLon, header.maxLat].join(", ")}`);
  const largest = [];
  await eachTile(archive, (z, x, y, data) => {
    largest.push([data.byteLength, `${z}/${x}/${y}`]);
  });
  largest.sort((a, b) => b[0] - a[0]);
  log(
    `largest tiles ${largest
      .slice(0, 5)
      .map(([b, t]) => `${t}=${(b / 1024).toFixed(0)}KiB`)
      .join(" ")}`,
  );
}

function varint(value) {
  const bytes = [];
  for (; value > 127; value >>>= 7) bytes.push((value & 127) | 128);
  bytes.push(value);
  return Buffer.from(bytes);
}

// Iterate the top-level fields of a protobuf message (only wire types 0, 1, 2 and 5 occur).
function* fields(bytes) {
  let pos = 0;
  const read = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = bytes[pos++];
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
  };
  while (pos < bytes.length) {
    const tag = read();
    const wire = tag & 7;
    if (wire === 0) yield { field: tag >>> 3, value: read() };
    else if (wire === 2) {
      const length = read();
      yield { field: tag >>> 3, bytes: bytes.subarray(pos, pos + length) };
      pos += length;
    } else if (wire === 1 || wire === 5) pos += wire === 1 ? 8 : 4;
    else throw new Error(`Unsupported protobuf wire type ${wire}`);
  }
}

/** String values of a Mapbox Vector Tile: Tile.layers(3) -> Layer.values(4) -> string_value(1). */
function tileStrings(bytes) {
  const strings = [];
  const decoder = new TextDecoder();
  for (const layer of fields(bytes))
    if (layer.field === 3)
      for (const value of fields(layer.bytes))
        if (value.field === 4)
          for (const part of fields(value.bytes))
            if (part.field === 1) strings.push(decoder.decode(part.bytes));
  return strings;
}

/** A valid glyph PBF without glyphs, so unused ranges never fall back to the SPA page. */
function emptyGlyphs(fontstack, range) {
  const text = (field, value) => {
    const bytes = Buffer.from(value);
    return Buffer.concat([Buffer.from([(field << 3) | 2]), varint(bytes.length), bytes]);
  };
  const stack = Buffer.concat([text(1, fontstack), text(2, range)]);
  return Buffer.concat([Buffer.from([0x0a]), varint(stack.length), stack]);
}

async function download(url, path) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, Buffer.from(await response.arrayBuffer()));
      return;
    } catch (error) {
      if (attempt >= 5) throw error;
      await new Promise((wait) => setTimeout(wait, 3000 * attempt));
    }
  }
}

function attribution() {
  return [
    '<a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>',
    '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
  ].join(" ");
}

async function assets() {
  const { source: file } = await fileSource(archive);
  const header = await new PMTiles(file).getHeader();
  rmSync(join(output, "fonts"), { recursive: true, force: true });
  rmSync(join(output, "sprites"), { recursive: true, force: true });
  mkdirSync(output, { recursive: true });

  const style = JSON.parse(readFileSync(await ensureSource(sources.style), "utf8"));
  const raster = Object.keys(style.sources).filter((id) => style.sources[id].type === "raster");
  for (const id of raster) delete style.sources[id];
  style.layers = style.layers.filter((layer) => !raster.includes(layer.source));
  style.name = "Damascus and Rif Dimashq (OpenFreeMap Liberty)";
  style.metadata = {
    "gis:source": `${sources.style.repo}@${sources.style.commit}`,
    "gis:license": sources.style.license,
  };
  // The app registers the "basemap" protocol, which serves the unpacked z/x/y tiles.
  style.sources.openmaptiles = {
    type: "vector",
    tiles: ["basemap://{z}/{x}/{y}"],
    minzoom: header.minZoom,
    maxzoom: header.maxZoom,
    bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
    attribution: attribution(),
  };
  style.glyphs = "/basemap/fonts/{fontstack}/{range}.pbf";
  style.sprite = "/basemap/sprites/ofm";
  writeFileSync(join(output, "style.json"), `${JSON.stringify(style)}\n`);

  for (const sprite of sources.sprites.files) {
    const path = await ensureSource(sprite);
    mkdirSync(join(output, "sprites"), { recursive: true });
    copyFileSync(path, join(output, "sprites", sprite.name));
  }

  // Ship real glyphs for the base ranges and every range used by strings in the tiles.
  const ranges = new Set(BASE_RANGES);
  await eachTile(archive, (_z, _x, _y, data) => {
    for (const text of tileStrings(new Uint8Array(data)))
      for (const char of text) ranges.add(Math.floor(char.codePointAt(0) / 256) * 256);
  });
  const used = [...ranges].filter((start) => start < 65536).sort((a, b) => a - b);
  log(`glyph ranges with real glyphs: ${used.map((start) => `${start}-${start + 255}`).join(" ")}`);
  for (const fontstack of sources.glyphs.fonts)
    for (let start = 0; start < 65536; start += 256) {
      const range = `${start}-${start + 255}`;
      const target = join(output, "fonts", fontstack, `${range}.pbf`);
      mkdirSync(dirname(target), { recursive: true });
      if (!ranges.has(start)) {
        writeFileSync(target, emptyGlyphs(fontstack, range));
        continue;
      }
      const cached = join(cache, "style", "fonts", fontstack, `${range}.pbf`);
      try {
        statSync(cached);
      } catch {
        await download(
          sources.glyphs.urlTemplate
            .replace("{fontstack}", encodeURIComponent(fontstack))
            .replace("{range}", range),
          cached,
        );
      }
      copyFileSync(cached, target);
    }
  log(`wrote style, ${sources.sprites.files.length} sprite files and ${3 * 256} glyph files`);
}

async function unpack() {
  const tilesDir = join(output, "tiles");
  rmSync(tilesDir, { recursive: true, force: true });
  const index = {};
  let files = 0;
  let bytes = 0;
  const header = await eachTile(archive, (z, x, y, data) => {
    const target = join(tilesDir, `${z}`, `${x}`, `${y}.pbf`);
    mkdirSync(dirname(target), { recursive: true });
    // mtime 0 keeps the gzip output byte-for-byte reproducible.
    const gz = gzipSync(new Uint8Array(data), { level: 9, mtime: 0 });
    writeFileSync(target, gz);
    files++;
    bytes += gz.byteLength;
    const column = ((index[z] ??= {})[x] ??= []);
    const last = column[column.length - 1];
    if (last && last[1] === y - 1) last[1] = y;
    else column.push([y, y]);
  });
  writeFileSync(
    join(tilesDir, "index.json"),
    `${JSON.stringify({
      minzoom: header.minZoom,
      maxzoom: header.maxZoom,
      bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
      archiveSha256: await hashFile(archive),
      tiles: index,
    })}\n`,
  );
  log(`unpacked ${files} tiles (${(bytes / 2 ** 20).toFixed(2)} MiB gzip) into ${tilesDir}`);
}

const command = process.argv[2];
if (command === "tiles") await tiles();
else if (command === "measure") await measure();
else if (command === "assets") await assets();
else if (command === "unpack") await unpack();
else {
  console.error("Usage: node scripts/basemap/build-basemap.mjs <tiles|measure|assets|unpack>");
  process.exitCode = 2;
}
