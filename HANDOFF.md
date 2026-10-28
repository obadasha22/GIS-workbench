# GIS platform handoff

Date: 2026-10-28 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `track/basemap` (Track E of Phase 2, from `main` `a5e3825`; no pull request). It adds
the hybrid satellite view, the Douma drone imagery from OpenAerialMap, a WorldPop population
density layer, a note on adding zoning plans and a served-file budget test. Besides its own
folders it touches a few `apps/web` map files and two locale keys, agreed with the owner.
Track A is on `track/research` (catalog v2, market study, wireframes, brief draft; its record
25 is on that branch).

`main` is at `a5e3825`: pull request #7 merged `track/contract` (Phase 1, the shared
real-estate contract) on 2026-10-27. Before it, `27ec65a` (pull requests #5 and #6, merged
2026-10-27) took in everything that
was on `obada/integration`: `feat/place-search`, `feat/overture-places`,
`obada/map-overhaul`, `obada/fix-undo-seed`, `fix/editor-bugs`, the reviewed DeepSeek wave 1
and `obada/satellite-imagery`. Where the state below says a feature is "on" one of those
branches, it is now in `main`.

Latest record:
[Track E: hybrid satellite view, Douma drone imagery, WorldPop density](docs/handoffs/2026-10-28-26-basemap.md).
Previous (on this branch):
[Phase 1: shared real-estate contract](docs/handoffs/2026-10-27-24-contract.md),
[Satellite imagery (EOxCloudless 2025) and Overture businesses on the map](docs/handoffs/2026-10-27-23-satellite-imagery.md),
[DeepSeek wave 1: phone sheet, start view, credits, coordinates, header](docs/handoffs/2026-10-27-22-deepseek-wave-1.md),
[Integration branch, security headers, glued search names, dark airfields](docs/handoffs/2026-10-26-21-integration-hardening.md),
[First-visit Undo no longer removes the default layer](docs/handoffs/2026-10-26-20-undo-seed.md),
[Editor bug fixes from the QA review](docs/handoffs/2026-10-22-17-editor-bug-fixes.md) and
[Map overhaul: raster land cover, terrain, palette, dark map, layers menu](docs/handoffs/2026-10-24-19-map-overhaul.md).

