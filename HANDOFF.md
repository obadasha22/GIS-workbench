# GIS platform handoff

## Current state — 2026-11-04 (Asia/Damascus)

Branch: `main`. On 2026-11-04 the owner merged PR #13 (up to record 54). Later that day, on the
owner's "push to main", `obada/ux-production` (`e015db7`, records 55–57) was merged into `main`
with record 58. `main` now holds everything below. New work branches from `main`.

Later on 2026-11-04, on the owner's "push everything to main", `main` was fast-forwarded through
`obada/admin-ux` (records 59–60). The team map `/admin/map` now shows the named areas as
read-only dashed outlines, keeps the admin menu beside the map, and draws its tools panel over
the map. Marota City is drawn in `pilot-v1`.

Branch `obada/area-style` (record 61, not pushed) makes the named areas a styled GIS layer on
both maps. Each area has a colour, fill, outline and name toggle set at `/admin/areas`, or its
kind's style. The team map has a "Named areas" layer row with show/hide and opacity. A click
opens a card with the size. Migration 008 is applied on `pilot-v1`. The preview Worker runs
`9c11e28b`, built from it.

The map plan (`docs/plans/ux-map-plan.md`, UX-19 … UX-25) is **live on the pilot preview** since
2026-11-04 (record 57). Migration 007 is applied on Neon `pilot-v1`. The plan's local checks are
in record 56. It adds:

- place search in the search box;
- named areas: migration 007, an API, a back office page `/admin/areas`, and outlines and
  search on the members map;
- price tags in the owner colours;
- a hover card with the cover photo;
- draw to search;
- full screen.

Next:

1. The team draws the other developments at `/admin/areas`.
2. Check the new map signed in, on a desktop and a real iPhone, including Marota City on
   `/admin/map`. Signed-in pages were not checked on the live site.
3. Give Marota City its style at `/admin/areas` and check it on both maps, signed in.
4. Signed in, show one shape to clients and check it on `/` (record 72).
5. Enter real listings.

Pushing to `main`, deploying and live SQL each need the owner's yes.

CI fix: `main` at `cca1187` failed `pnpm typecheck` (a test literal in
`named-area.test.ts`). Branch `p3/g1-fixes-yg2cmy` fixes it (record 62); it needs the owner's yes
to reach `main`.

Named areas are now drawn plain by default, by the owner's choice: the name only, in grey, with
no fill or outline (record 63, same branch, not deployed).

On the owner's "push and merge", `main` was fast-forwarded to `63a0f59`: records 62–66 are in
`main`.

On the owner's "push to main", `main` was fast-forwarded to `906f8c5` (records 67–68); CI passed.
The owner drew a building on the live preview signed in.

Latest record:
[Architectural Zero-Squircle UI & Brandkit v1.0 Live Rollout](docs/handoffs/2026-11-26-110-ui-architectural-brandkit.md).
On branch `obada/ui-architectural-brandkit` (`4ec42ab`, rebased cleanly onto `obada/marota-ground-check` `e5053c4`, ready for owner-approved fast-forward to `SAAE-Syria/GIS` `main`, `obadasha22/GIS-workbench` `main`, and `damascus-gis-preview` deploy). Applies the architectural `0px`/`2px`/`4px` radius hierarchy, opaque solid panels, crisp `border-line-strong` elevation (with `shadow-md dark:shadow-none` on primary modals), and `>= 14px` / `text-base` typography across 72 files in `packages/ui/src`, `apps/portal/src`, and `apps/web/src` (keeping Western digits in `format.ts` and preserving all live FA225 Marota changes). Verified cleanly after rebase with `pnpm typecheck` (5/5), `pnpm -r --workspace-concurrency=1 --if-present test` (692/692 across 104 files), `pnpm run test:basemap` (61/61), `pnpm build`, and `MEDIA_BASE_URL=... pnpm build:preview` (`apps/api/dist/_headers` verified).

Previous record:
[Marota FA225 road visibility](docs/handoffs/2026-11-25-109-marota-fa225-road.md).
The local `obada/marota-ground-check` branch now keeps basemap roads visible beneath imported
Marota parcel outlines. FA225's north-edge track was checked against the compiled basemap and
dated satellite imagery.

Previous Marota record:
[Marota DWG and satellite alignment](docs/handoffs/2026-11-25-108-marota-ground-check.md).

Previous record:
[Consolidated GIS Pro Wave 6 (GP-13 Master Plan Import, Export & Promotion) & Full Live Rollout](docs/handoffs/2026-11-25-107-gis-wave6-complete.md).
On branch `obada/gis-wave6-complete` (linearly consolidating Wave 6 Agent A `GP-13` Part 1 record
106 `e046cd4` + Agent B `GP-13` Part 2 feature-to-parcel/listing promotion `420ff5b` + Boss
`scripts/build-preview.mjs` `_headers` CSP restore fix `8d03ada`; completes all 14 GIS Pro packets
`GP-01`–`GP-14` + Brandkit v1.0 for owner-approved fast-forward to `SAAE-Syria/GIS` `main`,
`obadasha22/GIS-workbench` `main` sync, and `damascus-gis-preview` deploy). Verified locally with
`pnpm typecheck` (5/5), `pnpm -r --workspace-concurrency=1 --if-present test` (689/689 across 103
files), `pnpm run test:basemap` (61/61), `pnpm build`, `MEDIA_BASE_URL=... pnpm build:preview`
(verified `apps/api/dist/_headers` keeps `/` strict without `'wasm-unsafe-eval'` and `/admin/*` with
`'wasm-unsafe-eval'` + Esri + Neon media origin), live Playwright Chromium Light/Dark + `375 px` AR
RTL QA (real `EPSG:22780` DXF import + `PromoteFeatureModal` + `ExportModal`, 0 console/page errors,
0 mobile overflow), and `pnpm run test:handoff`. Live `damascus-gis-preview` deploy + HTTP/CSP smoke
check run immediately after this tip commit; signed-in live `.dwg` WASM run and real iPhone Safari
check remain owed.

Record before:
[Wave 6 Agent A — GP-13 Master Plan Import Wizard, Multi-Format Export & `/admin/*` WASM CSP](docs/handoffs/2026-11-25-106-gis-wave6-master-plan-import-ui.md).
On branch `obada/gis-wave6-master-plan-import-ui` (off `origin/main` `4896ebb`, code commit
`ffe8a47`). Adds `/admin/*`-only `'wasm-unsafe-eval'` CSP in `apps/web/public/_headers` (keeping
`/*` unchanged), sequential chunked `POST /manage/map/import` batch wiring (`<= 450` features and
`< 1.5 MiB` per request with progress callback and store reload across `gis-layers.ts`,
`map-store.ts`, and `!API_MODE` `local-map.ts`), Brandkit v1.0 5-step `MasterPlanImportModal.tsx`
(+ 12 tests, wiring `parseSpatialFile`, `postprocessDocument`, Damascus CRS/Legend outlier preview,
CAD layer checklist with frozen/off defaults and `TEXT`/`MTEXT` parcel-code join, optional
2-pt Helmert / 3-pt Affine GCP alignment with live RMS error, and target Project Folder / chunked
import + viewport fit), and multi-format `ExportModal.tsx` (+ 7 tests, GeoJSON / metric Syrian DXF
/ KML / UTF-8 BOM CSV accessible from `LayerTree.tsx` & `WorkspacePanel.tsx`) with full AR/EN i18n.
Verified locally with `pnpm typecheck` (5/5), `pnpm --filter @damascus/web test` (341/341 across 57
files), `pnpm test` (662/662 across 101 files), `pnpm run test:basemap` (61/61), `pnpm build`, and
`pnpm run test:handoff`. Playwright E2E, live browser `.dwg` WASM run, and real-device checks were
not run.

