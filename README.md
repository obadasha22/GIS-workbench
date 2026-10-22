# Damascus and Rif Dimashq GIS

A browser GIS editor without sign-in for the Damascus and Rif Dimashq governorates,
on a self-hosted vector basemap. The changes from `feat/damascus-rif-basemap` are
merged into `main` and live at
https://damascus-gis-preview.double-h-design.workers.dev (deployed 2026-10-19).

## Current behaviour

- Arabic/English UI with RTL/LTR; map names follow the UI language. The map is
  clipped to the two governorates (OCHA COD-AB boundaries): outside is plain
  background and the camera stays inside the region. Street, building and POI
  detail is OpenStreetMap data in the OpenMapTiles schema with the Liberty style, plus
  AI-detected building footprints (Microsoft, via Overture Maps) where OSM has none,
  served from this app's own origin with no external requests. A workflow every three
  months opens a pull request with refreshed data.
- District, sub-district and neighbourhood boundaries and names come from OCHA COD-AB;
  about 5,500 GeoNames names that OSM lacks (villages, neighbourhoods, mountains, wadis,
  springs, named land, heritage sites, farms) are labelled under the OSM labels.
- Draw and edit points, lines, polygons, rectangles, circles and freehand areas.
- Layers with colours and visibility; names, notes, extra scalar JSON attributes,
  Arabic search, selection, duplication, deletion and 20-step undo/redo.
- Distance, perimeter and area in metres, square metres and dunum; configurable
  spatial buffers, coordinate navigation, GPS, fit-to-features, fullscreen and print.
- Saved, edited and imported geometries, buffers, coordinate jumps and GPS
  positions must lie inside the two governorates.
- GeoJSON import has an explicit preview and atomic validation. Export retains
  supported properties, layer names/colours and empty layers using GeoJSON foreign
  members. Unsupported geometries/properties are rejected rather than discarded.
- Edits save in this browser. They are not encrypted, shared with teammates or
  synchronised to Neon. Export backups; clearing browser storage loses local work.
  Viewing needs the app's own origin; there is no offline caching yet.

The public UI makes no auth or API requests. The existing Worker API keeps its
JWT and membership protection; no private team data has been made public.

## Development and checks

Use the root pnpm scripts from this repository: `dev`, `test`, `typecheck`,
`build`, `build:preview`, and `e2e`. No frontend environment variables are needed.
`dev` and `build` unpack the committed basemap archive first; rebuilding the archive
itself is described in [deployment notes](docs/DEPLOYMENT.md#rebuilding-the-basemap).
For an already-running preview, set `E2E_BASE_URL` to its URL before the E2E script.
Chromium desktop and mobile emulation are covered; real iPhone/Safari is unverified.

`apps/web` contains the public editor; `apps/api` preserves the protected team API;
`packages/shared` contains geometry and data validation. The earlier app under
`prototypes/damascus-gis` is preserved as reference.

## Scope and limits

100 layers, 1,000 features, 500 vertices per geometry, 4 MB of workspace storage;
imports are limited to 2 MB and 20,000 vertices. Point, LineString and simple
Polygon geometries are supported; multipart geometry and polygon holes are not.
Measurements are geographic estimates, not cadastral surveys. Boundaries are
humanitarian COD-AB lines (valid 2020-12-17), not legal or cadastral; see
[boundaries](docs/BOUNDARIES.md) and [data attribution](apps/web/public/data/README.md).

Satellite imagery, routing, topology/parcel ownership workflows, attachments,
advanced thematic rendering, offline basemaps and collaborative sync remain future
work. This is a core browser GIS editor, not full desktop GIS parity.

Read [HANDOFF.md](HANDOFF.md), [AGENTS.md](AGENTS.md) and the latest linked record
before editing or pushing. Owner approval is required before deployment, live SQL,
paid services or any push; never push or merge main without explicit authorization.
See [deployment notes](docs/DEPLOYMENT.md) and [project brief](docs/PROJECT_BRIEF.md).
