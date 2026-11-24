# Handoff: 2026-11-24 — GIS Pro Wave 2 (GP-04 Precision Coordinates & Geodesy, GP-05 Basemap Control & Overrides)

Branch: `obada/gis-wave2-precision-overrides` (off `origin/main` `5eb75d6`, code commit `1410403`).
Author/agent: Antigravity.

## Changes

Implements GIS Pro Wave 2 packets `GP-04` and `GP-05` strictly inside `apps/web/src/*` without
modifying `apps/api/**`, `packages/**`, `apps/portal/**`, `apps/web/public/basemap/**`,
`apps/web/src/map/zoning.ts`, `apps/web/src/map/marota-supplement.ts`, or any other protected path.

### GP-04 — Survey-Grade Coordinates, Exact Scale Lock, Metric Grid & Karney Geodesy

- Added `apps/web/src/components/CoordStatusBar.tsx` and `CoordStatusBar.test.tsx`:
  - Compact bottom overlay on `/admin/map` showing live cursor coordinates (falling back to map
    center) formatted with `formatCoord` across all 5 `DisplayCrs` options (`EPSG:4326` DD,
    `WGS84_DMS`, `EPSG:32637` UTM 37N, `EPSG:22780` Syria Levant Stereographic / Marota,
    `EPSG:22770` Syria Lambert), persisted in `localStorage`.
  - One-click formatted coordinate copy and a **Jump-to-Coord** popover powered by `parseCoordInput`
    that validates Damascus/Rif Dimashq bounds via `requireRegion`, flies the map, and drops a
    2.6 s target highlight pulse on `MapCanvas.tsx`.
  - Live `1:N` scale indicator (`scaleRatioAt`) and **Scale Lock** selector (`1:250`–`1:50,000` via
    `zoomForScaleRatio`), releasing cleanly on manual zoom.
  - Toggle button for the **Coordinate Grid** overlay.
- Added `apps/web/src/map/coord-grid.ts` and `coord-grid.test.ts`: generates auto-stepped projected
  metric grids (`EPSG:32637`, `EPSG:22780`, `EPSG:22770`) and WGS84 lat/lng graticules
  (`EPSG:4326`, `WGS84_DMS`), rendered on a dedicated GeoJSON source/layer in `MapCanvas.tsx`
  without mutating basemap sources.
- Raised `MapCanvas.tsx` `maxZoom` from `20` to `22` for CAD/survey precision.
- Upgraded `apps/web/src/map/spatial.ts`, `spatial.test.ts`, `MapCanvas.tsx` (`referenceCard`), and
  `apps/web/src/components/MeasurementSummary.tsx` from spherical `@turf/area`/`@turf/length` to
  Karney WGS84 ellipsoidal geodesy (`geodesicGeometryMetrics` / `geodesicDistance` from
  `@damascus/shared`), reporting m², dunums (`1,000 m²`), hectares, perimeter/length (m/km), and
  distinct vertex count (handling polygon holes and 2-point in-progress sketches cleanly).

### GP-05 — Non-Destructive Basemap Control & Overrides

- Extended `apps/web/src/lib/local-map.ts`, `local-map.test.ts`, `apps/web/src/lib/map-store.ts`,
  `map-store.test.ts`, `apps/web/src/admin/data/gis-layers.ts`, and `gis-layers.test.ts` to load,
  save (`PUT /manage/map/overrides/:id`), and delete (`DELETE /manage/map/overrides/:id?version=N`)
  `BasemapOverride` records with full `!API_MODE` localStorage fallback, optimistic concurrency, and
  supervisor `published` RBAC enforcement.
- Added `apps/web/src/map/basemap-overrides.ts` and `basemap-overrides.test.ts`:
  - Tile-seam building polygon stitcher (`stitchBuildingFootprint`) canceling opposite half-edges
    across 2-tile, 4-tile, and T-junction MVT splits while deduplicating repeated fragments.
  - Non-destructive `openmaptiles:building` exclusion filter composer (`composeHideBuildingsFilter`)
    preserving original basemap filters, plus clear-zone and ghost-preview GeoJSON builders.
- Added `apps/web/src/map/basemap-groups.ts` and `basemap-groups.test.ts`: 10 compact runtime
  basemap layer-group switches (Buildings, Roads, Labels, POIs, Landuse, Water, Boundaries, Terrain,
  Contours, Drone) synced with `map-layers.ts` without touching team, zoning, or override layers.
- Wired `MapCanvas.tsx`, `MapWorkspace.tsx`, `WorkspacePanel.tsx`, and `workspace.css`:
  - Clicking a z14+ `openmaptiles` basemap building opens a clean card offering **Hide Building**
    (`kind: "hide_building"`) or **Adopt & Edit** (stitches footprint, inserts into active or
    auto-selected `buildings` layer with `basemapSourceId`, saves a `replacedByFeatureId` override,
    and opens vertex editing).
  - **Clear Zone** demolition mask tool (`kind: "clear_zone"`) with polygon draw/reshape, optional
    reason, supervisor `published` toggle, and a land-colored mask above basemap buildings (under
    Marota Plan 101 and stepping aside for satellite imagery).
  - **Ghost Preview** toggle rendering hidden/replaced footprints and clear-zone masks as dashed
    translucent outlines with 1-click **Restore**.
- Added full `en.json` and formal MSA `ar.json` translations (100% key parity, zero emojis, logical
  CSS only).

## Verification

All checks ran locally on this branch (`1410403`) after all edits:

- `pnpm typecheck`: passed (0 errors across all workspace packages).
- `pnpm --filter @damascus/web test`: passed (`35/35` files, `209/209` tests, including
  `locales.test.ts`, `CoordStatusBar.test.tsx`, `coord-grid.test.ts`, `basemap-overrides.test.ts`,
  `basemap-groups.test.ts`, `spatial.test.ts`, `gis-layers.test.ts`, `map-store.test.ts`,
  `local-map.test.ts`, `map-layers.test.ts`, `zoning.test.ts`, `marota-supplement.test.ts`).
- `pnpm test`: passed (`72/72` files, `496/496` tests across `packages/ui`, `packages/shared`,
  `apps/portal`, `apps/api`, `apps/web`).
- `pnpm run test:basemap`: passed (`61/61` tests).
- `pnpm build`: passed (both `apps/portal` and `apps/web` production builds succeeded).
- `pnpm run format:handoff` and `pnpm run test:handoff`: run on final handoff commit prior to push.

Not run in this session:

- Live browser Playwright E2E (`pnpm e2e`) and real mobile device checks (headless browser / real
  iPhone/Android not exercised in this environment).
- Live Neon SQL / Cloudflare Worker deploy (explicitly excluded; no database or Cloudflare resource
  was touched).

## Risks and next steps

- No new backend or schema risks: all `/manage/map/overrides/:id` payloads conform strictly to the
  existing `basemapOverrideInputSchema` in `packages/shared/src/map.ts`.
- Note on i18next keys: CRS labels use underscore keys (`coords.crs.EPSG_4326`, etc.) to avoid
  i18next's default `:` namespace separator.
- Next steps:
  1. Run a desktop (`1280 px`) and mobile (`375 px`) AR/EN visual pass on `/admin/map` verifying
     z14+ basemap building picking, tile-seam Adopt & Edit, Clear Zone masking, Ghost Preview
     restore, and CoordStatusBar Jump-to-Coord + Scale Lock + Grid overlay.
  2. Proceed to Wave 2 `GP-06` (or Wave 6 `GP-14` to apply published `gis.basemap_overrides` on `/`).