Earlier record:
[Consolidated GIS Pro Wave 5 (GP-09 CAD Ops UI, GP-11 Snap-to-Road & Corridors UI, GP-12 Importers/Exporters)](docs/handoffs/2026-11-25-105-gis-wave5-consolidated.md).
On branch `obada/gis-wave5-consolidated` (linearly consolidating Agent A `GP-09`/`GP-11` UI record
104 `7030939` + Agent B `GP-12` headless CAD/GIS importers & exporters `e3cc17f` + Boss desktop
panel top-clearance polish; pushed to `SAAE-Syria/GIS` feature branch and synced to
`obadasha22/GIS-workbench` `main` while `SAAE-Syria/GIS` `main` stays at `47f8284`). Adds
`CadToolsPanel` + Shift/checkbox multi-select + undoable split/merge/clip/erase/courtyard/transform,
`RoutePickerPanel` + viewport `openmaptiles:transportation` A* snap-to-road routing & metric street
corridors + `hide_road` adopt/hide, and isolated `apps/web/src/map/importers/**` (lazy DWG worker
via `@mlightcad/libredwg-web`, pure TS DXF, Shapefile, KML/KMZ, GeoJSON, CSV, Damascus post-processor
with Legend outlier filter & `TEXT` parcel-code join, and GeoJSON/DXF/KML/CSV exporters). Verified
locally with `pnpm typecheck` (5/5), `pnpm test` (643/643 across 99 files), `pnpm run test:basemap`
(61/61), `pnpm build`, `pnpm run test:handoff` (9/9), and live Playwright Light/Dark desktop +
`375 px` mobile AR RTL QA (0 console/page errors, 0 mobile overflow).

Record before:
[Wave 5 Agent A — GP-09 CAD Geometry Operations UI & GP-11 Snap-to-Road Corridors UI](docs/handoffs/2026-11-25-104-gis-wave5-geo-ops-routes-ui.md).
On branch `obada/gis-wave5-geo-ops-routes-ui` (off `origin/main` `401a1ec`, code commit `44dd227`).
Wires `geo-ops.ts` into `/admin/map` via Brandkit v1.0 `CadToolsPanel` + Shift+Click / checkbox
multi-select (undoable split-by-line, courtyard hole cut, polygon merge/union, clip/erase, and
single/batch metric ΔX/ΔY/rotate/scale with live map preview, respecting RBAC & `layer.locked`),
and wires `road-router.ts` via `RoutePickerPanel` + `MapCanvas` viewport `openmaptiles:transportation`
extraction (multi-waypoint A* snap-to-road routing with `respectOneway` & fallback badge, planned
street corridor widths + direction arrows, single basemap road adopt/hide via `hide_road` override,
and persistent Light/Dark corridor + arrow rendering). Verified locally with `pnpm typecheck` (5/5),
`pnpm test` (623/623 across 91 files, including `apps/web` 302/47), `pnpm run test:basemap` (61/61),
`pnpm build`, and `pnpm run test:handoff`. Playwright E2E and live device checks not run.

Record before:
[Consolidated GIS Pro Wave 4 (GP-07 Snapping/Ortho, GP-08 COGO, GP-09/11/12 Headless Engines, GP-10 Table)](docs/handoffs/2026-11-25-103-gis-wave4-consolidated.md).
On branch `obada/gis-wave4-consolidated` (linearly consolidating Agent A `GP-07`/`08`/`10` record
102 `8f2ba03` + Agent B `GP-09`/`11`/`12` headless engines `68abf6e`; pushed to `SAAE-Syria/GIS`
feature branch and synced to `obadasha22/GIS-workbench` `main` while `SAAE-Syria/GIS` `main` stays
at `47f8284`). Adds real-time team/basemap snapping, 90°/45° ortho guides, live Karney edge/angle
canvas labels, 3-tab `CogoPanel` (traverse, exact shapes, 4-CRS vertex table & exact resize),
`AttributeTableDrawer` grouped area/dunum summary + inline edit + resize handle, and pure headless
`geo-ops.ts` (`polygon-clipping`), `road-router.ts` (A* + corridors), and `helmert.ts` engines.
Verified locally with `pnpm typecheck` (5/5), `pnpm test` (608/608 across 89 files),
`pnpm run test:basemap` (61/61), `pnpm build`, `pnpm run test:handoff` (9/9), and live Playwright
Light/Dark desktop + `375 px` mobile AR RTL QA (0 console/page errors, 0 mobile overflow).

Record before:
[Wave 4 GP-07 snapping/ortho, GP-08 COGO drafting & vertex editor, and GP-10 attribute table upgrades](docs/handoffs/2026-11-25-102-gis-wave4-snapping-cogo.md).
On branch `obada/gis-wave4-snapping-cogo` (off `origin/main` `3326ee1`, code commit `40a0cf2`).
Adds GP-07 real-time pixel/UTM snapping (`vertex` > `midpoint` > `edge` across team features and
`z14+` basemap buildings), 90°/45° Ortho constraints (toggle + Shift-hold), and live per-edge
ellipsoidal length & interior angle symbol layers wired into TerraDraw `snapping.toCustom`; GP-08
Karney/UTM survey CAD/COGO module and 3-tab Brandkit `CogoPanel` (Traverse, Exact Shapes, and
4-CRS Selected Feature Vertex Editor + Exact Area/Dimension Resize); and GP-10
`AttributeTableDrawer` grouped area/dunum summary bar, inline cell editing, and desktop
drag-resizable height handle. Verified locally with `pnpm typecheck` (5/5), `pnpm test` (576/576
across 86 files, including `apps/web` 255/255 across 42 files), `pnpm run test:basemap` (61/61),
`pnpm build`, and `pnpm run test:handoff`. Playwright E2E and real-device checks not run in this
session.

Record before:
[Consolidated GIS Brandkit v1.0 full UI redesign across packages/ui, apps/portal, and apps/web](docs/handoffs/2026-11-25-101-gis-brandkit-v1-consolidated.md).
On branch `obada/gis-brandkit-v1` (linearly consolidating Brandkit v1.0 foundation record 99
`e756bd4` + Agent A portal redesign record 100 `48e2f22` + Agent B web redesign `e492116` + Boss
visual QA polish `db1562c`; pushed to `SAAE-Syria/GIS` feature branch and synced to
`obadasha22/GIS-workbench` `main` while `SAAE-Syria/GIS` `main` remains at `47f8284`). Replaces
Damascus Green/Gold and Cairo across the entire frontend with Brandkit v1.0 (self-hosted Tajawal
WOFF2, 8 official SVG logos + `<GisLogo />`, Light Mist + Dark Navy surfaces with zero dark
shadows, Summit Navy `#14305E` unified header + Light/Dark toggle on both apps, Style B
square/miter icons + RTL mirroring, Western digits, and `>= 14 px` typography). Verified locally
with `pnpm typecheck` (5/5), `pnpm test` (555/555 across 83 files), `pnpm run test:basemap`
(61/61), `pnpm build`, `pnpm run test:handoff` (9/9), and live Playwright Light/Dark desktop +
`375 px` mobile AR RTL QA (0 console/page errors, 0 mobile overflow).

