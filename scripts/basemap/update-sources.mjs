// Point scripts/basemap/sources.json at the newest Geofabrik Syria extract and the newest
// Overture release. The new extract is downloaded into the cache, checked against Geofabrik's
// MD5 and pinned by SHA-256, so `build-basemap.mjs tiles` can use it straight away.
// Usage: node scripts/basemap/update-sources.mjs [--dry-run]
//   --dry-run  report what would change without downloading or writing anything
// Writes changed=true|false to $GITHUB_OUTPUT when it is set (basemap-refresh workflow).
import { appendFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname, join } from "node:path";
import { format } from "prettier";
import { cache, hashFile, log, root, sources } from "./lib.mjs";

const GEOFABRIK = "https://download.geofabrik.de/asia/";
const OVERTURE = "https://overturemaps-extras-us-west-2.s3.amazonaws.com/";
const dryRun = process.argv.includes("--dry-run");

async function request(url, init = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000), ...init });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response;
}

async function latestOsm() {
  const page = await (await request(`${GEOFABRIK}syria.html`)).text();
  const dataUntil = /contains all OSM data up to (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ)/.exec(page)?.[1];
  if (!dataUntil) throw new Error("Could not read the data date from Geofabrik's Syria page");
  // Dated extracts are named after the day of their data, e.g. syria-261018.osm.pbf.
  const name = `syria-${dataUntil.slice(2, 10).replaceAll("-", "")}.osm.pbf`;
  const url = `${GEOFABRIK}${name}`;
  const md5 = (await (await request(`${url}.md5`)).text()).trim().split(/\s+/)[0];
  return { dataUntil, name, url, md5 };
}

async function latestOverture() {
  const listing = await (await request(`${OVERTURE}?list-type=2&prefix=tiles/&delimiter=/`)).text();
  const releases = [...listing.matchAll(/<Prefix>tiles\/([^<]+)\/<\/Prefix>/g)]
    .map((match) => match[1])
    .sort()
    .reverse();
  // Buildings and places come from one release, so both archives must be there.
  const exists = async (url) =>
    (await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(60_000) })).ok;
  for (const release of releases) {
    const url = `${OVERTURE}tiles/${release}/buildings.pmtiles`;
    const placesUrl = `${OVERTURE}tiles/${release}/places.pmtiles`;
    if ((await exists(url)) && (await exists(placesUrl))) return { release, url, placesUrl };
  }
  throw new Error("No Overture release with buildings.pmtiles and places.pmtiles was found");
}

async function download(url, path) {
  mkdirSync(dirname(path), { recursive: true });
  const part = `${path}.part`;
  const response = await fetch(url, { signal: AbortSignal.timeout(30 * 60_000) });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`);
  const handle = await open(part, "w");
  try {
    for await (const chunk of response.body) await handle.write(chunk);
  } finally {
    await handle.close();
  }
  renameSync(part, path);
}

const osm = await latestOsm();
const overture = await latestOverture();
const osmChanged = osm.dataUntil !== sources.osm.dataUntil;
const overtureChanged = overture.release !== sources.overture.release;
log(`OSM: ${sources.osm.dataUntil} -> ${osm.dataUntil}${osmChanged ? "" : " (unchanged)"}`);
log(
  `Overture: ${sources.overture.release} -> ${overture.release}${overtureChanged ? "" : " (unchanged)"}`,
);
const changed = osmChanged || overtureChanged;

if (changed && !dryRun) {
  const today = new Date().toISOString().slice(0, 10);
  const next = structuredClone(sources);
  if (osmChanged) {
    const file = `geofabrik/${osm.name}`;
    const path = join(cache, file);
    if (!existsSync(path)) {
      log(`downloading ${osm.url}`);
      await download(osm.url, path);
    }
    const md5 = await hashFile(path, "md5");
    if (md5 !== osm.md5) throw new Error(`MD5 mismatch for ${osm.name}: ${md5} != ${osm.md5}`);
    next.osm = {
      ...next.osm,
      dataUntil: osm.dataUntil,
      url: osm.url,
      file,
      md5,
      sha256: await hashFile(path),
    };
  }
  if (overtureChanged) {
    next.overture = {
      ...next.overture,
      release: overture.release,
      url: overture.url,
      retrieved: today,
    };
    next.overturePlaces = {
      ...next.overturePlaces,
      release: overture.release,
      url: overture.placesUrl,
      retrieved: today,
    };
  }
  const target = join(root, "scripts", "basemap", "sources.json");
  writeFileSync(target, await format(JSON.stringify(next), { parser: "json" }));
  // The refresh handoff compares these with the sources in the new commit.
  writeFileSync(
    join(cache, "refresh.json"),
    `${JSON.stringify({ before: { osm: sources.osm, overture: sources.overture }, after: { osm: next.osm, overture: next.overture } })}\n`,
  );
  log(`updated ${target}`);
}

if (process.env.GITHUB_OUTPUT)
  appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed && !dryRun}\n`);
