// Unpack the committed basemap, land-cover and terrain archives into
// apps/web/public/basemap/{tiles,landcover,terrain} (git-ignored). Runs before `dev` and
// `build` in apps/web and skips each archive when its unpacked files already match. Needs
// only Node and the root dev dependencies (pmtiles, fflate).
import { tileArchives, unpackIfChanged } from "./tiles.mjs";

for (const name of Object.keys(tileArchives)) await unpackIfChanged(name);