Record before:
[GIS Brandkit v1.0 Portal UI redesign](docs/handoffs/2026-11-25-100-gis-brandkit-portal.md).
On branch `obada/gis-brandkit-portal` (off `origin/main` `e756bd4`, code commit `85420e9`). Applies
GIS Brandkit v1.0 across `apps/portal/**`: theme boot + Summit Navy header Light/Dark toggle
(`theme.light`/`theme.dark` AR/EN keys), redesigned `LandingPage` with official stacked `<GisLogo>`
(light + on-dark) and Brandkit-coloured Damascus cadastral SVG, semantic danger/warn/ok tokens and
`16 px` sunken inputs across Auth/Account pages, `@damascus/ui` Western-digit `format.ts`
delegation, Brandkit Teal `#037E87` / Ridge Blue `#4A7BB7` map constants (preserving catalog owner
colours), Dark Navy `bg-surface-raised` / `dark:shadow-none` drawers/popups/MapLibre popup chrome,
`>= 14 px` Tajawal typography floor, and `gis-icon-rtl` on all directional icons. Verified locally
with `pnpm typecheck` (5/5), `pnpm --filter @damascus/portal test` (76/76 across 16 files),
`pnpm test` (554/554 across 83 files), `pnpm build`, and `pnpm run test:handoff`. Playwright E2E and
real-device checks not run in this session.

Record before:
[GIS Brandkit v1.0 UI foundation in packages/ui](docs/handoffs/2026-11-25-99-gis-brandkit-v1-foundation.md).
On branch `obada/gis-brandkit-foundation` (off consolidated Wave 3 `733aa62`; synced to
`obadasha22/GIS-workbench` `main` while `SAAE-Syria/GIS` `main` stays at `47f8284`). Bundles
self-hosted Tajawal WOFF2 fonts (replacing Cairo), all 8 official GIS Brandkit v1.0 SVG logos +
`<GisLogo />`, full light & dark navy palettes with brand scales and WCAG AA contrast parity in
`packages/ui`, Style B square/miter icon rules + RTL mirroring, shared `theme.ts` and Western-digit
`format.ts` helpers, Summit Navy `Header`, and updated favicons. Verified locally with
`pnpm typecheck` (5/5), `pnpm test` (549/549 across 81 files), `pnpm run test:basemap` (61/61),
`pnpm build`, and `pnpm run test:handoff`. Ready for Phase 2 parallel UI application across
`apps/portal/**` and `apps/web/**`.

Record before:
[Consolidated GIS Pro Wave 3 (GP-06 Layer Tree/Styles + GP-14 Portal Layers/Overrides)](docs/handoffs/2026-11-25-98-gis-wave3-layers-portal-consolidated.md).
On branch `obada/gis-wave3-layers-portal` (linearly consolidating `GP-06` record 97 `40fedd9` +
`GP-14` portal commit `abdf7cc` cherry-picked from `17b3797`; synced to `obadasha22/GIS-workbench`
`main` while `SAAE-Syria/GIS` `main` remains at `47f8284`). Adds hierarchical Project Folders,
thematic `StyleEditor`, DPR canvas hatches, and inline Named Areas on `/admin/map`, plus published
basemap overrides (`hide_building` + `clear_zone`), styled GIS layers, `ClientLayerPanel`, and
strict `showToClients` card filtering on `/`. Verified locally with `pnpm typecheck` (5/5),
`pnpm test` (545/545 across 80 files), `pnpm run test:basemap` (61/61), `pnpm build`,
`pnpm run test:handoff`, and live Playwright desktop + `375 px` mobile Arabic RTL QA (0 console
errors).

Record before:
[GIS Pro GP-06 — hierarchical layer tree, thematic style editor, canvas hatch patterns, and inline Named Areas](docs/handoffs/2026-11-24-97-gis-wave3-layer-tree-styles.md).
On branch `obada/gis-wave3-layer-tree-styles` (off `origin/main` `47f8284`, code commit `f540fa5`),
wires `/manage/map/groups/:id` CRUD + supervisor-only `published` RBAC and `!API_MODE` localStorage
fallback, adds collapsible Project Folders with zIndex drag/button reordering in `LayerTree.tsx`,
adds `StyleEditor.tsx` with DPR-aware canvas hatch patterns (`hatch-patterns.ts`) and MapLibre
`match`/`case` thematic rules + compact legend (`thematic-style.ts` & `MapCanvas.tsx`), and adds
inline Named Areas quick-toggle, focus, and style/outline editing in `/admin/map`. Verified locally
with `pnpm typecheck` (5/5), `pnpm --filter @damascus/web test` (233/233), `pnpm test` (526/526
across 77 files), `pnpm run test:basemap` (61/61), and `pnpm build`.

Record before:
[Consolidated P1 Security + GIS Pro Wave 2 (GP-04 & GP-05) bridge](docs/handoffs/2026-11-24-96-gis-wave2-p1-security-consolidated.md).
On branch `obada/gis-wave2-p1-security` (linearly consolidating P1 Security record 95 `e2e6c1e` +
Wave 2 GP-04/GP-05 `78f23dc`; synced to `obadasha22/GIS-workbench` `main` and bridged to
`SAAE-Syria/GIS` feature branch; `SAAE-Syria/GIS` `main` remains at `32ffda5` pending owner
approval). Adds survey-grade 5-CRS `CoordStatusBar`, scale lock (`1:250`–`1:50,000`), metric/graticule
grid, `maxZoom: 22`, Karney ellipsoidal geodesy, z14+ basemap building hide/adopt+stitch, Clear Zone
demolition masks, Ghost Preview + 1-click Restore, and 10 runtime basemap layer-group switches on top
of P1 Security. Combined local verification passed: `pnpm typecheck` (5/5), `pnpm test` (504/504
across 73 files), `test:basemap` (61/61), `pnpm build`, `test:handoff` (9/9), and live Playwright
desktop/mobile Arabic RTL QA (0 console errors).

Record before:
[P1 Security — member edge-cache bypass, authenticated private media delivery, and legacy media audit](docs/handoffs/2026-11-24-95-p1-security-private-media.md).
On branch `obada/p1-security-private-media` (off `origin/main` `5eb75d6`, code commit `d6d3ea7`),
removes shared Cloudflare `caches.default` caching and `X-Client-Cache-Control` from all
`access("member")` read routes (emitting `Cache-Control: private, no-store` everywhere and
hardening `edgeCache`), implements authenticated `GET /manage/media/:id/file` with strict
`back_office_read` / owner-scoped RBAC and Bearer-authenticated blob loading in admin
`PhotoGallery` and `ReviewPage`, and adds the read-only dry-run
`apps/api/scripts/audit-private-media.mjs` script. Verified with `pnpm typecheck`, `pnpm test`
(482/482), `pnpm build`, real Docker PostGIS `test:db` (232/232), and `test:handoff`.

