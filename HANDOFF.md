# GIS platform handoff

Date: 2026-10-19 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `feat/basemap-quality`, based on `feat/overture-buildings` (not pushed).

Latest record: [Basemap quality repair](docs/handoffs/2026-10-19-12-basemap-quality.md).

## Current project state

- Scope is the Damascus and Rif Dimashq governorates only (OCHA COD-AB union).
  The public editor has no sign-in, saves to browser storage, and makes no Neon
  Auth or protected API requests.
- The map is clipped to the union of the two governorates; saves, edits, imports
  and GPS positions must lie inside it. Boundaries are humanitarian, not legal or
  cadastral.
- The basemap is self-hosted: a committed PMTiles archive is unpacked into static
  tiles and read through MapLibre's `basemap://` protocol. The app requests nothing
  outside its origin.
- Buildings at z13–14 are OpenStreetMap (139,369) plus AI-detected footprints from
  Overture Maps / Microsoft (456,394), drawn alike; OSM wins where both exist. Every
  building has `source`; z14 also carries `source_id` and honest
  `height_known`/`height_source`. Duplicate suppression uses centroid, vertex-overlap
  and a tile-seam check. The archive is 30.17 MiB with 5,757 tiles. Google data is not
  used (Syria is a Google Maps Platform prohibited territory). A monthly workflow opens
  a pull request with refreshed data.
- A physical land-cover baseline (ESA WorldCover 2021 v200, CC BY 4.0, ~84 m output
  grid) is rendered under the OSM landcover/landuse layers in Ghouta, Zabadani and the
  wider region; its committed GeoJSON is 6.4 MB and its provenance sidecar is checked.
- The interface uses `Shell`, `ActionDock`, `WorkspacePanel`, `FeatureInspector`,
  `MapControls` and `Toast`, with a light/dark theme that persists. All interface text
  comes from `ar.json`/`en.json`; a unit test checks that every literal key used exists
  in both. Map loading now uses a visibility-aware watchdog so a hidden tab cannot show
  a false load error.
- The deployed preview https://damascus-gis-preview.double-h-design.workers.dev
  still serves the `ef853e5` build, without the redesign, the new buildings or this
  basemap-quality work.

## Verification and limitations

See the latest record. Types, unit tests (web 29, API 11, shared 6), basemap tests
(17), production build, local desktop/mobile Chromium E2E (14/14), handoff tests and
formatting passed. The monthly workflow has not run on GitHub yet. Real Safari/iPhone,
Firefox and WebKit are unverified, as is the Docker Planetiler fallback. Browser storage
is local and unencrypted.

## Next agent

Read the brief, AGENTS and the latest linked record. Open pull requests from
`feat/ui-modernization`, then `feat/overture-buildings`, then `feat/basemap-quality`;
pushes to `main`, deployments and live SQL need separate owner approval. After any
change, validate the map, drawing tools and both languages, and record actual results in
a new handoff.
