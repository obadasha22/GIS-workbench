import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const windows = process.platform === "win32";

function runBuild(filter) {
  const result = spawnSync(
    windows ? "cmd.exe" : "pnpm",
    windows ? ["/d", "/s", "/c", `pnpm --filter ${filter} build`] : ["--filter", filter, "build"],
    {
      cwd: fileURLToPath(root),
      env: { ...process.env, VITE_NEON_AUTH_URL: "", VITE_API_URL: "" },
      stdio: "inherit",
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

// 1. Build members portal and back office
console.log("Building @damascus/portal...");
runBuild("@damascus/portal");

console.log("Building @damascus/web...");
runBuild("@damascus/web");

// 2. Assemble single distribution directory for Cloudflare Worker assets in apps/api/dist
const apiDist = new URL("../apps/api/dist/", import.meta.url);
const portalDist = new URL("../apps/portal/dist/", import.meta.url);
const webDist = new URL("../apps/web/dist/", import.meta.url);
const webPublic = new URL("../apps/web/public/", import.meta.url);

rmSync(apiDist, { recursive: true, force: true });
mkdirSync(apiDist, { recursive: true });

// Copy shared web public (basemap, data, _headers, robots.txt, icons) once to root (/)
cpSync(webPublic, apiDist, { recursive: true });

// Copy portal build to root (/)
cpSync(portalDist, apiDist, { recursive: true });

// Copy web build to (/admin)
const adminDist = new URL("admin/", apiDist);
mkdirSync(adminDist, { recursive: true });
cpSync(webDist, adminDist, { recursive: true });

// Remove duplicate basemap/ and data/ from admin/ so only one copy exists at root (/)
rmSync(new URL("admin/basemap/", apiDist), { recursive: true, force: true });
rmSync(new URL("admin/data/", apiDist), { recursive: true, force: true });
rmSync(new URL("admin/_headers", apiDist), { force: true });
rmSync(new URL("admin/robots.txt", apiDist), { force: true });

console.log(
  "Assembled unified distribution at apps/api/dist (portal at /, back office at /admin).",
);