Record before:
[GIS Pro foundation, world benchmark, and Admin Dashboard layers & features console v1](docs/handoffs/2026-11-24-94-gis-admin-layers-v1.md).
On branch `obada/gis-admin-layers-v1` (bridged to `SAAE-Syria/GIS` and synced to
`obadasha22/GIS-workbench` `main`; `SAAE-Syria/GIS` `main` remains at `32ffda5` pending owner
approval to apply `013_gis_pro.sql` to Neon `pilot-v1`), unifies and locally verifies `GP-02`
(Record 90), `GP-01`/`GP-03` + RBAC hardening (Records 91–92), the Admin Dashboard `/admin/layers`,
`/admin/layers/:id`, and upgraded `/admin/map` UI (Record 93), and `docs/plans/world-class-gis-benchmark.md`.
Verified locally with `pnpm typecheck`, `pnpm test` (474/474), `pnpm build`, `test:basemap`
(61/61), `test:handoff` (9/9), and live desktop + `375 px` Arabic RTL browser checks (0 console
errors), alongside 230/230 PostGIS DB tests on the locked backend.

Record before:
[Admin Dashboard layers governance console, feature manager, and upgraded team map UX](docs/handoffs/2026-11-24-93-admin-layers-features-ui.md).
On branch `obada/admin-layers-ui` (off `origin/obada/gis-admin-foundation` `57de3a8`, code commit
`94bd01d`), implements the three-part frontend strictly inside `apps/web/src/*`: typed
`/manage/map/*` client (`gis-layers.ts` + `!API_MODE` fallback) and `field-schema.ts` helpers,
dedicated `/admin/layers` and `/admin/layers/:id` governance console with 4-tab
`LayerSettingsDrawer` (metadata/governance, schema builder + auto-infer, symbology/thematic rules,
history/restore), and upgraded `/admin/map` workspace (`?layer=&feature=` deep links, collapsible
layer tree with quick opacity, `SchemaFieldsForm`, dockable bottom `AttributeTableDrawer`, HTTP 409
`ConflictResolverModal`, and team-layer `zIndex`/`minZoom`/`maxZoom`/`colorBy`/outline styling in
`MapCanvas.tsx`). Verified with `pnpm typecheck`, `pnpm test` (68 files / 474 tests, including
187/187 in `apps/web`), and `pnpm build`.

Record before:
[Team map import and history restore RBAC hardening](docs/handoffs/2026-11-24-92-gis-admin-rbac-fix.md).
On branch `obada/gis-admin-foundation` (code commit `b442c54`), closes the two RBAC holes from Main
Boss's audit: `POST /manage/map/import` now checks live `gis.layer_groups`, `gis.layers`, and
`gis.features JOIN gis.layers` before its upsert CTE so non-supervisors cannot overwrite protected
rows or alter `showToClients` fields; `POST /manage/map/history/:id/restore` now guards
`review_status` and `showToClients` on layer restores and validates `layerId` UUIDs on feature
restores. Verified with `pnpm typecheck`, `pnpm test` (464/464), `pnpm build`, and real Docker
PostGIS `test:db` (230/230, including 13/13 in `team-map.db.test.ts`).

Record before:
[Unified GIS Pro & Admin Dashboard backend/contracts foundation](docs/handoffs/2026-11-24-91-gis-admin-foundation.md).
On branch `obada/gis-admin-foundation` (off `origin/main` `195f208`, code commit `88a51aa`),
unifies GP-01, GP-03, and the 6 approved Admin Dashboard Layer/Feature Management schema and API
additions: migration `013_gis_pro.sql` (not applied to Neon), expanded `packages/shared/src/map.ts`
contracts (MultiLineString/MultiPolygon, holes, 10k vertices, styles, `fieldSchema`, metadata,
locks, zoom range, `reviewStatus`, groups, catalog, overrides, batch mutations, `gisHistoryEntrySchema`),
compile-safe `apps/web` `Multi*` narrowing, and scaled/governed `/manage/map/*`, `/map-layers`, and
`/basemap-overrides` routes. Verified on real Docker PostGIS 17/3.5 (228/228 DB tests), 464/464 unit
tests, typecheck, and production builds.

Record before:
[GP-02 survey CRS engine and ellipsoidal geodesy](docs/handoffs/2026-11-24-90-gp02-survey-crs.md).
On `obadasha22/GIS-workbench` `main` (owner-approved direct push), Packet GP-02 adds
`packages/shared/src/crs.ts` and `crs.test.ts` (`proj4@2.23.0`, `geographiclib-geodesic@2.2.0`,
`@types/proj4@2.19.0`) with corrected official Syrian EPSG codes (`EPSG:22780` Levant
Stereographic for Marota Plan 101, `EPSG:22770` Syria Lambert, `EPSG:32637` UTM 37N, `EPSG:4326`
WGS84), Damascus auto-CRS median detector, DMS/projected coord formatter and parser, Karney
WGS84 ellipsoidal COGO/area/hole geodesy, and MapLibre 512 px scale-lock helpers without
touching `map.ts`.

Record before:
[Full project sync and AI handoff kit](docs/handoffs/2026-11-24-88-full-project-sync-and-ai-handoff.md).
Branch `obada/full-handoff-2026-11-24` unifies all local workstreams cleanly on top of
`origin/main` (`a782d17`, records 81–85): deployed Marota Plan 101 alignment (`15ffcda`,
`7bc0e3c`, records 86–87), P0.5 guarded local PostGIS harness
([2026-11-17-p05-local-db-harness.md](docs/handoffs/2026-11-17-p05-local-db-harness.md)),
verified `pilot-v1` demo cleanup
([2026-11-17-pilot-demo-cleanup.md](docs/handoffs/2026-11-17-pilot-demo-cleanup.md)), compact
10-value map pin rows and 30 s focus throttle
([2026-11-05-78-map-pins-rows.md](docs/handoffs/2026-11-05-78-map-pins-rows.md)), GIS Pro
14-packet plan (`docs/plans/gis-pro-plan.md` + `GP-01..03.md`), and the complete AI onboarding
folder (`docs/ai-handoff/00-START-HERE.md`, Marota ESRI precision scripts/verification, and
MoLAE 24-slide pitch deck + research A–F). `main` is untouched pending explicit owner approval.

Record before:
[Marota alignment deployed to the GIS preview](docs/handoffs/2026-11-23-87-marota-alignment-preview.md).
The preview runs `15ffcda` (Worker version `8d68c1de`), with the Marota registration and overlap
fix from [record 86](docs/handoffs/2026-11-23-86-marota-reference-match.md). Its prior version
already contained the third island from [record 85](docs/handoffs/2026-11-23-85-zoning-island-b143.md).

Record before:
[Parks: private gardens only in extracted islands, one green](docs/handoffs/2026-11-23-84-zoning-parks-fix.md).
On 2026-11-23 record 83 was shipped (`main` `ccfbab0`, preview version `bfc39fe5`). After the
owner's look on the live preview, private gardens are kept only inside the extracted islands,
slivers are dropped, and every public park is one green. Branch `Sheikh`; not deployed.

