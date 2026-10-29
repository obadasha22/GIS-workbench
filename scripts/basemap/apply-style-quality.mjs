// Apply the committed quality overrides to the existing style without re-running the whole
// asset download. `build-basemap.mjs assets` calls the same module, so this is only for
// local iteration and must produce the same layers.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { droneSets } from "./drone.mjs";
import { log, sources } from "./lib.mjs";
import { applyBasemapQuality } from "./style-quality.mjs";
import { output } from "./tiles.mjs";

const path = join(output, "style.json");
const style = JSON.parse(readFileSync(path, "utf8"));
const iconKeys = Object.keys(JSON.parse(readFileSync(join(output, "sprites", "ofm.json"), "utf8")));
applyBasemapQuality(style, {
  iconKeys,
  landcoverAttribution: sources.worldcover.attribution,
  placesAttribution: sources.geonames.attribution,
  imagery: sources.imagery,
  drone: droneSets,
  populationAttribution: sources.worldpop.attribution,
  businessesAttribution: sources.overturePlaces.attribution,
});
writeFileSync(path, `${JSON.stringify(style, null, 2)}\n`);
log(`applied quality overrides to ${path}`);
