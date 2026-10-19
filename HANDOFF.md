# GIS platform handoff

Date: 2026-10-19 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `feat/overture-buildings`, based on `feat/ui-modernization` (not pushed).

Latest record: [AI-detected buildings and a monthly refresh](docs/handoffs/2026-10-19-11-overture-buildings.md).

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
  Overture Maps / Microsoft (459,448), drawn alike; OSM wins where both exist and every
  building has `source`. Google data is not used (Syria is a Google Maps Platform
  prohibited territory). A monthly workflow opens a pull request with refreshed data.
- The interface was redesigned into `Shell`, `ActionDock`, `WorkspacePanel`,
  `FeatureInspector`, `MapControls` and `Toast` components (`feat/ui-modernization`),
  with a light/dark theme that persists. All interface text comes from
  `ar.json`/`en.json`; a unit test checks that every literal key used exists in both.
- The deployed preview https://damascus-gis-preview.double-h-design.workers.dev
  still serves the `ef853e5` build, without the redesign or the new buildings.

## Verification and limitations

See the latest record. Types, unit tests (web 25, API 11, shared 6), basemap tests
(8), production build, local desktop/mobile Chromium E2E, handoff tests and formatting
passed. The monthly workflow has not run on GitHub yet. Real Safari/iPhone, Firefox
and WebKit are unverified. Browser storage is local and unencrypted.

## Next agent

Read the brief, AGENTS and the latest linked record. Open pull requests from
`feat/ui-modernization` and then `feat/overture-buildings`; pushes to `main`,
deployments and live SQL need separate owner approval. After any change, validate
the map, drawing tools and both languages, and record actual results in a new handoff.
