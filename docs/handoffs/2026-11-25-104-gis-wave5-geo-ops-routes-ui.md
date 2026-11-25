# Handoff: 2026-11-25, Wave 5 Agent A — GP-09 CAD Geometry Operations UI & GP-11 Snap-to-Road Corridors UI (record 104)

Branch: `obada/gis-wave5-geo-ops-routes-ui` (off `origin/main` `401a1ec`, code commit `44dd227`). Author/agent: Antigravity (Agent A, parallel with Agent B `apps/web/src/map/importers/**`).

## Changes

- **GP-09 — CAD Geometry Operations & Multi-Select Batch UI (`apps/web/src/components/CadToolsPanel.tsx`, `CadToolsPanel.test.tsx`, `ActionDock.tsx`, `FeatureInspector.tsx`, `WorkspacePanel.tsx`, `MapCanvas.tsx`, `MapWorkspace.tsx`, `workspace.css`):**
  - Added multi-select support across the map (Shift+Click on team features in `MapCanvas`) and feature list checkboxes in `WorkspacePanel`, with a selected-count pill and Clear button in `WorkspacePanel`, `CadToolsPanel`, and a floating `.gis-multiselect-pill` over the map. Multi-selected features highlight together on the canvas without hijacking camera bounds.
  - Built Brandkit v1.0 `CadToolsPanel` (opened from `ActionDock`, `FeatureInspector`, `WorkspacePanel`, or the floating multi-select pill) wiring all headless functions from `apps/web/src/map/geo-ops.ts`:
    - **Split by Line (`splitPolygonByLine`):** Interactive TerraDraw `LineString` cut mode replacing the target polygon with resulting valid parts (preserving layer/properties/style) atomically via `mapApi.replace` (single undo step).
    - **Cut Courtyard Hole (`cutCourtyardHole`):** Interactive TerraDraw `Polygon` inner-ring mode punching a courtyard hole cleanly via undoable `mapApi.saveFeature`.
    - **Merge / Union Polygons (`mergePolygons`):** Multi-select merge of 2+ unlocked polygons atomically via `mapApi.replace` (single undo step).
    - **Clip / Erase (`clipOrErasePolygon`):** Direct Target/Cutter execution (with Swap) when 2 polygons are selected, or interactive map cutter picking when 1 polygon is selected (undoable).
    - **Exact Metric Transform (`transformGeometry` & `batchTransformGeometries`):** `16px` numeric inputs for `ΔX (m East)`, `ΔY (m North)`, `Rotate (° CW)`, `Scale (%)`, optional per-feature centroid pivot for multi-selection, live dashed Brandkit Ridge Blue preview (`gis-cad-preview`) on `MapCanvas`, and undoable single/batch apply.
  - Enforced RBAC (`canEdit`) and `layer.locked` (respecting `canPublish` supervisor bypass) across multi-select checkboxes and all mutating CAD actions.
