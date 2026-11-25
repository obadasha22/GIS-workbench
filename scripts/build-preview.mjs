import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const windows = process.platform === "win32";

// Public media (listing photos) are served from the public bucket's address (Neon Object
// Storage or R2), set here as MEDIA_BASE_URL. The apps get it as VITE_MEDIA_BASE_URL and the
// CSP allows its origin for images. Without it the pages show placeholders and the CSP stays as it is.
const mediaBase = (process.env.MEDIA_BASE_URL ?? "").trim().replace(/\/+$/, "");
let mediaOrigin = "";
if (mediaBase) {
  const url = new URL(mediaBase);
  if (url.protocol !== "https:") throw new Error("MEDIA_BASE_URL must be an https address");
  mediaOrigin = url.origin;
}

function runBuild(filter) {
  const result = spawnSync(
    windows ? "cmd.exe" : "pnpm",
    windows ? ["/d", "/s", "/c", `pnpm --filter ${filter} build`] : ["--filter", filter, "build"],
    {
      cwd: fileURLToPath(root),
      env: { ...process.env, VITE_API_URL: "/api/v1", VITE_MEDIA_BASE_URL: mediaBase },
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

// Restore the combined root + /admin/* _headers (portalDist includes a portal-only _headers
// that would otherwise strip /admin/* CSP rules like Esri imagery + DWG wasm-unsafe-eval and
// /basemap/* + /data/* cache headers).
cpSync(new URL("_headers", webPublic), new URL("_headers", apiDist));

// Copy web build to (/admin)
const adminDist = new URL("admin/", apiDist);
mkdirSync(adminDist, { recursive: true });
cpSync(webDist, adminDist, { recursive: true });

// Remove duplicate basemap/ and data/ from admin/ so only one copy exists at root (/)
rmSync(new URL("admin/basemap/", apiDist), { recursive: true, force: true });
rmSync(new URL("admin/data/", apiDist), { recursive: true, force: true });
rmSync(new URL("admin/_headers", apiDist), { force: true });
rmSync(new URL("admin/robots.txt", apiDist), { force: true });

// Let the CSP load images from the media origin.
if (mediaOrigin) {
  const headers = new URL("_headers", apiDist);
  const text = readFileSync(headers, "utf8");
  // Every policy in the file: the site's and the staff console's (which adds Esri imagery).
  const patched = text.replace(
    /img-src ([^;]*)/g,
    (_, sources) => `img-src ${sources} ${mediaOrigin}`,
  );
  if (patched === text) throw new Error("_headers has no img-src to extend");
  writeFileSync(headers, patched);
  console.log(`Images allowed from ${mediaOrigin}.`);
}

console.log(
  "Assembled unified distribution at apps/api/dist (portal at /, back office at /admin).",
);
