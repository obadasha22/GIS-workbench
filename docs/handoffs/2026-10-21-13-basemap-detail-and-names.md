# Handoff: street-level basemap detail, districts, neighbourhoods and place names

Date: 2026-10-21 (Asia/Damascus).
Branch: `fix/basemap-style-detail`, based on `feat/basemap-quality` (`829f3c1`), not
pushed. Code commit: `5ef36a0`. Author/agent: Claude Code (Claude Opus 5.5).

## Changes

- Why: running `feat/basemap-quality` locally showed that buildings vanished at z14 and
  above, and the owner's review found that most of the map's detail (buildings, districts,
  neighbourhoods, villages, terrain names) was missing. Most of it was already in the
  tiles but hidden by the style; the rest came from open sources already pinned or
  licence-compatible. The owner asked for the style fixes first, then the place names
  and the lower administrative boundaries, on a new branch, checked in the browser and
  not pushed.
- Style (`scripts/basemap/style-quality.mjs`, regenerated
  `apps/web/public/basemap/style.json`, 117 -> 124 layers): the `building` layer lost its
  `maxzoom: 14` (the removed `building-3d` extrusion had taken over from z14, so no
  building drew at street level); `landuse_residential_detail` has no maxzoom (was 15);
  `DETAIL_MINZOOM` shows POIs (rank 1/7/20 at z14/15/16) and minor/path street names
  (z14/z15) one zoom earlier; `label_other` text grows from 10 to 14; a new `housenumber`
  layer draws from z17. `style.test.mjs` locks these.
- Lower administrative boundaries (`scripts/basemap/prepare-boundaries.mjs`): the same
  pinned COD-AB archive (`sources.json` -> `codAb.members`) now also writes
  `damascus-rif-adm2.geojson` (10 districts), `damascus-rif-adm3.geojson` (37
  sub-districts) and `damascus-rif-neighbourhoods.geojson` (100 OCHA neighbourhood areas,
  dated 2016, mostly Damascus city). Counts are pinned and the build fails on a different
  release; geometry is unsimplified; stray underscores in names are cleaned. The existing
  adm1 and union output is byte-identical. `damascus-rif-source.json` records the members.
- Place names (`scripts/basemap/places.mjs`, `build-places.mjs`, new `pnpm build:places`):
  GeoNames `SY.zip` (CC BY 4.0, pinned in `sources.json` -> `geonames` by SHA-256
  `7c3e2e65…bca2`, retrieved 2026-10-20, cached under `.cache/basemap/geonames/`) becomes
  `geonames-places.geojson` with 5,477 names OSM lacks (neighbourhood 93, locality 322,
  terrain 1,685, water 1,825, named area 1,004, heritage 352, farm 196), plus
  `damascus-rif-admin-labels.geojson` (9 district labels "منطقة …", 36 sub-district labels
  "ناحية …", 89 OCHA neighbourhood labels) and the provenance sidecar `places-source.json`.
  Names already shown by OSM at z14 are dropped per kind and radius, including Arabic
  spelling variants (consonant-skeleton match); a 300 m crowding rule and a 1 km repeat
  rule thin the rest. Latin-only rows have no `name`, so the Arabic map skips them.
  Swimming pools (`H.POOL`) and water tanks (`H.RSVT`) are excluded. The output is
  reproducible from the cached archive. `places.test.mjs` covers the rules.
- Style and map wiring: `style-quality.mjs` adds the `gazetteer` source and six
  `gazetteer-*` symbol layers right after the last fill/line layer (above buildings, below
  every OSM label). `apps/web/src/map/MapCanvas.tsx` adds the `districts`,
  `subdistricts`, `neighbourhoods` and `admin-labels` sources with their line and label
  layers (districts from z7, sub-districts from z9, neighbourhood outlines from z13), all
  under the boundaries toggle and in `optionalSources`, so a failed load never fails the
  map. `basemap.ts` `withoutOsmAdminLines` now also drops `boundary_2`, `boundary_3` and
  `label_state`, so OSM admin lines 2–6 are hidden and nothing is drawn twice; disputed
  lines stay.
- Interface text: `tools.boundaries` is now "الحدود الإدارية" / "Administrative
  boundaries" in `ar.json`/`en.json`.
- Docs: `README.md`, `apps/web/public/data/README.md`, `docs/BOUNDARIES.md` (new
  districts/sub-districts/neighbourhoods section) and `docs/PROJECT_BRIEF.md` (decision-log
  row dated 2026-10-20: COD-AB lower levels, GeoNames names, OSM admin 5–6 hidden).
- This commit only adds this record and updates `HANDOFF.md`; no code changed after
  `5ef36a0`.

## Verification

Results from the session that wrote `5ef36a0`, on the same tree:

- `pnpm test`: shared 6, API 11, web 29 passed. `pnpm typecheck` clean.
- `pnpm run test:basemap`: 28/28 passed (8 new place-name tests, 2 new style tests).
- `pnpm build`: passed; `apps/web/dist` has 6,552 files (Cloudflare free limit 20,000).
  The new GeoJSON adds about 2.9 MB uncompressed.
- `pnpm e2e`: 14/14 on desktop and mobile Chromium in a clean run (1.9 min). Earlier
  runs had flakes caused by editing files and running unit tests during E2E (HMR reloads,
  CPU contention), not by the change; the clean run had nothing else running.
- Headless Chromium check of the dev server: the map was ready in about 4 s; central
  Damascus at z13.6 showed 44 OCHA and 19 GeoNames neighbourhood labels; districts were
  labelled "منطقة …"; the English interface showed Latin names; the boundaries toggle hid
  every administrative layer.
- Prettier on `apps/web/src` and `scripts` was clean.

Rerun for this record on 2026-10-21, on the same tree:

- `pnpm test` (shared 6, API 11, web 29), `pnpm typecheck`, `pnpm run test:basemap`
  (28/28) and `pnpm build` (6,552 files in `apps/web/dist`) passed again.
- `pnpm run test:handoff` passed 9/9; `pnpm run format:handoff` passed.

Not verified: real Safari/iPhone, Firefox and WebKit (no device or browser available);
the in-app browser pane, which loads too slowly while hidden and showed a false
load-error banner (an environment artefact, not reproduced in headless Chromium); any
deployment; the monthly refresh workflow on GitHub. E2E was not rerun for this record.

## Risks and next steps

- Load: about 2.9 MB of extra GeoJSON (gazetteer, sub-districts, neighbourhoods) loads at
  start-up. If start-up on slow mobile links suffers, move it into vector tiles or load the
  neighbourhood and gazetteer layers on demand by zoom.
- GeoNames regenerates `SY.zip` upstream every day, so a fresh download fails the pinned
  checksum on purpose. Refreshing the names means re-pinning deliberately and reviewing
  the counts.
- GeoNames points are not surveyed and some may be misplaced or outdated; OCHA
  neighbourhoods are dated 2016. Both are context, not authoritative data.
- OSM's own district and sub-district lines are now hidden in favour of COD-AB (recorded in
  the project brief). Where they disagree, only COD-AB is shown.
- Still missing from the owner's review: terrain and hillshade (e.g. Copernicus GLO-30),
  satellite imagery (owner decision between the Esri free tier and Sentinel-2), more POIs
  (e.g. Overture Places) and street names, which only OSM mapping can fix.
- Next useful actions: owner review of `fix/basemap-style-detail` in the browser; with the
  owner's approval, push it and open pull requests in order (`feat/ui-modernization`,
  `feat/overture-buildings`, `feat/basemap-quality`, then this branch); a real-device pass
  on iPhone Safari. Pushes to `main`, deployments and live SQL need separate owner approval.
