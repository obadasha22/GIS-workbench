# Handoff: basemap quality repair (loading, land cover, building identity)

Date: 2026-10-19 (Asia/Damascus).
Branch: `feat/basemap-quality`, based on `feat/overture-buildings` (`6204614`), not
pushed. Author/agent: opencode (deepseek-v4.1-flash-free).

## Changes

- Why: the committed basemap loaded too slowly on hidden tabs, had no physical land-cover
  context between OSM land use and the governorate outlines, and its z14 building layer
  dropped Overture identity, height provenance and offset duplicates. The owner asked for
  a professional repair that keeps every source honest and uses no paid or scraped data.
- Style quality module: `scripts/basemap/style-quality.mjs` now owns every repair; it is
  applied by `build-basemap.mjs assets` and by the new fast
  `scripts/basemap/apply-style-quality.mjs`. `scripts/basemap/style.test.mjs` locks the
  repairs: opaque 2D buildings (the translucent extrusion is gone), farmland/rock/scrub
  and landuse context layers, safe numeric POI mapping generated from the bundled sprite
  keys with aliases and a `default_1` fallback, and road shields guarded with `has ref`.
  The committed `style.json` is now pretty-printed with 117 layers; the attrs/sources are
  unchanged apart from the new baseline source and attribution.
- Loading watchdog: `apps/web/src/map/load-watchdog.ts` adds `runWhenVisible`, which
  pauses a timer while the document is hidden and restarts it when visible. `MapCanvas`
  uses it for the 25 s map watchdog and the 20 s fetch abort, and ignores
  `landcover-baseline` source errors so optional context can never fail the map. Covered
  by `load-watchdog.test.ts`.
- Land-cover baseline: `scripts/basemap/worldcover.py` and `build-landcover.mjs`
  (new `pnpm build:landcover`) turn the pinned ESA WorldCover 2021 v200 tiles into
  `apps/web/public/data/landcover/worldcover-2021-v200-100m.geojson` (6,401,270 bytes,
  3,942 features, 155,226 vertices) plus its provenance sidecar. Sources are pinned in
  `sources.json` with SHA-256, CC BY 4.0, vintage 2021/v200; the 10 m raster is reduced
  to a ~84 m output grid with mode resampling and class-aware simplification, and the
  8 MiB artifact gate is enforced. The style draws it under OSM landcover/landuse with
  class colours and `z5 .85 / z10 .8 / z12 .72 / z14 .5 / z16 .32` opacity, credited in
  the attribution control.
- Building identity and conflation: `scripts/basemap/buildings.mjs` at z14 now writes
  `source_id` for every footprint (`osm:<feature id>` for OSM, the Overture UUID for AI
  footprints) and `height_known`/`height_source` (`overture` or `fallback`). OSM heights
  are conservatively marked unknown because the Planetiler tile does not expose whether
  `render_height` came from real tags. Each z14 Overture feature stays its own feature so
  a UUID survives overzoom; z13 stays grouped per source with a representative
  `source_id` and `source_count`. Duplicate suppression now combines the centroid test
  with a vertex-overlap test (at least two interior vertices from either ring) and, for
  footprints clipped at a tile edge, a conservative bounding-box seam check across the 8
  neighbouring tiles. Counts are reported as `coveredCentroid`, `coveredOverlap` and
  `seamCovered`.
- Result: `apps/web/basemap/damascus-rif.pmtiles` 17.42 MiB -> 30.17 MiB (31,630,725
  bytes, SHA-256 `8f1ccdb8d0671010a35de5c76ccbc3d0a3474015dffd2d32de2e563e4c7c8241`),
  still 5,757 tiles, largest tile 467 KiB. z14 holds 139,369 OSM buildings and 456,394
  added AI-detected exterior rings; 3,599 Overture rings were dropped as already mapped
  (545 centroid, 3,054 vertex overlap of which 2,887 were seam cases). The committed
  archive was rebuilt with `build-basemap.mjs buildings` and unpacked.
- Evidence: before/after screenshots for Ghouta, Zabadani, Douma, Arbin, Qatana, the
  university area and Kafr Sousa live under `docs/evidence/basemap-quality/`.
  `playwright.config.ts` now runs 2 workers because the single Vite dev server cannot
  serve four parallel Chromium map instances reliably with the larger archive and the
  6.4 MB baseline.

## Verification

- `pnpm test:basemap`: 17/17 passed, including the new vertex-overlap and seam tests,
  z13 grouping, idempotent re-merge, sprite coverage, POI/shield guards, baseline
  provenance and the committed Jaramana tile holding merged buildings with `source`,
  `source_id` and boolean `height_known`.
- Re-running `build-basemap.mjs buildings` on the merged archive produced the same
  counts; merge is idempotent in the unit tests. The committed archive was decoded tile
  by tile and every listed tile exists; the 32 tiles without layers are empty tiles.
- `pnpm test` (web 29, API 11, shared 6), `pnpm typecheck` and `pnpm build` passed. The
  build has 6,546 files and 45.95 MB of `dist`, within Static Assets limits.
- `pnpm e2e`: 14/14 passed on desktop and mobile Chromium, including map readiness, the
  physical land-cover baseline in Ghouta and Zabadani, the failure/retry path, drawing,
  persistence and GeoJSON import. The earlier 4-worker run failed with spurious map load
  errors caused by dev-server contention; with `workers: 2` the same command is stable.
- `pnpm run test:handoff` (9/9) and `pnpm run format:handoff` passed.
- After the Stage C rebuild the university z14 and Ghouta z14 screenshots were regenerated
  and reviewed: no visual regression; the map stays legible and the baseline reads as
  physical land cover.
- Not verified: real Safari/iPhone, Firefox or WebKit (no browser available); the Docker
  Planetiler fallback (Planetiler was not rerun; only the committed archive was
  re-merged); the monthly refresh workflow on GitHub; any deployment.

## Risks and next steps

- The archive grew from 17.42 MiB to 30.17 MiB because every z14 building now carries
  identity and height provenance and Overture features are no longer collapsed. It stays
  under the 45 MiB / 1 MiB per tile / 19,000 tile gates, but each monthly refresh will add
  roughly this much to git history.
- The seam heuristic only applies to Overture footprints clipped at a tile edge. A real
  clipped building directly across the edge from an unrelated OSM building could be
  dropped; the count is visible as `seamCovered` for audit. The centroid + vertex-overlap
  rules can also miss an extreme offset duplicate.
- OSM `height_known` is always false at z14 even when `render_height` may be real, because
  the Planetiler tile does not expose the original tag. Any UI that shows height must say
  "AI or default" for those features.
- `workers: 2` in Playwright makes local E2E reliable but slower in CI than the previous
  default.
- Next useful actions: a building inspector that reads `source`, `source_id`,
  `height_known`/`height_source` and area; a real-device pass on iPhone Safari; a visual
  regression on a high-DPI screen; then the previously planned place search and shared
  team database. Rebuilding Planetiler with a newer OSM extract remains a separate,
  owner-approved step.
