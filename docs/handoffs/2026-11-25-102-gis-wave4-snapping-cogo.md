# Handoff: 2026-11-25 Wave 4 GP-07 snapping/ortho, GP-08 COGO drafting & vertex editor, and GP-10 attribute table upgrades

Branch: `obada/gis-wave4-snapping-cogo` (off `origin/main` `3326ee1`, code commit `40a0cf2`). Author/agent: Antigravity (Agent A).

## Changes

Implemented Wave 4 deliverables GP-07, GP-08, and GP-10 strictly within the Agent A file ownership boundary (zero overlap with Agent B's `geo-ops`, `road-router`, or `helmert` modules) and fully aligned with GIS Brandkit v1.0 (semantic tokens, `dark:shadow-none`, `16 px` inputs, Western digits via `formatGisNumber`/`gisNumberLocale`, logical RTL utilities, and self-hosted basemap glyphs only).

### GP-07 — Real-Time Snapping Engine, 90°/45° Ortho Guides & Live Per-Edge Measurements

- Created `apps/web/src/map/snapping.ts` and `apps/web/src/map/snapping.test.ts` (6 tests):
  - Pure geometric snapping solver (`findBestSnap`) operating in screen pixels with UTM 37N (`EPSG:32637`) collinear edge interpolation, configurable pixel tolerance (default `12 px`), and strict priority order (`vertex` > `midpoint` > `edge`) across team features (`Point`, `LineString`, `Polygon`, `Multi*`) and viewport `z14+` basemap building footprints (`openmaptiles:building`).
  - `applyOrthoConstraint` constraining segments to 90° or 45° azimuths (compass-aligned or perpendicular/parallel to the previous edge bearing) using Karney WGS84 geodesics (`geodesicDistance` / `geodesicDestination`) and returning `{ snappedLngLat, guideLine, angleDeg, relativeAngleDeg, distanceM }`.
  - `buildLiveEdgeLabels` emitting GeoJSON symbol features for per-edge ellipsoidal lengths (`14.2 m` / `1.25 km`) and true interior vertex angles (`90.0°`, preserving reflex angles regardless of CW/CCW ring winding).
  - `extractActiveDraftAnchor` bridging live TerraDraw snapshots into Ortho constraints.
- Wired into `apps/web/src/map/MapCanvas.tsx`, `apps/web/src/components/ActionDock.tsx`, `apps/web/src/map/MapWorkspace.tsx`, and `apps/web/src/map/workspace.css`:
  - Hooked `terra-draw@1.37.0` native `snapping: { toCustom }` on `TerraDrawPointMode`, `TerraDrawLineStringMode`, and `TerraDrawPolygonMode` via a live ref (supporting Shift-hold temporary Ortho in addition to the toggle).
  - Added Brandkit MapLibre overlay layers with live Light/Dark theme colour sync: snap target ring (`#0E98A3` / `#5CC3CB`), dashed Ortho guide (`#4A7BB7` / `#6A93C7`), live per-edge length & interior angle symbol layers using self-hosted `Noto Sans Bold` / `Noto Sans Regular` glyphs, COGO live preview layers, and a subtle snap/ortho status badge beside the measurement readout.
  - Added compact Snap toggle + settings popover (Vertices, Midpoints, Edges, Basemap buildings, pixel tolerance slider), Ortho `90°`/`45°` toggle, and COGO panel toggle to `ActionDock.tsx`.

### GP-08 — Survey CAD/COGO Numeric Drafting & Vertex Editor

- Created `apps/web/src/map/cogo.ts` and `apps/web/src/map/cogo.test.ts` (7 tests):
  - `stepByDistanceBearing`, `buildTraverse`, `buildExactRectangle` (center/corner anchor + rotation), `buildExactCircle`, `resizePolygonToArea` (proportionally scaling outer ring and holes around the centroid via iterative Karney refinement well within `0.1%`), `measureOrientedDimensions`, `resizePolygonDimensions` (along oriented bounding axes), `formatVertexTable` / `parseVertexTable` across `EPSG:4326`, `EPSG:32637`, `EPSG:22770`, and `EPSG:22780`, plus `extractEditableVertices` / `applyEditedVertices`.
- Created `apps/web/src/components/CogoPanel.tsx` and `apps/web/src/components/CogoPanel.test.tsx` (8 tests covering `CogoPanel` and GP-10 table helpers):
  - Tab 1 (Traverse): start coordinate entry, Map Center & Pick-on-Map coordinate picking, dynamic length+bearing legs, live map preview with Karney metrics, finish as `LineString` or closed `Polygon`.
  - Tab 2 (Exact Shapes): rotated `W × H` m rectangle (center/corner anchor) or `R` m circle with live map preview and one-click creation.
  - Tab 3 (Selected Feature Vertices & Resize): switchable 4-CRS editable vertex table (add/delete/reorder rows) + exact area resize (`m²` / `dunum`) and exact `W × H` resize, saving through the existing `requireRegion` + `mapApi.saveFeature` undoable workflow in `MapWorkspace.tsx`.
  - Added quick COGO toggle buttons in both `ActionDock.tsx` and `WorkspacePanel.tsx`.

### GP-10 — `AttributeTableDrawer` Enhancements

- Updated `apps/web/src/components/AttributeTableDrawer.tsx` and wired `onUpdateFeature={saveFeatureProperties}` from `MapWorkspace.tsx` while preserving all existing search, sort, selection, bulk actions, and CSV export:
  - Toggleable Grouped Area & Dunum Summary Bar (`buildGroupedAreaSummary`) grouping filtered rows by layer or active thematic/schema field with count, total `m²`, and total dunums (`formatGisNumber`).
  - Inline cell editing for feature title and custom schema fields (`text`, `number`, `integer`, `select`, `boolean`, `date`) when `canEdit` and the feature's layer is unlocked (Enter/blur saves via `onUpdateFeature`, Escape cancels).
  - Desktop drag-resizable drawer height handle (`clampDrawerHeight`, clamped between `220 px` and `75vh`).

### Translations

- Added formal MSA Arabic and English keys under `snapping.*`, `cogo.*`, and `layers.table.*` in `apps/web/src/i18n/locales/ar.json` and `apps/web/src/i18n/locales/en.json` with 100% key parity verified by `locales.test.ts`.

## Verification

- `pnpm typecheck`: passed across all 5 workspace packages (`packages/ui`, `packages/shared`, `apps/api`, `apps/portal`, `apps/web`).
- `pnpm --filter @damascus/web test`: passed — 42 test files, 255 tests (including 6 new tests in `snapping.test.ts`, 7 in `cogo.test.ts`, 8 in `CogoPanel.test.tsx`, and `locales.test.ts` key parity).
- `pnpm test`: passed across the full monorepo — 86 test files, 576 tests (`packages/ui`: 8, `packages/shared`: 101, `apps/portal`: 76, `apps/api`: 136, `apps/web`: 255).
- `pnpm run test:basemap`: passed — 61/61 tests.
- `pnpm build` (including `pnpm --filter @damascus/web build`): passed cleanly for all apps.
- `pnpm run format:handoff && pnpm run test:handoff`: run after updating `HANDOFF.md` (verified before push).
- Not run in this session: Playwright E2E (`pnpm e2e`), interactive live-browser pointer/drag verification for TerraDraw snapping / Shift-Ortho / desktop drawer drag-resize, and real-device iOS/Android checks.

## Risks and next steps

- No database migrations, API schema changes, deployment changes, or external dependencies were introduced.
- Desktop pointer-drag resizing of `AttributeTableDrawer`, real-time TerraDraw `toCustom` snapping against `z14+` basemap buildings, Shift-hold Ortho, and COGO map point-picking should be spot-checked interactively in a live browser session (Light + Dark, Arabic RTL + English LTR, desktop + `375 px` mobile) after merging Agent A and Agent B Wave 4 branches.
- Next step: merge `obada/gis-wave4-snapping-cogo` alongside Agent B's Wave 4 spatial-ops/routing/Helmert branch after owner review.
