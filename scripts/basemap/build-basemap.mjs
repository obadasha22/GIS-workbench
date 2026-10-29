// Build the self-hosted Damascus + Rif Dimashq vector basemap.
// Usage: node scripts/basemap/build-basemap.mjs <tiles|buildings|measure|assets|unpack>
//   tiles     clip the pinned OSM extract to the buffered union with osmium, run Planetiler
//             (OpenMapTiles profile), merge Overture buildings (see buildings.mjs) and write
//             apps/web/basemap/damascus-rif.pmtiles
//   buildings merge the pinned Overture release into the committed archive again, without
//             rebuilding OSM (merging is idempotent)
//   measure   report the archive size, tiles per zoom and buildings by source, and fail when
//             the archive breaks the size or file-count limits
//   assets   write the self-hosted style, sprites and glyphs to apps/web/public/basemap
//   unpack   write z/x/y tiles and their index to apps/web/public/basemap/tiles (apps/web
//            does this automatically before dev/build via unpack-tiles.mjs)
// `tiles` requires Java 21+ or Docker, and osmium on PATH or Docker. Run
// prepare-boundaries.mjs first. The archive and assets are committed; the unpacked tiles are not.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import buffer from "@turf/buffer";
import { PMTiles } from "pmtiles";
import { mergeBuildings } from "./buildings.mjs";
import { droneSets } from "./drone.mjs";
import { cache, dataDir, ensureSource, hashFile, log, sources } from "./lib.mjs";
import { applyBasemapQuality } from "./style-quality.mjs";
import { archive, eachTile, fileSource, output, unpackTiles } from "./tiles.mjs";

const work = join(cache, "work");
const MAXZOOM = 14;
// Glyph ranges always shipped for Arabic/English labels: Latin, Greek/Cyrillic, Arabic and
// its supplements and presentation forms, general punctuation and letter-like symbols.
const BASE_RANGES = [
  0, 256, 512, 768, 1024, 1536, 1792, 2048, 7680, 8192, 8448, 64256, 64512, 64768, 65024,
];
// Small margin so features crossing the edge are kept; the map's edge mask hides the rest.
const CLIP_BUFFER_KM = 2;
const OSMIUM_IMAGE = "damascus-gis-osmium:trixie";
const JAVA_IMAGE = "eclipse-temurin:21-jre";
// GitHub warns above 50 MB per file; Static Assets allow 20,000 files including fonts and app.
const MAX_ARCHIVE_MIB = 45;
const MAX_TILE_MIB = 1;
const MAX_TILES = 19_000;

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

function javaVersion() {
  const result = spawnSync("java", ["--version"], { encoding: "utf8" });
  if (result.error || result.status !== 0) return 0;
  return Number(/(d+)(?:.d+)*/.exec(result.stdout)?.[1] ?? 0);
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
  const docker = javaVersion() < 21;
  if (docker && !available("docker", ["version"]))
    throw new Error("Planetiler needs Java 21+ on PATH or a running Docker");
  writeClip();
  clipOsm(osm);
  // Inside Docker the cache is mounted at /data, so every path is rewritten relative to it.
  const path = (file) => (docker ? `/data/${relative(cache, file).replaceAll("\\", "/")}` : file);
  const args = [
    "-Xmx6g",
    "-jar",
    path(jar),
    `--osm_path=${path(join(work, "region.osm.pbf"))}`,
    `--water_polygons_path=${path(extra.water_polygons)}`,
    `--natural_earth_path=${path(extra.natural_earth)}`,
    `--lake_centerlines_path=${path(extra.lake_centerlines)}`,
    `--polygon=${path(join(work, "clip.poly"))}`,
    `--maxzoom=${MAXZOOM}`,
    "--languages=ar,en",
    `--tmpdir=${path(join(work, "tmp"))}`,
    `--output=${path(join(work, "basemap.pmtiles"))}`,
    "--force",
  ];
  if (docker)
    run("docker", [
      "run",
      "--rm",
      "--volume",
      `${cache}:/data`,
      "--workdir",
      "/data/work",
      JAVA_IMAGE,
      "java",
      ...args,
    ]);
  else run("java", args, { cwd: work });
  await mergeBuildings(join(work, "basemap.pmtiles"), archive);
  await measure();
}

async function buildings() {
  mkdirSync(work, { recursive: true });
  const input = join(work, "committed.pmtiles");
  copyFileSync(archive, input);
  await mergeBuildings(input, archive);
  await measure();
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
  log(
    `archive ${(size / 2 ** 20).toFixed(2)} MiB (${size} bytes), sha256 ${await hashFile(archive)}`,
  );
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
  const { handle, source } = await fileSource(archive);
  const metadata = await new PMTiles(source).getMetadata().finally(() => handle.close());
  if (metadata.building_sources)
    log(
      `z14 buildings (exterior rings): ${JSON.stringify(metadata.building_sources)} from Overture ${metadata.overture_release}`,
    );
  const problems = [];
  if (size > MAX_ARCHIVE_MIB * 2 ** 20) problems.push(`archive is over ${MAX_ARCHIVE_MIB} MiB`);
  if (largest[0][0] > MAX_TILE_MIB * 2 ** 20) problems.push(`a tile is over ${MAX_TILE_MIB} MiB`);
  if (total > MAX_TILES) problems.push(`${total} tiles exceed ${MAX_TILES}`);
  if (problems.length) throw new Error(`Basemap limits exceeded: ${problems.join("; ")}`);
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
    sources.overture.attribution,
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

  for (const sprite of sources.sprites.files) {
    const path = await ensureSource(sprite);
    mkdirSync(join(output, "sprites"), { recursive: true });
    copyFileSync(path, join(output, "sprites", sprite.name));
  }
  const iconKeys = Object.keys(
    JSON.parse(readFileSync(join(output, "sprites", "ofm.json"), "utf8")),
  );
  applyBasemapQuality(style, {
    iconKeys,
    landcoverAttribution: sources.worldcover.attribution,
    placesAttribution: sources.geonames.attribution,
    imagery: sources.imagery,
    drone: droneSets,
    populationAttribution: sources.worldpop.attribution,
    businessesAttribution: sources.overturePlaces.attribution,
  });
  writeFileSync(join(output, "style.json"), `${JSON.stringify(style, null, 2)}\n`);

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

const command = process.argv[2];
if (command === "tiles") await tiles();
else if (command === "buildings") await buildings();
else if (command === "measure") await measure();
else if (command === "assets") await assets();
else if (command === "unpack") await unpackTiles();
else {
  console.error(
    "Usage: node scripts/basemap/build-basemap.mjs <tiles|buildings|measure|assets|unpack>",
  );
  process.exitCode = 2;
}
