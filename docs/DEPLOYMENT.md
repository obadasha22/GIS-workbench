# Hosted GIS preview

## Current state

**Deployed 2026-10-21** from `main` commit `eb4cf94c7c9d5980ab3190aaa13f9b9cafd4c784`
(pull request #3) to https://damascus-gis-preview.double-h-design.workers.dev, Worker
version `fb30bc17-9255-435e-a35c-0bf4c7f6b184` (tag `git-eb4cf94`), with Wrangler
4.151.1 and the same bindings as before. It serves the interface redesign, the Overture
buildings, the land-cover baseline, the districts, neighbourhoods and place names, and the
deploy-readiness fixes. The live entry script, tile index, sample tile, glyph file and
land-cover checksum matched the build; the app requested nothing outside its origin.
See `docs/handoffs/2026-10-21-15-preview-deploy-and-quarterly-refresh.md`.

The first self-hosted basemap: branch `feat/damascus-rif-basemap` (delivered by pull
request to `main`) limits the
workspace to the Damascus and Rif Dimashq governorates and replaces the public
OpenFreeMap/OSM basemaps with a self-hosted vector basemap. **Deployed 2026-10-19**
from merged main commit `ef853e57efb524417d424fb665e51b0c7048e4a9` to
https://damascus-gis-preview.double-h-design.workers.dev, Worker version
`4db5e695-e948-4c79-93da-44891b260538` (tag `git-ef853e5`). At runtime the app
requests nothing outside its own origin: tiles, style, glyphs, sprites and
boundaries are all static assets. The live entry script, tile index, sample tile,
Arabic glyph file and governorate boundaries matched the built files exactly.

## Self-hosted basemap

- `apps/web/basemap/damascus-rif.pmtiles` (committed, 30.17 MiB, 5,757 tiles z0-14,
  OpenMapTiles schema) is the single source of the tiles; it is not deployed itself.
  Its z13–14 `building` layer holds 139,369 OSM buildings plus 456,394 AI-detected
  footprints from Overture `2026-09-23.1` (Microsoft ML Buildings), merged by
  `scripts/basemap/buildings.mjs`: an AI footprint is dropped when its centroid lies in
  an OSM building, and every building has `source` (`osm`, `microsoft`, ...).
- `pnpm dev` and `pnpm build` in `apps/web` first run
  `scripts/basemap/unpack-tiles.mjs`. It writes gzip-compressed
  `apps/web/public/basemap/tiles/{z}/{x}/{y}.pbf` and `tiles/index.json` (git-ignored,
  byte-for-byte reproducible) and skips the work when the index matches the archive.
- Static Assets ignore HTTP Range requests and answer missing paths with the SPA
  page (HTML, status 200), so PMTiles cannot be read in the browser directly. The
  style uses `basemap://{z}/{x}/{y}`; the app's MapLibre protocol checks the index,
  returns an empty tile for anything not in it and gunzips the rest.
- The Liberty style, sprites and Noto Sans glyphs are committed in
  `apps/web/public/basemap`; glyph and sprite paths become absolute at runtime.
- A production build has about 6,544 files (6,531 of them basemap) and 35 MB; the
  largest file is the 2 MB script bundle. This fits the free plan's Static Assets
  limits (20,000 files, 25 MiB per file). No R2, KV, bindings or secrets are used.

## Rebuilding the basemap

Only needed to refresh OpenStreetMap or Overture data, the clip or the style;
deploying does not need it. The refresh workflow below does it automatically.
Requirements: Node 24 with `pnpm install`; Java 21+ or Docker Desktop (Planetiler then
runs in `eclipse-temurin:21-jre`); and `osmium` on PATH or Docker (the script then
builds a local Debian `osmium-tool` image). Docker is a local build tool here, never part of hosting. Downloads (about
1 GB) are pinned by SHA-256 and cached in the git-ignored `.cache/basemap`.

1. Boundaries change only with a new COD-AB release:
   `node scripts/basemap/prepare-boundaries.mjs` (see `docs/BOUNDARIES.md`).
2. For newer data, `node scripts/basemap/update-sources.mjs` points `osm` at the
   newest dated Geofabrik Syria extract (downloaded, MD5-checked, SHA-256 pinned) and
   `overture` at the newest Overture release (`--dry-run` only reports).
3. `node scripts/basemap/build-basemap.mjs tiles`: clips the extract to the union
   plus 2 km with osmium, runs Planetiler (OpenMapTiles, z0-14, `--languages=ar,en`),
   merges the Overture buildings into z13–14, writes
   `apps/web/basemap/damascus-rif.pmtiles` and prints tiles per zoom, the size and
   buildings by source. It fails when the archive passes 45 MiB, a tile passes 1 MiB
   or there are more than 19,000 tiles. `build-basemap.mjs buildings` re-merges a new
   Overture release into the committed archive without rebuilding OSM.
4. `node scripts/basemap/build-basemap.mjs assets`: rewrites `style.json`, the
   sprites and the 768 glyph files (real glyphs for every range used by the tiles).
5. `pnpm dev` unpacks the new tiles. Check the map, run the repository checks and
   `pnpm e2e`, then commit the archive and `apps/web/public/basemap` (the `tiles`
   folder stays ignored) with a handoff record.

## Quarterly refresh

`.github/workflows/basemap-refresh.yml` runs on the 5th of January, April, July and
October (or on demand from the Actions tab). It was monthly until 2026-10-21; every
refresh commits a new ~30 MiB archive that git cannot delta-compress, so quarterly runs
keep the repository's growth to about 120 MiB a year. If the repository passes about
500 MiB, move the archive to checksum-pinned GitHub Release assets instead. When Geofabrik or Overture has newer data it rebuilds the
basemap, runs `test:basemap`, `test`, `typecheck`, `build`, `test:handoff` and E2E
(E2E is reported, not blocking), writes a handoff record and opens a pull request
from `bot/basemap-<date>`. It never pushes to `main` or deploys. One-time setup:
Settings > Actions > General > "Allow GitHub Actions to create pull requests".
Pull requests opened with `GITHUB_TOKEN` do not start `verify.yml`; the workflow runs
those checks itself.

## What Obada needs to deploy

After the pull request is merged into `main` with the owner's approval, from a clean
checkout of `main`:

1. `pnpm install` (Node 24, pnpm 11). No Java, Docker or extra downloads.
2. `pnpm test`, `pnpm typecheck` and `pnpm build` (the build unpacks the tiles);
   optionally `pnpm e2e`.
3. `pnpm deploy:preview` with his own Wrangler login. The first upload sends about
   6,500 new asset files; later deploys upload only changed files.
4. On the deployed URL, check: the map becomes ready with Arabic and English labels;
   the browser's network panel shows only the preview origin;
   `/basemap/tiles/index.json` returns JSON; `/basemap/tiles/14/9843/6571.pbf`
   returns 200 with gzip bytes (starting `1f 8b`), not HTML; and
   `/basemap/fonts/Noto%20Sans%20Regular/1536-1791.pbf` returns binary, not HTML.
5. Record the new Worker version in a handoff.

No new environment variables, bindings, secrets or SQL are required.

## Previous deployment (Syria workspace)

The owner's earlier request removed frontend sign-in, expanded the viewport to
Syria only and exposed the core GIS editor. Branch `feat/syria-open-gis` implemented
this with browser-local storage, no frontend Auth/API requests and bundled country
and governorate boundaries. `build:preview` no longer requires Auth configuration.

The owner authorized deployment and a feature-branch push in chat on 2026-10-18.
The URL below now serves the Syria workspace. Worker version:
`ce2bf81d-ac7d-47d4-bda5-c7821296b1ee`. Deployment used Wrangler 4.151.1,
the existing account/environment and strict remote-configuration checks.
No live SQL or main push was performed for this update.
The Worker API keeps its previous JWT/membership protection and remains unactivated.
Local edits are not sent to Neon or shared with teammates. Existing hosted source
and local browser storage are separate; export/import GeoJSON to transfer work.

Use the `preview` environment only for any approved deployment; never push main.
Keep the boundary GeoJSON, provenance and `basemap` files in `apps/web/public` when
packaging.
The following describes the earlier hosted/API preparation and is retained for
future protected collaboration; its login/UI instructions are superseded above.

The owner selected Cloudflare + Neon, without Docker or locally hosted services.

- Preview: https://damascus-gis-preview.double-h-design.workers.dev
- Worker: `damascus-gis-preview`, explicitly targeted by Wrangler's `preview` environment.
- Cloudflare account: `6516e042620840f22568ec1eaeef80e2` (the owner's personal account).
- The React build and Hono API share one origin. Static routes use SPA fallback;
  `/api/*` and health routes always reach the Worker.
- The public landing page contains only the basemap. It does not wait for Neon
  authentication, expose member layers, or provide anonymous write access.
- The login flow uses the existing GIS Neon Auth endpoint on `dev`. This preview
  origin was added to that branch's trusted domains. No production Auth changes.

## Build and deployment

The root `build:preview` script builds with the public Auth URL from
`apps/web/.env.example` and uses the hosted origin for the API. It does not need
or embed database credentials, or start a local server. `deploy:preview` runs
that build and deploys the explicitly named preview Worker.

Deployment requires owner authorization. Main is never pushed automatically.
Regenerate Worker types after configuration changes. Run the repository checks
and use Wrangler's dry-run before deployment. Hosted Playwright checks use the
`E2E_BASE_URL` environment variable and never start the local web server when it
is set. Live account-creating E2E requires separate approval and `E2E_LIVE_AUTH=1`.

## Shared editing is not activated yet

The API intentionally returns `setup_required` while `DATABASE_URL` is absent.
The preview has no database binding or approved editor/viewer IDs. A signed-in
user can see the map but cannot save until storage and access are configured.

The prepared `apps/api/migrations/001_shared_map.sql` enables PostGIS if missing
and creates a private `gis` schema with layers, features, spatial/foreign-key
indexes and append-only version snapshots. It grants no public access. It does
not alter auth tables, overwrite existing project data or touch production.

Before activation, obtain explicit approval for remote SQL, test the migration
and save/conflict behavior on an isolated Neon branch, then apply it to the GIS
`dev` database if approved. Configure a least-privilege Worker-only database role
and place its pooled connection string in the preview Worker's `DATABASE_URL`
secret. Do not put the connection string in a Vite variable, repository, issue
or build output. Add approved Neon Auth user IDs to `GIS_EDITOR_IDS` and
`GIS_VIEWER_IDS` and review the deployed settings. Membership defaults to deny.

Refresh fetches team changes; this is not realtime collaboration or offline sync.
The first editor supports points, lines and simple polygons, at most 500 vertices
per feature, 100 layers and 1,000 features in one loaded snapshot. Oversized
snapshots fail explicitly instead of silently hiding data. The SQL migration and
real PostGIS writes have not yet been executed or verified.

## Scope and remaining work

The basemap and COD-AB boundaries are self-hosted; viewing still needs the app's
own origin (no offline caching yet). Imagery licensing, parcel ownership,
attachments, deletion workflows and offline sync remain outside this preview.
The assigned boundary task is https://github.com/obadasha22/GIS/issues/1.
Real iPhone/Safari and authenticated multi-user saves need separate verification.
