# Handoff: AI-detected buildings in the basemap and a monthly refresh

Date: 2026-10-19 (Asia/Damascus).
Branch: `feat/overture-buildings`, based on `feat/ui-modernization` (`dee4759`), not
pushed. Author/agent: Claude Code (Claude Opus 5.5).

## Changes

- Why: OpenStreetMap has only 139,369 buildings for Damascus and Rif Dimashq, so whole
  neighbourhoods looked empty next to Google Maps. Google's data cannot be used: Syria
  is still on the Google Maps Platform prohibited territories list (checked 2026-10-19)
  and its terms forbid bulk export and caching. Overture Maps (ODbL) keeps every OSM
  building and adds Microsoft's AI-detected footprints. The owner chose to merge them in
  the normal building style and to refresh monthly through an automatic pull request.
- `scripts/basemap/buildings.mjs` (new): for each z13–14 tile it reads the matching
  tile of Overture release `2026-09-23.1` by HTTP range request (cached under
  `.cache/basemap/overture`), keeps non-OSM buildings whose centroid is not inside an
  OSM building, and re-encodes only the `building` layer with `@maplibre/vt-pbf`; the
  other layers are copied byte for byte. Each building gets `source` (`osm`,
  `microsoft`, ...); z14 AI buildings get `render_height` 5 m and `render_min_height` 0,
  like Planetiler's default. Merging is idempotent.
- `scripts/basemap/tiles.mjs`: new `writeArchive`, a PMTiles v3 writer (gzip, clustered,
  de-duplicated tiles, run lengths, leaf directories when the root passes 16 KiB).
- `scripts/basemap/build-basemap.mjs`: `tiles` merges the buildings after Planetiler; new
  `buildings` command re-merges the committed archive; Planetiler falls back to Docker
  `eclipse-temurin:21-jre` without local Java 21; `measure` reports buildings by source
  and the archive SHA-256 and fails above 45 MiB, 1 MiB per tile or 19,000 tiles;
  `assets` credits Overture Maps Foundation and Microsoft ML Buildings.
- Result: `apps/web/basemap/damascus-rif.pmtiles` 9.86 MiB -> 17.42 MiB (SHA-256
  `9a0840b1fea51325543086315819291c7f4b8e4758dc681710c323693f8d438a`), still 5,757
  tiles; z14 has 139,369 OSM and 459,448 AI-detected buildings; 545 AI footprints were
  dropped as already mapped in OSM; the largest tile is 266 KiB. The OSM data is
  unchanged (Geofabrik, data until 2026-10-17T20:20:51Z). `style.json` changed only in
  its attribution.
- Monthly refresh: `scripts/basemap/update-sources.mjs` pins the newest dated Geofabrik
  extract (MD5-checked, SHA-256 pinned) and Overture release; `refresh-handoff.mjs`
  writes the bot's handoff record and pull request body;
  `.github/workflows/basemap-refresh.yml` (5th of each month and on demand) rebuilds,
  runs the checks and opens a pull request from `bot/basemap-<date>`. It never pushes to
  `main` or deploys.
- `map.limits` (ar/en) now says many buildings are AI-detected and unverified.
  `sources.json`, `docs/PROJECT_BRIEF.md` (decision log), `docs/DEPLOYMENT.md`,
  `README.md` and `apps/web/public/data/README.md` record the source, licence and
  process. `test:basemap` was added to `verify.yml`. New root dev dependencies:
  `@mapbox/vector-tile`, `pbf`, `@maplibre/vt-pbf` (already installed through MapLibre).

## Verification

- `pnpm run test:basemap`: 8/8 passed. PMTiles round trip (with leaf directories,
  de-duplication and run lengths), merge rules (OSM wins, gaps filled, heights mapped,
  other layers byte-identical, idempotent, empty tiles untouched) and the committed
  Jaramana tile `14/9846/6573` holding at least 1,000 buildings, all with `source`.
- Re-running `build-basemap.mjs buildings` on the merged archive produced the same
  SHA-256, so monthly re-merges do not churn.
- `pnpm typecheck`, `pnpm test` (web 25, API 11, shared 6) and `pnpm build` passed. The
  build has 6,544 files (6,531 basemap) and 35 MB, within Static Assets limits.
- `pnpm e2e`: 12/12 passed on desktop and mobile Chromium with the merged basemap.
- Headless Chromium at zoom 16 over Kafr Sousa, Jaramana, old Damascus (largest tile)
  and Douma: each view settled in 1.0–1.6 s with software rendering and drew both
  `osm` and `microsoft` buildings in the normal style.
- Kafr Sousa check, as suggested in review: tiles `14/9842/6572` and `14/9843/6572` went
  from 953 OSM buildings to 953 OSM plus 3,508 AI-detected; a rendered before/after
  comparison showed the empty blocks filled and no AI footprint over an OSM building.
  The app at zoom 16 showed the merged buildings, and `querySourceFeatures` returned both
  `osm` and `microsoft` sources.
- `update-sources.mjs --dry-run` found Geofabrik data until 2026-10-18T20:25:06Z and
  Overture `2026-09-23.1` (unchanged). `refresh-handoff.mjs --dry-run` produced a valid
  record. The workflow YAML parses.
- Not verified: a real run of `basemap-refresh.yml` (it needs this branch pushed and the
  repository setting below); the Docker Planetiler fallback (the merge was applied to
  the committed OSM archive, so Planetiler was not rerun); Safari, Firefox and phones.

## Risks and next steps

- AI footprints come from 2014–2024 imagery: Microsoft reports 95.7% precision and 85.4%
  recall for the Middle East. Some show buildings since destroyed and new ones are
  missing; the map does not style them differently, but every building keeps `source`.
- The archive grows by about 18 MB in git history with each monthly refresh merged.
- E2E has never run in GitHub Actions; the refresh workflow reports it without
  blocking the pull request.
- Owner setup before the first monthly run: Settings > Actions > General > "Allow
  GitHub Actions to create pull requests". The first run can be started from the Actions
  tab once the workflow is on `main`.
- Next: building tools (click a building for area, height and source; count buildings
  in a drawn area), place search, a satellite imagery decision, then the shared team
  database. Members can map important neighbourhoods in OpenStreetMap with RapiD or iD;
  the monthly refresh brings their edits in.
- Separate small fix still open: the 25-second basemap timer in `MapCanvas.tsx` can show
  a false load error in a background tab.
