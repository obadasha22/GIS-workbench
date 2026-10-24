import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
// Downloads and intermediate files stay outside version control (see .gitignore).
export const cache = resolve(process.env.BASEMAP_CACHE ?? join(root, ".cache", "basemap"));
export const sources = JSON.parse(readFileSync(new URL("./sources.json", import.meta.url), "utf8"));
export const dataDir = join(root, "apps", "web", "public", "data");

export function log(message) {
  process.stdout.write(`[basemap] ${message}\n`);
}

/**
 * Python with numpy and rasterio: an explicit environment override, the cache's local
 * virtualenv, or an interpreter on PATH. Returns undefined when none is usable.
 */
export function pythonRuntime() {
  const explicit = process.env.WORLDCOVER_PYTHON ?? process.env.BASEMAP_PYTHON;
  if (explicit) return explicit;
  const venv = join(
    cache,
    "pyenv",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );
  if (existsSync(venv)) return venv;
  for (const name of process.platform === "win32" ? ["py", "python"] : ["python3", "python"]) {
    const probe = spawnSync(name, ["-c", "import numpy, rasterio"], { stdio: "ignore" });
    if (!probe.error && probe.status === 0) return name;
  }
  return undefined;
}

export function hashFile(path, algorithm = "sha256") {
  return new Promise((done, fail) => {
    const hash = createHash(algorithm);
    createReadStream(path)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", fail)
      .on("end", () => done(hash.digest("hex")));
  });
}

async function fetchPart(url, part) {
  const offset = existsSync(part) ? statSync(part).size : 0;
  const response = await fetch(url, {
    headers: offset ? { Range: `bytes=${offset}-` } : {},
    signal: AbortSignal.timeout(30 * 60_000),
  });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`);
  // A server that ignores Range sends the whole file again; restart instead of appending.
  const handle = await open(part, response.status === 206 ? "a" : "w");
  try {
    for await (const chunk of response.body) await handle.write(chunk);
  } finally {
    await handle.close();
  }
}

/** Download a pinned source into the cache (resuming partial files) and verify its checksum. */
export async function ensureSource({ url, file, sha256 }) {
  if (!sha256) throw new Error(`No pinned sha256 for ${file}`);
  const path = join(cache, file);
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    const part = `${path}.part`;
    for (let attempt = 1; ; attempt++) {
      try {
        log(`downloading ${url} (attempt ${attempt})`);
        await fetchPart(url, part);
        break;
      } catch (error) {
        if (attempt >= 8) throw error;
        await new Promise((wait) => setTimeout(wait, 5000 * attempt));
      }
    }
    renameSync(part, path);
  }
  const actual = await hashFile(path);
  if (actual !== sha256)
    throw new Error(
      `Checksum mismatch for ${file}: expected ${sha256}, got ${actual}. ` +
        "Upstream changed or the download is corrupt. Delete the cached file to retry, " +
        "or review the new release and update scripts/basemap/sources.json deliberately.",
    );
  return path;
}

/** Bounding box [west, south, east, north] of all rings in Polygon/MultiPolygon geometries. */
export function bbox(geometries) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const geometry of geometries) {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    for (const polygon of polygons)
      for (const ring of polygon)
        for (const [x, y] of ring) {
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], y);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], y);
        }
  }
  return box;
}