Record before:
[Parks and gardens of zoning plan 101 on the team map](docs/handoffs/2026-11-23-83-zoning-parks.md).
On 2026-11-23 the plan's green spaces were added to the zoning data as a `park` level, with
their own "Parks and gardens" switch and card on the team map.

Record before:
[Zoning plan over the basemap's buildings, and preview deploys](docs/handoffs/2026-11-23-82-zoning-clear-zone.md).
On 2026-11-23 the preview was deployed twice on the owner's yes: `4124b78` (record 81, version
`1576b9cf`), then the fix `3752ec5` (version `0c945b72`). The zoning plan now draws above the
basemap's roads and buildings, over a clear zone that hides old shapes inside each island (it
steps aside when the satellite is on). Next: green spaces as their own level, and the next island.

Record before:
[Zoning plan 101 on the team map, and an Esri satellite switch](docs/handoffs/2026-11-22-81-zoning-plan.md).
On 2026-11-22, on the owner's "push to Sheikh, then integrate to main", `main` was fast-forwarded
to the branch `Sheikh`. The team map shows a read-only, staff-only zoning plan layer (plan 101,
two islands, a **draft** for the architect's review) with a card per plot and building, and a
satellite switch with Esri imagery under `/admin` only. Not deployed; Esri's licence is still
open (brief section 6). The method for future CAD files is `docs/zoning/RULEBOOK.md`.

Record before:
[Removable demo data with Damascus photos on the pilot](docs/handoffs/2026-11-06-80-demo-data.md).
On 2026-11-06, on the owner's "Live pilot" choice, `pilot-v1` holds demo data: 37 listings,
parcels, a project, `demo-*` users, areas, a team layer, a package, and 82 photos of Damascus and
Syria. Ids start with `00000000-0000-4000-8000-`. The tooling is in `scripts/demo/`. **Remove
the demo before real listings are entered** (`scripts/demo/README.md`; live SQL needs the owner's
yes). The preview Worker still runs `72bbdeb3` (record 78).

Record before:
[Simpler sign-in and invitations, live on the preview](docs/handoffs/2026-11-05-79-access-preview-live.md).
On the owner's "Yes, apply and deploy", migration 012 is applied on `pilot-v1` and the preview
Worker runs `72bbdeb3`, built from `8907382` (record 78). Next: create a client invitation, open
it signed out on a phone, join, and try "New link"; send one request.

Record before:
[Simpler, stronger sign-in and invitations](docs/handoffs/2026-11-05-78-access-simple.md).
Branch `obada/access-simple`, on top of records 75–77, not pushed. The invitation link is the
key: there is no email match, and a lost or lapsed link gets a "New link". Making someone an
admin needs a second, different admin; other roles work at once. Request access is one screen,
and a rejected person can ask again. It needs migration 012 on `pilot-v1` (the owner's yes)
before any deploy. Next: apply 012, deploy the preview, and walk an invitation and a request
signed in.

Record before:
[Photos and the simpler back office, live on the preview](docs/handoffs/2026-11-05-77-photos-preview-live.md).
On the owner's "Yes, deploy preview", the preview Worker runs `5d3e9fa8`, built from `c6e9750`
(records 75–76). No migration. Not in `main`. Next: sign in, upload a real photo, check the
thumbnail and the cache header.

Record before:
[Small photo copies and a year-long cache](docs/handoffs/2026-11-05-76-photo-small-copies.md).
Each photo now also gets a 480 px copy of about 25 KB, which lists, cards and the map load. Public
files are cached for a year. Same branch, not pushed, not deployed, no migration.

Record before:
[Photos that work, and a simpler back office](docs/handoffs/2026-11-05-75-admin-photos-simpler.md).
On branch `obada/admin-simple` (not pushed, not deployed, no migration):

- The back office photo links and reordering called API routes that did not exist; fixed.
- New listings take photos before the first save, and parcels have photos.
- The listings list has covers, search and a category filter.
- The menu is grouped, and home is a work page.
- Each person can pin or hide pages and choose home sections.

Next: deploy to the preview (owner's yes) and upload a real photo signed in.

Previous record:
[Client access packages, live and in main](docs/handoffs/2026-11-05-74-client-access-live.md).
On the owner's "Yes, all three": migration 011 is applied on `pilot-v1`, the preview Worker
runs `388abc2e`, built from `01d5ee9`, and `main` holds records 73–74. Next: as the admin,
build a package at `/admin/access`, give it to a test client and check `/` as that client.

Record 73:
[Client access packages](docs/handoffs/2026-11-05-73-client-access.md). Branch
`obada/client-access`, not pushed. Admins and supervisors build access packages (property
types, deal types, team layers, prices, contact), give each client one with a personal tweak
and an end date, on approval or on the users page. The API enforces them. Migration 011 is
**not** applied: apply it on `pilot-v1` before deploying this Worker, or every signed-in
request fails.

Record 72:
[Show one shape on the clients' map, live and in main](docs/handoffs/2026-11-04-72-shape-publish-live.md).
On the owner's "Yes, all three": migration 010 is applied on `pilot-v1`, the preview Worker
runs `661fbaf4`, built from `be12eb7`, and `main` holds records 71–72.

Record 71:
[Show one shape on the clients' map](docs/handoffs/2026-11-04-71-shape-publish.md).
On `obada/shape-publish`: the shape form has a "Show on the clients' map" checkbox, a
supervisor's or admin's call, so one shape can be shown without its whole layer.

Record 70:
[SAAE map styling live on the pilot preview and in main](docs/handoffs/2026-11-04-70-saae-map-live.md).
On the owner's "Deploy and push": the preview Worker runs `55ac7f6b`, built from `cca603b`, and
`main` holds records 69–70.

Record 69:
[Team buildings drawn like the map's own, SAAE first in the credits](docs/handoffs/2026-11-04-69-saae-map.md).
On `obada/saae-map`: team buildings use the basemap's building style
on both maps; "© SAAE" leads the credits, which fold into the "i" button; cards no longer show
"Source: OpenStreetMap". The licensed credits stay, as the licences require.

Record 68:
[Shared layers live on the pilot preview](docs/handoffs/2026-11-04-68-shared-layers-live.md).
On the owner's yes, migration 009 is applied on `pilot-v1` and the preview Worker runs
`5c53b15b`, built from `e51eaee`.

Record 67:
[Shared team-map layers with buildings and areas](docs/handoffs/2026-11-04-67-shared-layers.md).
On `obada/shared-layers`: the `/admin/map` layers are shared on the server for the whole team. A
layer is General, Buildings (floors and use, a 3D block) or Areas. A supervisor can show a layer
on the clients' map; members see names, sizes, floors and use only.

Record 66:
[Named-area display and refresh deployed to SAAE preview](docs/handoffs/2026-11-04-66-area-display-deployed.md).
The owner approved deploying records 64–65 to the SAAE preview. Worker version
`dcdb64d9-913f-4f07-808a-cfd6cf73b0c6` serves `7bef447`, tagged `git-7bef447`, at
`https://damascus-gis-preview.saae-syria.workers.dev`. Both served entry bundles match the
local preview build. No main push or live SQL was performed.

Record 65:
[Refresh saved named-area styles on the client map](docs/handoffs/2026-11-04-65-area-style-refresh.md).
On `codex/named-area-display`, the client map now refreshes named areas when it regains focus
or becomes visible. The API's area response bypasses browser/edge caches; concurrent client
reads are still shared. The preview distribution is built locally, awaiting deployment approval.

Record 64:
[Admin choice of named-area display](docs/handoffs/2026-11-04-64-area-display-choice.md).
On `codex/named-area-display`, `/admin/areas` now offers an explicit "Name only" or
"Boundary and name" choice per area, using the existing saved style on both maps. No migration
or deployment is needed for the data model; this branch has not been pushed or deployed.

Record 63:
[Named areas drawn plain](docs/handoffs/2026-11-04-63-plain-named-areas.md).
Record 62:
[CI fix for the named area style test](docs/handoffs/2026-11-04-62-ci-typecheck-fix.md).
Record 61:
[Named areas as a styled GIS layer](docs/handoffs/2026-11-04-61-area-styles.md).
Record 60:
[The team map fixes in main](docs/handoffs/2026-11-04-60-team-map-main.md).
Record 59:
[Named areas on the team map](docs/handoffs/2026-11-04-59-team-map-areas.md).
Record 58:
[The map plan merged into main](docs/handoffs/2026-11-04-58-ux-map-main.md).
Record 57:
[The map plan is live on the pilot preview](docs/handoffs/2026-11-04-57-ux-map-live.md).
Record 56:
[Map plan UX-19 … UX-25](docs/handoffs/2026-11-04-56-ux-map.md).
Record 55:
[The UX production work is live on the pilot preview](docs/handoffs/2026-11-04-55-ux-live-preview.md).

## UX production live — 2026-11-04 (historical, record 55)

Branch: `obada/ux-production` (from `p3/g1-fixes-qg85x2`), pushed; `main` untouched.
The UX production plan is done: UX-1 … UX-17, built by Freebuff (record 53) and reviewed and
fixed by Claude Code (record 54). It is **live on the pilot preview** since 2026-11-04:
migration 006 is applied to Neon `pilot-v1` and the preview Worker runs version `b02a873b`
(record 55). UX-13 (Turnstile) works once the owner sets `TURNSTILE_SECRET` and
`VITE_TURNSTILE_SITE_KEY`; UX-16 (backup) once the GitHub secrets exist. UX-18 stays the
owner's list.

Record 54:
[Review of the UX production packets: fixes and UX-17](docs/handoffs/2026-11-04-54-ux-review.md).
Record 53:
[UX production packets on `obada/ux-production`](docs/handoffs/2026-11-04-53-ux-production.md).

## Pilot preview state — 2026-11-03 (historical, record 52)

Branch: `p3/g1-fixes-qg85x2`. Two agents built V4-7 from V4-6 (`d5569f1`) in parallel. On
2026-11-03 the owner chose Codex's version: merge `32ed5d1` takes `continuation/v4-readiness`
(`0138e1c`) file for file, replacing the Claude Code V4-7 (`fe44d2f`, `93120eb`). `main` is
still at `f56010f` and holds none of v4.

- V4-1 … V4-7 are done and tested locally. V4-8 is live as a preview since 2026-11-03:
  https://damascus-gis-preview.saae-syria.workers.dev on the SAAE Cloudflare account, Neon
  branch `pilot-v1` (migrated, geography loaded), media in Neon Object Storage (R2 is not
  enabled), the owner `obadasha33@gmail.com` is the admin. No email codes: new accounts stay
  pending until an admin approves them (owner's decision). Details in record 52.
- Open: a second account's sign-up end to end, Gate GD (the design boards are not compared
  yet), real iPhone, Android and GPS, custom SMTP, Gate G2 and pilot acceptance. V4-9 waits for
  the pilot and the owner's yes.
- Two records carry the number 49: `2026-11-01-49-v4-7-categories.md` (the replaced Claude
  Code V4-7) and `2026-11-02-49-v4-7-and-pilot-preparation.md` (Codex, adopted). Codex's
  record 49 names its branch `codex/v4-completion`; it reached GitHub as
  `continuation/v4-readiness`. Records are immutable, so the corrections live here and in
  record 51.

Record 52:
[Live pilot preview on the SAAE account; sign-in fixed, admin approval](docs/handoffs/2026-11-03-52-live-pilot-preview.md).
Earlier:
[Adopt Codex's V4-7; storage guard in the clients' app](docs/handoffs/2026-11-03-51-adopt-codex-v4-7.md),
[Real PostGIS verification and readiness fixes](docs/handoffs/2026-11-02-50-readiness-review.md),
[V4-7 and V4-8 pilot preparation](docs/handoffs/2026-11-02-49-v4-7-and-pilot-preparation.md),
[V4-7, replaced: category manager and team settings](docs/handoffs/2026-11-01-49-v4-7-categories.md),
[V4-6: listing form v4 and the agent's land](docs/handoffs/2026-11-01-48-v4-6-agent-land.md).

## Readiness review — 2026-11-02 (historical, record 50)

Branch: `continuation/v4-readiness`, based on `aab2a1f` (completed local V4-7).
Author/agent: Codex. Code commits `4faeb6c` (auth/database) and `b9f8560` (catalog recovery).
Nothing pushed, merged to main, deployed or applied to a live database in this continuation.

- Real Docker PostgreSQL 17.5 / PostGIS 3.5 now passes 177 tests, including edit/reorder races
  in both orders and independent-list progress. This closes the old PGlite-only evidence gap.
- Auth forwarding now bounds input and upstream wait and returns private, consistent errors.
  The local workerd runtime verified success, rewritten cookies, redirect, failure, timeout,
  body limit and routing/headers using a local stub, not live Neon.
- Catalog writes remain successful if the follow-up read fails; a localized warning replaces
  false failure feedback. Network/malformed service failures use the existing availability error.
- Unit tests 348, types, app/unified builds, basemap 61 and handoff 9 pass. Existing 44 browser
  cases passed; the new two recovery cases passed after correcting test fault injection.
  The complete updated category/settings spec is also checked in this delivery.
- Located the design reference at
  [GIS redesign: map, filters, categories](https://claude.ai/artifact/HqGRDfVEtH3b1nBc71UBFd),
  but its contents timed out. Gate GD remains unverified; do not substitute implementation shots.
- Still pending: actual design comparison, owner-authorized preview/resources/migrations,
  live Neon Auth/R2, real iPhone/Android/GPS, Gate G2 and pilot acceptance. No V4-9 cleanup.
- Local Docker uses loopback port 55432 because Windows reserves the default 54329. The
  helper accepts `GIS_TEST_DB_PORT` and refuses an unexpected image/port before any reset.

## Prior continuation summary (historical, record 49)

### State recorded before this readiness review

Branch: `codex/v4-completion`, based on `p3/g1-fixes-qg85x2` at `d5569f1` (V4-6).
Author/agent: Codex. Work is local; nothing pushed, merged or deployed in this session.
The owner's original dirty checkout was preserved; this work uses a separate clone.

- V4-1–V4-6 are on the source branch; `main` at `f56010f` contains Phase 3, not those packets.
- V4-7 is implemented: categories, bilingual editing, preview, history, safe atomic ordering,
  read-only staff access and admin-only team contact. Client filters now include dynamic
  subtypes. The new contract is in `110c883`; the implementation follows it on this branch.
- V4-8 preparation is complete: the v4 pilot runbook and real-opportunity data guide are in
  place. No real opportunities, invitations, live migrations or owner infrastructure changed.
- Gate GD/design boards, real devices and live Neon Auth/R2 remain unverified. Gate G2 and
  the pilot need the owner's acceptance of that evidence and the live/device checks.
- V4-9 cleanup remains deferred until after pilot acceptance and explicit owner approval.
  Hidden features and their tables were preserved; no destructive migration was applied.
- Actual checks: 340 unit tests, types, builds, 174 PGlite/PostGIS database tests, 44 E2E,
  61 basemap tests and 9 handoff tests. The final category spec (including keyboard and drag)
  also passes all six desktop/mobile cases. Docker PostGIS and real-device checks did not run.

## Earlier summary (historical, through V4-6)

Date: 2026-11-01 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `p3/g1-fixes-qg85x2`, which carries the whole Phase 3 chain on top of `main`
(`242587c` step 1, then P3-2 … P3-8 and the G1 review fixes `b5eff00`). Only
`p3/contract-access` (`242587c`, pull request #11) was on GitHub before; the branch names
`p3/4-api-access` … `p3/8-pilot` in record 39 were local only.

Phase 3 is at Gate G1:

- P3-2: Removed satellite, hybrid, and population layers.
- P3-3: Applied new platform names, noindex metadata, and icons.
- P3-4: Implemented access routes, member edge cache, emailVerified checks, and database tests.
- P3-5: Back office connected to API, users/invitations/requests screens, GPS Corner Tracker.
- P3-6: Members' portal on API, landing page, auth flows, smart search chips.
- P3-7: One Worker architecture for / and /admin, unified distribution, SPA fallback, staff map at /admin/map.
- P3-8: Closed pilot runbook (`docs/PILOT.md`), admin bootstrap script (`apps/api/scripts/bootstrap-admin.sql`).
- G1-F (record 42): the open G1 tests (auth proxy redirects, token renewal in both apps, a
  clients' app E2E spec), the back office header string, and a local dry run of
  `docs/PILOT.md` with its fixes. Gate G1 now waits only for the owner's merge of #12 and go.
- G1 fixes: Neon Auth SDK sign-in through the same-origin `/api/auth` proxy, the
  `allowBuilds` pin for `core-js@3.51.0`. Checked on 2026-11-01: types, 292 unit tests, build,
  `build:preview`, basemap, handoff, 149 database tests on local PostGIS, 28 E2E tests.
- V4-1 (record 43, on `p3/g1-fixes-qg85x2`, not in `main`): the v4 data model. Listings carry
  the offer (direct, auction or tender with a deadline), terms, investment form and years,
  availability and the owner kind and party; `partnership` deals; parcels drawn by agents;
  the team's contact numbers in `realestate.settings`; `GET /listings/shapes`. Migration
  `004_v4_model.sql` is tested on local PostGIS only, not applied to Neon. Favourites, saved
  searches, notifications, inquiries, ID checks and owner names answer 404.
- V4-2 (record 44, same branch): the code lists in `realestate.catalog_items` (migration
  `005_catalog.sql`, local PostGIS only), `GET /catalog` and the `/manage/catalog` routes;
  both apps read the catalog from the API after sign-in.
- V4-3 (record 45, same branch): `packages/ui` with the green-and-gold tokens, self-hosted
  Cairo and shared components; both apps on the new palette; the name «GIS» and its icon.
  Gate GD (comparing with the boards) is still open.
- V4-4 (record 46, same branch): the client map: owner-coloured parcel outlines, owner,
  offer method and deadline filters with counts, the results sheet on phones, the view in
  the URL.
- V4-5 (record 47, same branch): the opportunity page: gallery and viewer, deadline box,
  owner line, logged call and WhatsApp, terms, nearby places, the media address in the
  build.
- V4-6 (record 48, same branch): every v4 field in the listing form; the agent's four-step
  flow (choose or draw the land, offer, photos and authority document, send); agents limited
  to published or their own outlines; `authority_missing` without a document; the review
  card shows the outline and the document. Next: V4-7.

Plan v4 (2026-11-01) is the reference from here on: [docs/PLATFORM_PLAN.md](docs/PLATFORM_PLAN.md)
(state-owned land on the map for invited clients and investors, licensed agents, a curated
catalog edited in the back office, green-and-gold redesign; favourites, notifications, ID
checks and the price index removed; the name is «GIS» until chosen). The plan for the
implementing AI is [docs/plans/v4-plan.md](docs/plans/v4-plan.md) (G1 close-out, packets
V4-1 … V4-9). It supersedes [docs/plans/completion-plan.md](docs/plans/completion-plan.md),
which replaced [docs/plans/phase-3-plan.md](docs/plans/phase-3-plan.md).

`main` is at `f56010f` since 2026-11-01: plan v4 and the G1 close-out (records 41 and 42,
pull request #12), fast-forwarded at the owner's yes. Before that it was at `4bc00e6`: plan v3
(record 37), pushed on 2026-10-29 at the owner's request. The
owner revised the plan that day: a closed platform (staff, plus agents and members by
invitation or approval), new names (أطلس دمشق العقاري / Damascus Property Atlas, back office
Atlas Console), six roles, no satellite or hybrid view, no population layer, and Phase 3 as
eight steps. Plan v3 is the reference from here on. Before it, `15bb5a6` added the listing
page's duplicate key fix and the compact map credits on small maps (record 36). Pull request #10 (`release/platform-v1`, the five Phase 2 tracks in the plan's
order, A → E → B → C → D) was merged on 2026-10-29 at the owner's request, after pull request #8
(`contract/listing-shares`, `sharesOffered`). The merge needed one code fix: the portal's sample
search cards now carry `sharesOffered`. The apps still run on the sample data; wiring them to
the API is the rest of Phase 3.

`main` also holds pull request #9 (`contract/b5-gaps`: upload rules, two media routes, Web Push
deferred, `interpreted` without defaults) and pull request #7 (`track/contract`, the Phase 1
contract).

Before the contract, `main` `27ec65a` (pull requests #5 and #6, merged 2026-10-27) took everything that
was on `obada/integration`: `feat/place-search`, `feat/overture-places`,
`obada/map-overhaul`, `obada/fix-undo-seed`, `fix/editor-bugs`, the reviewed DeepSeek wave 1
and `obada/satellite-imagery`. Where the state below says a feature is "on" one of those
branches, it is now in `main`.

Records up to V4-6:
[V4-6: listing form v4 and the agent's land](docs/handoffs/2026-11-01-48-v4-6-agent-land.md),
[V4-5: opportunity page](docs/handoffs/2026-11-01-47-v4-5-opportunity.md),
[V4-1: offers, owners, availability, outlines, team contact; removed routes hidden](docs/handoffs/2026-11-01-43-v4-1-model.md),
[G1-F: auth tests, clients' app E2E, header string, pilot dry run](docs/handoffs/2026-11-01-42-g1-close-out.md),
[Plan v4: government land on the map, catalog in the database, redesign](docs/handoffs/2026-11-01-41-plan-v4.md),
[Gate G1 review fixes and the completion plan for Phases 4 and 5](docs/handoffs/2026-11-01-40-g1-fixes-completion-plan.md),
[Phase 3 completion: packets P3-2 through P3-8 to Gate G1](docs/handoffs/2026-10-30-39-phase-3-completion.md),
[Phase 3 step 1: six roles, account status and access contract](docs/handoffs/2026-10-30-38-p3-contract-access.md).
Plan v3:

[Plan v3: closed platform, names, roles, no satellite or population](docs/handoffs/2026-10-29-37-plan-v3.md).
Phase 2 records:
[Listing page key and compact map credits on small maps](docs/handoffs/2026-10-29-36-listing-key-credits.md),
[Phase 2 in main: release/platform-v1 merged after listing shares](docs/handoffs/2026-10-29-35-platform-v1-in-main.md),
[Release branch: the five Phase 2 tracks merged](docs/handoffs/2026-10-29-34-release-platform-v1.md),
[Contract change: a listing may offer shares of a parcel](docs/handoffs/2026-10-29-29-contract-listing-shares.md),
[Track D (portal): first light version](docs/handoffs/2026-10-29-33-portal-first-version.md),
[Track C (back office): first light version](docs/handoffs/2026-10-29-32-backoffice-first-version.md),
[Contract change: uploads, media routes, Web Push deferred, interpreted filters](docs/handoffs/2026-10-29-31-contract-b5-gaps.md),
[Track B (API): R2 uploads, daily job, edge cache, smart search](docs/handoffs/2026-10-29-30-api-storage-cron-cache-smart-search.md),
[Track B (API): signed-in and back-office routes](docs/handoffs/2026-10-29-28-api-signed-in-and-back-office.md),
[Track B (API): foundation and public search routes](docs/handoffs/2026-10-28-27-api-public-routes.md),
[Track E: hybrid satellite view, Douma drone imagery, WorldPop density](docs/handoffs/2026-10-28-26-basemap.md) and
[Track A: catalog v2, standards mapping, market study, wireframes, brief draft](docs/handoffs/2026-10-28-25-research.md).
Previous:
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
  `docs/research/project-brief-update.md`. The phased plan is
  `docs/PLATFORM_PLAN.md` (plan v2): Phase 1 is the shared contract, then independent tracks
  (A research, B API, C back office, D portal, E basemap), now merged in
  `release/platform-v1`.
- Track A (research): catalog v2 in `packages/shared/src/catalog/` mapped to LADM, LBCS and
  RESO, the market study, the portal wireframes and the brief draft in `docs/research/`. Open:
  a specialist review of the legal terms and ministry names, the brief's five contradictions,
  and talks with local councils about drone sets and zoning plans.
- Track E (basemap): the satellite switch is always hybrid (thin light roads, white names on a
  dark halo, `style.metadata["gis:hybrid"]` applied by `map-theme.ts`); the Douma Local
  Council drone pilot from OpenAerialMap (2.9 cm, CC BY 4.0) shows from z16 to z21
  (`drone.pmtiles`, `pnpm build:drone`, `scripts/basemap/drone.md` to add a council set); a
  "Population density (2020 estimate)" switch shows WorldPop 2020 in six classes
  (`population.pmtiles`, `pnpm build:population`). No zoning plan has been shared
  (`scripts/basemap/zoning.md`). `scripts/basemap/file-budget.test.mjs` keeps the served files
  under the Worker's 20,000.
- Track B (API): `/api/v1` with access levels, `GET /me`, the public routes (search with facet
  counts, pins, listing, project and parcel pages, one SQL statement each), the signed-in
  routes (profile, favourites, saved searches, notifications, inquiries, logged contact reveal,
  ID check) and every `/manage` route of `docs/api/realestate.md`. Every back-office write is
  one statement that also stores its `history` snapshot. Uploads go to two R2 buckets; a daily
  Cron Trigger expires listings and ID approvals and sends notices; public answers keep a Cache
  API copy; `q` is read into filters by Workers AI with a text fallback. Local PostGIS for tests
  (`pnpm -C apps/api db:up`, Docker); nothing applied to Neon, no bucket created, nothing
  deployed. Open contract gaps are in record 30; after pull request #8, the API adds
  `shares_offered`.
- Track C (back office): `/admin` in `apps/web`, pages by role (agent: listings; observer and
  editor: parcels too, owners only from editor up; supervisor and admin: the review queue too,
  on `p3/contract-access`) with a development-only role switcher.
  Parcel editor over the satellite view (draw, reshape, area, legal class, source, overlap
  warning), owners and shares of 2400, listing editor (required fields only, SYP or USD, photos
  shrunk to WebP), the review queue (approve, or return with a note; versions and status
  changes). It runs the `/manage` rules on `packages/shared/fixtures/` through
  `src/admin/data/store.ts`, which Phase 3 swaps for the API, and keeps changes in the browser.
- Track D (portal): `apps/portal`, served at `/`, Arabic RTL first and English. A
  search page (deal tabs, filters with counts, text box, sort, pages; three panes on wide
  screens, one column with a map button and a filter sheet on phones), a results map (the back
  office's self-hosted basemap, clustered price pills, list ↔ map hover, mini card) and a
  listing page (facts, legal facts, location map with the parcel outline or a 300 m circle,
  contact box without the phone until sign-in, share link). It reads
  `packages/shared/fixtures/` through `src/data/` (`portalData`), which Phase 3 swaps for the
  API, and keeps the contract's request budget.
- Phase 1 contract (in `main`): Zod schemas in `packages/shared/src/realestate/`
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

See the latest records. On `p3/8-pilot` (Gate G1): types (0 errors across 4 packages), workspace unit tests (shared 53, api 87, portal 19, web 123 -> total 282 passed), basemap tests (61 passed), handoff tests (9 passed), and production preview build (`pnpm build:preview`) passed. On `release/platform-v1`: types, unit tests (shared 49, portal 16, API 70,
web 108), basemap tests (62) and the production build (web 11,489 files, portal 9) passed; the
API's database tests were not run there (Docker was off). Each track was
checked on its own branch (records 25–33); the owner then tried the portal, the back office,
the basemap layers, the API tests and the research documents by hand on 2026-10-29 from a
written test list, all passing. E2E, real phones, Neon, R2, Workers AI and deployment were not
run. On `track/contract`: types, unit tests (web 71, API 11, shared 44)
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

Gate G1 is reached: Phase 3 work packets P3-2 through P3-8 are completed and verified on branch `p3/8-pilot`.
The closed pilot runbook is documented in `docs/PILOT.md` and the administrator bootstrap script is provided in `apps/api/scripts/bootstrap-admin.sql`.
Owner approval and review of Gate G1 is required before staging deployment.
Upon owner sign-off:

1. Follow `docs/PILOT.md` to stage the preview deployment and bootstrap the administrator.
2. Proceed to Phase 4 (P4-1 favourites, saved searches, push notifications; P4-2 ID verification and owner names).
   Pushes to `main`, production deployments, and live database migrations require explicit owner approval.
