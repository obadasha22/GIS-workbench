// Rebuild the generalized ESA WorldCover baseline. The GeoJSON is committed, so this only
// runs when the source version, clip or simplification rules change.
// Usage: pnpm build:landcover
// Requires Python 3.11+ with rasterio and shapely, or the local .cache/basemap/pyenv.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { cache, ensureSource, log, root, sources } from "./lib.mjs";

for (const tile of sources.worldcover.tiles) await ensureSource(tile);

function python() {
  if (process.env.WORLDCOVER_PYTHON) return process.env.WORLDCOVER_PYTHON;
  const venv = join(
    cache,
    "pyenv",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );
  if (existsSync(venv)) return venv;
  for (const name of process.platform === "win32" ? ["py", "python"] : ["python3", "python"]) {
    const probe = spawnSync(name, ["-c", "import rasterio, shapely"], { stdio: "ignore" });
    if (!probe.error && probe.status === 0) return name;
  }
  return undefined;
}

const runtime = python();
if (!runtime) {
  console.error(
    "WorldCover needs Python with rasterio and shapely.\n" +
      "Create the local environment with:\n" +
      "  py -3.13 -m venv .cache/basemap/pyenv\n" +
      "  .cache/basemap/pyenv/Scripts/python -m pip install rasterio shapely\n" +
      "or set WORLDCOVER_PYTHON.",
  );
  process.exit(1);
}

const result = spawnSync(runtime, [join(root, "scripts", "basemap", "worldcover.py")], {
  stdio: "inherit",
  cwd: root,
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
log("land-cover baseline is up to date");
