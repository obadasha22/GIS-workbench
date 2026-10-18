// Unpack the committed basemap archive into apps/web/public/basemap/tiles (git-ignored).
// Runs before `dev` and `build` in apps/web and skips the work when the tiles on disk already
// match the archive. Needs only Node and the root dev dependencies (pmtiles, fflate).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hashFile, log } from "./lib.mjs";
import { archive, countTiles, tilesDir, unpackTiles } from "./tiles.mjs";

if (!existsSync(archive))
  throw new Error(`Missing ${archive}. Rebuild it with scripts/basemap/build-basemap.mjs tiles.`);
const sha256 = await hashFile(archive);
let current;
try {
  current = JSON.parse(readFileSync(join(tilesDir, "index.json"), "utf8"));
} catch {
  current = undefined;
}
if (current?.archiveSha256 === sha256 && current.count === countTiles())
  log(`tiles match the archive (${current.count} tiles)`);
else await unpackTiles();
