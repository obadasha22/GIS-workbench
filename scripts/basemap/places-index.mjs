// The members map's place index (apps/web/public/data/places-index.json): the back office's
// search-index.json without businesses and services, so the client only loads settlements,
// areas, neighbourhoods, named land and a few landmarks people give directions by. Overture
// entries are left out too: they are business pages even when typed as a park or a school.
// build-search.mjs writes it after the full index; run this file alone to rebuild it from the
// committed search-index.json.
// Usage: node scripts/basemap/places-index.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { FACILITY_KINDS } from "../../packages/shared/src/search.ts";
import { dataDir, log, root } from "./lib.mjs";

/** Facilities that are still landmarks on a property map. */
const LANDMARKS = new Set(["museum", "university", "hospital", "park"]);
export const keepForMembers = (place) =>
  place.s !== "overture" && (!FACILITY_KINDS.has(place.k) || LANDMARKS.has(place.k));

export function writePlacesIndex(full) {
  const places = full.places.filter(keepForMembers);
  // Keep only the context lines still referenced, renumbered in their first-use order.
  const contexts = [];
  const renumber = new Map();
  const entries = places.map((place) => {
    if (place.c === undefined) return place;
    if (!renumber.has(place.c)) {
      renumber.set(place.c, contexts.length);
      contexts.push(full.contexts[place.c]);
    }
    return { ...place, c: renumber.get(place.c) };
  });
  const output = join(dataDir, "places-index.json");
  writeFileSync(
    output,
    `${JSON.stringify({
      version: 1,
      notice: full.notice,
      generatedBy: "scripts/basemap/places-index.mjs",
      from: "search-index.json",
      counts: { places: entries.length },
      contexts,
      places: entries,
    })}\n`,
  );
  log(`${entries.length} places for the members map -> ${relative(root, output)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  writePlacesIndex(JSON.parse(readFileSync(join(dataDir, "search-index.json"), "utf8")));
