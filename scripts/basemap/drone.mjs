// Drone (UAV) imagery sets from OpenAerialMap: the committed registry and the pure helpers the
// build script, the style and the tests share. scripts/basemap/drone.md explains how to add a set.
import { readFileSync } from "node:fs";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { tilesTouching } from "./tiles.mjs";

export const droneSets = JSON.parse(
  readFileSync(new URL("./drone-sets.json", import.meta.url), "utf8"),
);

/** Throws when a set is missing what the build, the style or the licence needs. */
export function validateDroneSets({ zooms, sets }) {
  const [minZoom, maxZoom] = zooms;
  if (!(Number.isInteger(minZoom) && Number.isInteger(maxZoom) && minZoom <= maxZoom))
    throw new Error(`Invalid drone zooms ${JSON.stringify(zooms)}`);
  if (maxZoom > 22) throw new Error("Drone zooms above 22 are finer than any set we have");
  const ids = new Set();
  for (const set of sets) {
    if (!/^[a-z0-9-]+$/.test(set.id ?? "")) throw new Error(`Invalid drone set id ${set.id}`);
    if (ids.has(set.id)) throw new Error(`Duplicate drone set id ${set.id}`);
    ids.add(set.id);
    for (const field of ["title", "acquired", "license", "attribution", "tms", "retrieved"])
      if (!set[field]) throw new Error(`Drone set ${set.id} has no ${field}`);
    // Plain CC BY only: NC forbids the later paid platform, ND forbids cutting the tiles.
    if (!/^CC[ -]BY(?: \d\.\d)?$/.test(set.license))
      throw new Error(`Drone set ${set.id} is ${set.license}; only CC BY sets can be used`);
    if (!/^https:\/\/.+\{z\}\/\{x\}\/\{y\}/.test(set.tms))
      throw new Error(`Drone set ${set.id} needs an https {z}/{x}/{y} tile URL`);
    const ring = set.footprint;
    const closed =
      Array.isArray(ring) &&
      ring.length >= 4 &&
      ring[0][0] === ring.at(-1)[0] &&
      ring[0][1] === ring.at(-1)[1];
    if (!closed) throw new Error(`Drone set ${set.id} needs a closed footprint ring`);
  }
}

/** [west, south, east, north] around every set's footprint. */
export function droneBounds(sets) {
  const points = sets.flatMap((set) => set.footprint);
  return [
    Math.min(...points.map(([lon]) => lon)),
    Math.min(...points.map(([, lat]) => lat)),
    Math.max(...points.map(([lon]) => lon)),
    Math.max(...points.map(([, lat]) => lat)),
  ];
}

/** Tiles of one set that touch its footprint, from `minZoom` to `maxZoom`. */
export function droneTiles(set, [minZoom, maxZoom]) {
  const polygon = { type: "Polygon", coordinates: [set.footprint] };
  const inside = (point) => booleanPointInPolygon(point, polygon);
  const tiles = [];
  for (let zoom = minZoom; zoom <= maxZoom; zoom++)
    tiles.push(...tilesTouching(droneBounds([set]), zoom, [set.footprint], inside));
  return tiles;
}

/** One credit line per set, joined the way MapLibre shows source attributions. */
export function droneAttribution(sets) {
  return sets.map((set) => set.attribution).join(" | ");
}
