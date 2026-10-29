import assert from "node:assert/strict";
import { existsSync, openSync, readdirSync, readSync, closeSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { root } from "./lib.mjs";
import { output, tileArchives } from "./tiles.mjs";

// Cloudflare Workers Static Assets serve at most 20,000 files per version, and the portal and
// the back office share one Worker. Vite's own files (index.html, JS and CSS chunks, icons)
// are a few dozen today; the allowance leaves room for both apps.
const WORKER_FILE_LIMIT = 20_000;
const APP_FILE_ALLOWANCE = 300;

/** Addressed tiles in a PMTiles v3 header (eighth 64-bit field after the magic). */
function addressedTiles(path) {
  const header = Buffer.alloc(127);
  const handle = openSync(path, "r");
  try {
    readSync(handle, header, 0, header.length, 0);
  } finally {
    closeSync(handle);
  }
  assert.equal(header.toString("ascii", 0, 7), "PMTiles", `${path} is not a PMTiles archive`);
  return Number(header.readBigUInt64LE(8 + 8 * 8));
}

test("served files stay under the Worker's 20,000-file limit", () => {
  const unpacked = Object.values(tileArchives).map((profile) => profile.dir);
  let tiles = 0;
  for (const profile of Object.values(tileArchives)) {
    if (!existsSync(profile.archive)) continue;
    // Every tile plus its folder's index.json.
    tiles += addressedTiles(profile.archive) + 1;
  }
  const committed = readdirSync(join(root, "apps", "web", "public"), {
    recursive: true,
    withFileTypes: true,
  }).filter((entry) => {
    if (!entry.isFile()) return false;
    const path = join(entry.parentPath, entry.name);
    return !unpacked.some((dir) => path.startsWith(`${dir}${sep}`));
  }).length;
  const total = tiles + committed + APP_FILE_ALLOWANCE;
  assert.ok(
    total < WORKER_FILE_LIMIT,
    `about ${total} served files (${tiles} tiles, ${committed} files in ` +
      `${relative(root, join(output, ".."))}, ${APP_FILE_ALLOWANCE} for the app) reach the limit`,
  );
});
