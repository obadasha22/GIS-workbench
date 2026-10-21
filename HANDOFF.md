# GIS platform handoff

Date: 2026-10-21 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `fix/basemap-style-detail`, based on `feat/basemap-quality` (`829f3c1`), not
pushed.

Latest record:
[Street-level detail, districts, neighbourhoods and place names](docs/handoffs/2026-10-21-13-basemap-detail-and-names.md).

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
- Buildings, residential areas, POIs and street names now draw at street zoom (the
  building layer was capped at z14); house numbers show from z17.
- COD-AB also provides the 10 districts, 37 sub-districts and 100 OCHA neighbourhood
  areas (2016), drawn and labelled under the "Administrative boundaries" toggle. OSM's
  own admin lines 2–6 are hidden so no line is drawn twice.
- 5,477 GeoNames place names (CC BY 4.0, pinned by checksum) that OSM lacks — villages,
  neighbourhoods, terrain, water, named land, heritage sites and farms — sit below every
  OSM label; names OSM or OCHA already show nearby are dropped. `pnpm build:places`
  rebuilds them and the boundary files.
- The interface uses `Shell`, `ActionDock`, `WorkspacePanel`, `FeatureInspector`,
  `MapControls` and `Toast`, with a light/dark theme that persists. All interface text
  comes from `ar.json`/`en.json`; a unit test checks that every literal key used exists
  in both. Map loading now uses a visibility-aware watchdog so a hidden tab cannot show
  a false load error.
- The deployed preview https://damascus-gis-preview.double-h-design.workers.dev
  still serves the `ef853e5` build, without the redesign, the new buildings, the
  basemap-quality work or this branch.

## Verification and limitations

See the latest record. Types, unit tests (web 29, API 11, shared 6), basemap tests
(28), production build (6,552 files), local desktop/mobile Chromium E2E (14/14), handoff
tests (9/9) and formatting passed. The monthly workflow has not run on GitHub yet. Real Safari/iPhone,
Firefox and WebKit are unverified, as is the Docker Planetiler fallback. Browser storage
is local and unencrypted.

## Next agent

Read the brief, AGENTS and the latest linked record. `fix/basemap-style-detail` needs
the owner's approval before it is pushed. Open pull requests from
`feat/ui-modernization`, then `feat/overture-buildings`, then `feat/basemap-quality`,
then `fix/basemap-style-detail`; pushes to `main`, deployments and live SQL need separate
owner approval. After any
change, validate the map, drawing tools and both languages, and record actual results in
a new handoff.