- **GP-11 — Client-Side `$0` Snap-to-Road Route Picker & Planned Street Corridors (`apps/web/src/components/RoutePickerPanel.tsx`, `RoutePickerPanel.test.tsx`, `ActionDock.tsx`, `WorkspacePanel.tsx`, `MapCanvas.tsx`, `MapWorkspace.tsx`):**
  - Added safe viewport road extraction (`queryViewportRoads()` / `extractViewportRoadsFromMap`) over loaded `openmaptiles:transportation` line layers in `MapCanvas.tsx` (excluding casings/rail and never throwing if a layer is absent), refreshed on panel open, `moveend`, `zoomend`, and manual refresh.
  - Built Brandkit v1.0 `RoutePickerPanel` wiring all headless functions from `apps/web/src/map/road-router.ts` (`buildRoadGraph`, `snapPointToRoadGraph`, `routeAStar`, `routeViaWaypoints`, `buildStreetCorridor`):
    - **A-to-B / Multi-Waypoint Route mode:** Click map to place stops (live snap status, reorder up/down, delete, clear), `respectOneway` toggle, live A* route preview with `m`/`km` distance, matched road name chips, and `isFallbackStraightLine` warning badge.
    - **Planned Street Corridors:** Optional `roadWidthMeters` presets (`0`, `12 m`, `20 m`, `30 m`) and custom `16px` input + `oneway` direction arrows toggle with live corridor area (`m²` & dunums) and map preview, saving `roadWidthMeters`, `oneway`, `corridorAreaSqM`, and `style.direction` into a `routes` or chosen layer.
    - **Pick Basemap Road Segment mode:** Click any basemap road line to inspect (name from `transportation` or nearby `transportation_name`, class, Karney length, one-way), **Adopt & Edit** into an editable `LineString` layer, or **Hide Basemap Road** non-destructively via `BasemapOverride` (`kind: "hide_road"`, `targetLayer: "transportation"`, rendered by `basemap-hide-road-mask` and restorable in Ghost Preview / Basemap Control).
  - Added persistent street corridor rendering in `MapCanvas.tsx` (`gis-corridors-fill`, `gis-corridors-outline`, `gis-corridors-centerline`, and rotated SDF `gis-corridors-arrows`) for saved `LineString`/`MultiLineString` features carrying `roadWidthMeters > 0`, synced across Light and Dark Navy modes.
- **i18n & Brandkit v1.0 compliance (`apps/web/src/i18n/locales/ar.json`, `en.json`):** Added full formal MSA Arabic and English `cad.*` and `routes.*` translation keys; used semantic Brandkit tokens only, `dark:shadow-none`, `16px` inputs, Western digits via `formatGisNumber`/`gisNumberLocale`, and logical RTL CSS.
- **Strict ownership honored:** Only the 12 authorized frontend files plus this handoff pair were touched. `package.json`, `pnpm-lock.yaml`, `apps/web/src/map/importers/**`, `geo-ops.ts`, `road-router.ts`, `helmert.ts`, `packages/**`, `apps/portal/**`, `apps/api/**`, `zoning.ts`, `marota-supplement.ts`, and `public/basemap/**` remain untouched.

## Verification

- `pnpm typecheck`: **passed** (0 errors across all 5 workspace packages).
- `pnpm --filter @damascus/web test`: **302 / 302 passed** across 47 test files (including `CadToolsPanel.test.tsx`: 8/8, `RoutePickerPanel.test.tsx`: 7/7, `locales.test.ts`: 3/3, `geo-ops.test.ts`: 16/16, `road-router.test.ts`: 8/8).
- `pnpm -r --workspace-concurrency=1 --if-present test`: **623 / 623 passed** across 91 test files (`packages/shared`: 101/10, `packages/ui`: 8/2, `apps/api`: 136/16, `apps/portal`: 76/16, `apps/web`: 302/47).
- `pnpm run test:basemap`: **61 / 61 passed**.
- `pnpm --filter @damascus/web build` and `pnpm build`: **passed** (clean production bundles).
- Brandkit token grep (`#1C6B4C|emerald|rose|amber|slate-900` across edited/new UI files): **0 matches**.
- `pnpm run format:handoff && pnpm run test:handoff`: **passed** before push.
- **Not run:** Playwright `pnpm e2e`, live browser interactive map checks, signed-in API/Neon preview verification, or real-device mobile checks.

## Risks and next steps

- **Browser/WebGL verification:** Live interactive visual checks of TerraDraw split/courtyard drawing, Shift+Click multi-select, `openmaptiles:transportation` road graph extraction on real Damascus tiles, and Light/Dark Navy corridor arrow rendering should be verified in a real browser during Wave 5 consolidation.
- **Parallel integration:** Ready to integrate cleanly alongside Agent B's `apps/web/src/map/importers/**` branch with zero overlapping files.
- **No deployment or `main` push performed:** Pushed only feature branch `obada/gis-wave5-geo-ops-routes-ui` to `origin`.