Before that, `main` (`3132224`) held the interface redesign, the Overture buildings, the
basemap-quality work, the street-level detail and place names (these reached `main`
without pull requests), the deploy-readiness fixes (pull request #3) and the quarterly
refresh with the preview-deployment record (pull request #4, merged by the agent at the
owner's request). The owner has write access to the repository and membership of the
Cloudflare account, and deploys with their own Wrangler login after explicit approval in
chat.

## Current project state

- Direction (owner, 2026-10-27): the platform becomes a land and real-estate map for
  Damascus and Rif Dimashq. Parcels carry ownership classes and sale, rent, project or
  investment listings; a data team enters them in a back office (today's editor) and clients
  browse a separate public portal on the same API. Agreed so far: the team traces parcels
  (marked approximate) until official data exists, free now and paid later, the team plus
  verified agents publish, owner names only for ID-checked clients with every view logged,
  prices in SYP and USD, no fixed launch date. `docs/PROJECT_BRIEF.md` still describes the
  earlier scope; a draft update with five contradictions for the team is in
  `docs/research/project-brief-update.md` (on `track/research`). The phased plan is
  `docs/PLATFORM_PLAN.md` (plan v2): Phase 1 is the shared contract, then independent tracks
  (A research, B API, C back office, D portal, E basemap) merged once in
  `release/platform-v1`.
- Phase 1 contract (in `main` since pull request #7): Zod schemas in `packages/shared/src/realestate/`
  (parcel, party, right in shares of 2400, building unit, listing, media, project, inquiry,
  favourite, saved search, notification, roles, ID check, owner-name view log, the search
  contract and the review workflow), bilingual code lists in `packages/shared/src/catalog/`,
  the PostGIS migration `apps/api/migrations/002_realestate.sql` (file only, never applied),
  the routes in `docs/api/realestate.md` and fictional sample data in
  `packages/shared/fixtures/`.
- Scope is the Damascus and Rif Dimashq governorates only (OCHA COD-AB union).
  The public editor has no sign-in, saves to browser storage, and makes no Neon
  Auth or protected API requests. The default layer made on a first visit is not an
  undo step (on `obada/fix-undo-seed`).
- The map is clipped to the union of the two governorates; saves, edits, imports
  and GPS positions must lie inside it. Boundaries are humanitarian, not legal or
  cadastral.
- The basemap is self-hosted: a committed PMTiles archive is unpacked into static
  tiles and read through MapLibre's `basemap://` protocol. The app requests nothing
  outside its origin, and on `obada/integration` `apps/web/public/_headers` enforces that
  with a same-origin Content Security Policy and other security headers; `connect-src` must
  gain the Neon Auth origin when sign-in is wired. `/healthz/db` no longer reports the
  database name or version.
- Buildings at z13–14 are OpenStreetMap (139,369) plus AI-detected footprints from
  Overture Maps / Microsoft (456,394), drawn alike; OSM wins where both exist. Every
  building has `source`; z14 also carries `source_id` and honest
  `height_known`/`height_source`. Duplicate suppression uses centroid, vertex-overlap
  and a tile-seam check. The archive is 30.17 MiB with 5,757 tiles. The platform is
  independent of Google Maps (owner's decision, 2026-10-24): no scraping, links or data
  from it; its terms forbid bulk downloads and other map datasets. A workflow opens a pull
  request with refreshed data every three months (5 January, April, July, October) or on
  demand; on this branch it also rebuilds the place search index. It was monthly until
  2026-10-21, but each refresh adds ~30 MiB to the repository.
- Land cover is ESA WorldCover 2021 v200 (CC BY 4.0) rendered from its 10 m tiles into soft
  512 px WebP raster tiles (z6–z11, `apps/web/basemap/landcover.pmtiles`, 1.11 MiB) under the
  OSM land cover and land use; the old ~100 m GeoJSON baseline is gone. Shaded relief comes
  from Tilezen Terrain Tiles (SRTM, GMTED2010, ETOPO1; `terrain.pmtiles`, 7.09 MiB, z5–z11).
  Both are built once (`pnpm build:landcover`, `pnpm build:terrain`), unpacked with the
  basemap before dev and build, and read through `basemap://`; they are not in the refresh.
- A "Map layers" menu in the map controls switches terrain shading, land cover, contour
  lines (maplibre-contour from the terrain tiles, loaded on first use) and 3D buildings
  (real heights where known, 6 m otherwise); the choice is saved in the browser. The basemap
  follows the dark theme without reloading the style (owner request, 2026-10-24, on
  `obada/map-overhaul`).
- On `obada/integration`: a "Satellite imagery" switch tops that menu. EOxCloudless
  2025 (Sentinel-2, about 10 m per pixel, CC BY-NC-SA 4.0: non-commercial only) is committed
  as `apps/web/basemap/imagery.pmtiles` (33.86 MiB; z0–13 for the region, z14 over Damascus
  and the Ghouta), built once by `pnpm build:imagery` and read through `basemap://`. 1,399
  Overture businesses (`public/data/businesses.geojson`, built by `pnpm build:search`) draw
  with icons from z15 (landmarks) and z16 (shops, cafés, offices) and name their source when
  clicked.
- On `track/basemap` (Track E): the satellite switch is always hybrid, with thin light roads
  and white names on a dark halo (`style.metadata["gis:hybrid"]`, applied by `map-theme.ts`
  ahead of the dark values). Over it, the Douma Local Council drone pilot from OpenAerialMap
  (2.9 cm, CC BY 4.0) shows from z16 to z21 (`drone.pmtiles`, 16.58 MiB, built by
  `pnpm build:drone` from `scripts/basemap/drone-sets.json`; `scripts/basemap/drone.md` adds a
  council set). A "Population density (2020 estimate)" switch shows WorldPop 2020 people per
  km² in six classes (`population.pmtiles`, 0.21 MiB, `pnpm build:population`). No zoning plan
  has been shared; `scripts/basemap/zoning.md` describes how to add one.
  `scripts/basemap/file-budget.test.mjs` keeps the served files under the Worker's 20,000.
- Buildings, residential areas, POIs and street names now draw at street zoom (the
  building layer was capped at z14); house numbers show from z17.
- COD-AB also provides the 10 districts, 37 sub-districts and 100 OCHA neighbourhood
  areas (2016), drawn and labelled under the "Administrative boundaries" toggle. OSM's
  own admin lines 2–6 are hidden so no line is drawn twice.
- 5,477 GeoNames place names (CC BY 4.0, pinned by checksum) that OSM lacks — villages,
  neighbourhoods, terrain, water, named land, heritage sites and farms — sit below every
  OSM label; names OSM or OCHA already show nearby are dropped. `pnpm build:places`
  rebuilds them and the boundary files.
- A place search sits in the top bar (an icon on phones, on `feat/place-search`). It
  covers COD-AB areas and OCHA neighbourhoods, OSM places, landmarks and (on this branch)
  businesses, GeoNames names, and businesses from Overture Maps places (mostly Meta pages,
  CDLA Permissive 2.0; name, kind and point only, no contact details), which merge into an
  OSM entry with the same name nearby: 15,501 places in `search-index.json` (names that glue
  an Arabic and a Latin name are split first, on `obada/integration`), built from
  committed files (including `apps/web/basemap/overture-places.json`) by
  `pnpm build:search` and fetched on first use (1.67 MB raw, about 361 KB gzip). Overture
  places are drawn on the map (as businesses). It matches Arabic and Latin
  spellings through `packages/shared/src/search.ts`, which the feature filter and the
  label build share. A result shows a pin or an area outline with a card that follows the
  language. Typed coordinates replaced the panel's coordinate box. Streets are not
  searchable yet.
- On screens 768 px and wider, the map frames the region in the part the side panel leaves
  visible, and the camera limits follow that part (on `feat/place-search`).
- From `fix/editor-bugs`, the 11 editor bugs from the QA review are fixed. Measuring needs no
  name and can be kept as a feature. A live length and area show while drawing, in the interface
  language. Your own features are labelled, and clicking the basemap names what is there and its
  source. A Print button prints the map at a true scale with a header, legend, scale bar,
  credits and north arrow. The inspector stays clear of the toolbar, and the phone toolbar shows
  when it scrolls. Import errors name the feature and the limit. The default layer name follows
  the language, copies and buffers are named after the feature, and buffers use the radius
  slider.
- Start-up loads the governorates, the districts and the admin labels; land cover and
  relief are tiles.
  Place names, sub-districts and neighbourhoods load one zoom level before they draw (z10,
  z8, z12). The first phone view fetches about 0.8 MB of map data on `obada/map-overhaul`
  (about 4.1 MB of GeoJSON before it, 9.6 MB before that).
- The credits and the scale bar share one corner, away from the map controls and the side
  panel. On wider screens the credits stay expanded; on phones (on `obada/integration`) they
  show on load and fold to MapLibre's "i" button after five visible seconds or the first move.
  The drawing toolbar scrolls sideways on phones.
- On `obada/integration` (DeepSeek wave 1, reviewed): the map opens on Damascus and the Ghouta
  (`START_BBOX`), which the Home control returns to ("Back to Damascus"); the panel's "All
  Damascus & Rif" action still fits the whole region, and the camera limits still allow it.
  On phones the panel is a bottom sheet over a full-screen map (closed, half, full; tap or drag
  the handle). It stays closed while a shape is drawn and opens half way for the finished
  shape's form, a layer form, an import preview or an error; the map controls show only beside
  the closed sheet. The phone header no longer overlaps (the title hides below 360 px), typed
  and shown coordinate pairs read left to right in Arabic, and the layers menu opens upward.
- The interface uses `Shell`, `ActionDock`, `WorkspacePanel`, `FeatureInspector`,
  `MapControls`, `PlaceSearch` and `Toast`, with a light/dark theme that persists. All
  interface text comes from `ar.json`/`en.json`; a unit test checks that every literal key
  used exists in both. Map loading uses a visibility-aware watchdog so a hidden tab cannot
  show a false load error.
- The preview https://damascus-gis-preview.double-h-design.workers.dev serves `main`
  `eb4cf94` since 2026-10-21 (Worker version `fb30bc17-9255-435e-a35c-0bf4c7f6b184`, tag
  `git-eb4cf94`); `3132224` adds only docs and the refresh schedule. Nothing merged after
  that (place search, map overhaul, satellite, wave 1) is deployed yet.

## Verification and limitations

See the latest records. On `track/basemap`: types, unit tests (web 73, API 11, shared 44),
basemap tests (62) and the production build (11,489 files) passed; the hybrid view, the drone
imagery and the population layer were checked in Chromium in Arabic at desktop width only.
On `track/research`: types, unit tests (web 71, API 11, shared 47)
and the production build (9,948 files) passed; documentation and code lists only, no browser
check. On `track/contract`: types, unit tests (web 71, API 11, shared 44)
and the production build passed; the migration was only parsed offline (PostgreSQL's own
parser), never applied. On `obada/integration` (now `main`) with the satellite layer: types, unit tests (web 71, API 11,
shared 12), basemap tests (54), local E2E (28/28) and the production build (9,948 files)
passed; the satellite
layer and business icons were checked in the built-in Chromium in Arabic at desktop width only.
On `obada/integration` after wave 1: types, unit tests (web 68, API
11, shared 12), the production build and local desktop/mobile Chromium E2E (28/28) passed.
Phone widths 320, 360
and 390 px and desktop were checked in headless Chromium in Arabic and English. Before wave 1,
basemap and search tests (50) passed and the production build was checked with the new
security headers applied. Earlier, on
`obada/map-overhaul`: basemap tests (49), MapLibre style validation and the map checked in the
built-in Chromium in light and dark, Arabic and English, at 375 px and desktop width; on
`fix/editor-bugs`: printing through print media emulation only. The
refresh workflow has not run on GitHub yet; it needs the repository setting that lets
GitHub Actions create pull requests, which only an admin can change. Real Safari/iPhone,
Firefox and WebKit are unverified, as is the Docker Planetiler fallback. Browser storage is
local and unencrypted.

## Next agent

Read the brief, AGENTS, `docs/PLATFORM_PLAN.md` and the latest linked record. `main`
(`a5e3825`) holds all earlier branches and the Phase 1 contract. Each Phase 2 track branches
from `main`, edits only its own folders (plan section 5) and builds against `@damascus/shared`
and `docs/api/realestate.md`; C and D start on `packages/shared/fixtures/`. Track A is on
`track/research` (merge order A → E → B → C → D in Phase 3); its open points are the specialist
review of legal terms and ministry names and the brief's five contradictions for the team.
Track E is on `track/basemap`; it touched `map-layers.ts`, `map-theme.ts`, `basemap.ts` and two
locale keys in Track C's `apps/web`, so expect small conflicts there in Phase 3. The population
layer has no legend yet (the classes are in `population.meta.json`); the layer pickers of C
and D should show one. Each new drone set adds to the repository's size.
Contract changes go through a small contract pull request; one, `sharesOffered` on the listing,
exists only on a local branch (`contract/listing-shares`) so far. The phone sheet still needs a
check on a real iPhone (Safari, `100svh`, touch drag). Pushes to `main`, deployments, applying
migrations and live SQL need separate owner approval. After any change, validate the map,
drawing tools, the place search and both languages, and record actual results in a new handoff.
