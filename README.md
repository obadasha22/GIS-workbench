# Syria GIS

The working branch opens a detailed Syria-only GIS editor without sign-in.
Deployed preview: https://damascus-gis-preview.double-h-design.workers.dev.
The owner authorized preview deployment and the `feat/syria-open-gis` branch push;
main remains unchanged.

## Current behaviour

- Arabic/English UI with RTL/LTR. The country outline masks the rest of the world;
  14 governorate boundaries are included. Street, building and POI detail comes
  from OpenFreeMap / OpenStreetMap, with an OSM raster alternative.
- Draw and edit points, lines, polygons, rectangles, circles and freehand areas.
- Layers with colours and visibility; names, notes, extra scalar JSON attributes,
  Arabic search, selection, duplication, deletion and 20-step undo/redo.
- Distance, perimeter and area in metres, square metres and dunum; configurable
  spatial buffers, coordinate navigation, GPS, fit-to-features, fullscreen and print.
- GeoJSON import has an explicit preview and atomic validation. Export retains
  supported properties, layer names/colours and empty layers using GeoJSON foreign
  members. Unsupported geometries/properties are rejected rather than discarded.
- Edits save in this browser. They are not encrypted, shared with teammates or
  synchronised to Neon. Export backups; clearing browser storage loses local work.
  Basemap viewing still needs internet.

The public UI makes no auth or API requests. The existing Worker API keeps its
JWT and membership protection; no private team data has been made public.

## Development and checks

Use the root pnpm scripts from this repository: `dev`, `test`, `typecheck`,
`build`, `build:preview`, and `e2e`. No frontend environment variables are needed.
For an already-running preview, set `E2E_BASE_URL` to its URL before the E2E script.
Chromium desktop and mobile emulation are covered; real iPhone/Safari is unverified.

`apps/web` contains the public editor; `apps/api` preserves the protected team API;
`packages/shared` contains geometry and data validation. The earlier app under
`prototypes/damascus-gis` is preserved as reference.

## Scope and limits

100 layers, 1,000 features, 500 vertices per geometry, 4 MB of workspace storage;
imports are limited to 2 MB and 20,000 vertices. Point, LineString and simple
Polygon geometries are supported; multipart geometry and polygon holes are not.
Measurements are geographic estimates, not cadastral surveys. Boundary datasets
represent 2017; see [data attribution](apps/web/public/data/README.md).

Satellite imagery, routing, topology/parcel ownership workflows, attachments,
advanced thematic rendering, offline basemaps and collaborative sync remain future
work. This is a core browser GIS editor, not full desktop GIS parity.

Read [HANDOFF.md](HANDOFF.md), [AGENTS.md](AGENTS.md) and the latest linked record
before editing or pushing. Owner approval is required before deployment, live SQL,
paid services or any push; never push or merge main without explicit authorization.
See [deployment notes](docs/DEPLOYMENT.md) and [project brief](docs/PROJECT_BRIEF.md).
