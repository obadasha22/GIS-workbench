# GIS platform handoff

Date: 2026-10-19 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `feat/ui-modernization`, based on `6f745ff` (not pushed).

Latest record: [Modern UI/UX redesign and local verification](docs/handoffs/2026-10-19-10-ui-ux-modernization.md).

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
- The interface was redesigned into `Shell`, `ActionDock`, `WorkspacePanel`,
  `FeatureInspector`, `MapControls` and `Toast` components, with a light/dark theme
  that persists. All interface text comes from `ar.json`/`en.json`; a unit test
  checks that every literal key used exists in both.
- The deployed preview https://damascus-gis-preview.double-h-design.workers.dev
  still serves the `ef853e5` build, not the redesign.
- Google Maps Platform is unsuitable for building footprints here (see the latest
  record); Overture Maps and HDX/OSM data are the open alternatives.

## Verification and limitations

See the latest record. Types, unit tests (web 25, API 11, shared 6), production
build, 12/12 local desktop/mobile Chromium E2E cases, handoff tests and formatting
passed after the review fixes. Real Safari/iPhone, Firefox and WebKit are
unverified. Browser storage is local and unencrypted.

## Next agent

Read the brief, AGENTS and the latest linked record. Open a pull request from
`feat/ui-modernization`; pushes to `main`, deployments and live SQL need separate
owner approval. After any change, validate the map, drawing tools and
both languages, and record actual results in a new handoff.
