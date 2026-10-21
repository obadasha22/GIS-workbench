# GIS platform handoff

Date: 2026-10-21 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `chore/quarterly-basemap-refresh`, based on `main` (`eb4cf94`), pushed for a
pull request.

Latest record:
[Preview deployment of eb4cf94 and a quarterly basemap refresh](docs/handoffs/2026-10-21-15-preview-deploy-and-quarterly-refresh.md).

`main` (`eb4cf94`) holds the interface redesign, the Overture buildings, the
basemap-quality work, the street-level detail and place names (these reached `main`
without pull requests) and the deploy-readiness fixes (pull request #3). The owner now
has write access to the repository and membership of the Cloudflare account, and
deploys with their own Wrangler login after explicit approval in chat.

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
  used (Syria is a Google Maps Platform prohibited territory). A workflow opens a pull
  request with refreshed data every three months (5 January, April, July, October) or on
  demand; it was monthly until 2026-10-21, but each refresh adds ~30 MiB to the repository.
- A physical land-cover baseline (ESA WorldCover 2021 v200, CC BY 4.0, ~84 m output
  grid) is rendered under the OSM landcover/landuse layers in Ghouta, Zabadani and the
  wider region; its committed GeoJSON is 3.5 MB (coordinates rounded to five decimals) and
  its provenance sidecar records its size and checksum.
- Buildings, residential areas, POIs and street names now draw at street zoom (the
  building layer was capped at z14); house numbers show from z17.
- COD-AB also provides the 10 districts, 37 sub-districts and 100 OCHA neighbourhood
  areas (2016), drawn and labelled under the "Administrative boundaries" toggle. OSM's
  own admin lines 2–6 are hidden so no line is drawn twice.
- 5,477 GeoNames place names (CC BY 4.0, pinned by checksum) that OSM lacks — villages,
  neighbourhoods, terrain, water, named land, heritage sites and farms — sit below every
  OSM label; names OSM or OCHA already show nearby are dropped. `pnpm build:places`
  rebuilds them and the boundary files.
- Start-up loads the land cover, the governorates, the districts and the admin labels.
  Place names, sub-districts and neighbourhoods load one zoom level before they draw (z10,
  z8, z12). The first phone view fetches about 4.1 MB of GeoJSON, against 9.6 MB before.
- The credits and the scale bar share one corner, away from the map controls and the side
  panel, and stay expanded. The drawing toolbar scrolls sideways on phones.
- The interface uses `Shell`, `ActionDock`, `WorkspacePanel`, `FeatureInspector`,
  `MapControls` and `Toast`, with a light/dark theme that persists. All interface text
  comes from `ar.json`/`en.json`; a unit test checks that every literal key used exists
  in both. Map loading now uses a visibility-aware watchdog so a hidden tab cannot show
  a false load error.
- The preview https://damascus-gis-preview.double-h-design.workers.dev serves `main`
  `eb4cf94` since 2026-10-21 (Worker version `fb30bc17-9255-435e-a35c-0bf4c7f6b184`, tag
  `git-eb4cf94`). This branch changes only the refresh schedule and documentation and
  needs no deployment.

## Verification and limitations

See the latest record. Types, unit tests (web 30, API 11, shared 6), basemap tests
(28), production build (6,552 files), local desktop/mobile Chromium E2E (14/14) and hosted
E2E against the preview (8 passed, 6 development-only skipped) passed, both with the
installed Chromium build because Playwright 1.64.1 expects a newer one; handoff tests and
formatting passed. The refresh workflow has not run on GitHub yet; it needs the repository
setting that lets GitHub Actions create pull requests, which only an admin can change. Real
Safari/iPhone,
Firefox and WebKit are unverified, as is the Docker Planetiler fallback. Browser storage
is local and unencrypted.

## Next agent

Read the brief, AGENTS and the latest linked record. The pull request from
`chore/quarterly-basemap-refresh` waits for review and merge. Pushes to `main`,
deployments and live SQL need separate owner approval. After any change, validate the map, drawing tools and both
languages, and record actual results in a new handoff.
