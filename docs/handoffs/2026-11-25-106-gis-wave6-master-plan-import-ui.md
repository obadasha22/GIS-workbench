# Handoff: 2026-11-25, Wave 6 Agent A — GP-13 Master Plan Import Wizard, Multi-Format Export & `/admin/*` WASM CSP (record 106)

Branch: `obada/gis-wave6-master-plan-import-ui` (off `origin/main` `4896ebb`, code commit `ffe8a47`). Author/agent: Antigravity (Agent A, on behalf of Obada Shabanieh).

## Changes

- **`/admin/*` WASM CSP (`apps/web/public/_headers`):** Added `'wasm-unsafe-eval'` strictly to the `/admin/*` `script-src` directive (`script-src 'self' 'wasm-unsafe-eval'`) so Chromium and Safari can instantiate the bundled same-origin `libredwg-web.wasm` inside the lazy DWG Web Worker, while keeping the top-level `/*` CSP (serving `/` portal) unchanged without `'wasm-unsafe-eval'`.
- **Chunked Batch Import Wiring (`apps/web/src/lib/local-map.ts`, `apps/web/src/lib/map-store.ts`, `apps/web/src/admin/data/gis-layers.ts`):**
  - Added `chunkImportBatch(...)` splitting large feature sets into sequential `POST /manage/map/import` payloads of up to `450` features and strictly `< 1.5 MiB` (`1,450,000` UTF-8 bytes) per request, creating/reusing the target `LayerGroup` and `Layer`s in the initial chunk(s) and referencing layer UUIDs in subsequent feature-only chunks.
  - Added `importMapBatch(...)` to `MapStore` (`createSharedMap` + `!API_MODE` `localMap` fallback via `LocalMapStore.importBatchChunk`), `GisLayersApi` (`ApiGisLayersClient` + RBAC-checked `LocalGisLayersClient`), invoking a `(done, total)` progress callback after each chunk and reloading the map store cleanly on completion (and on partial failure).
- **5-Step `MasterPlanImportModal.tsx` (+ 12 tests in `MasterPlanImportModal.test.tsx`):**
  - Brandkit v1.0 compliant modal (semantic tokens only, `dark:shadow-none`, `gis-icon-rtl`, `16 px` inputs, `>= 14 px` Tajawal text, `formatGisNumber` Western digits, logical RTL CSS) wired to `parseSpatialFile`, `postprocessDocument`, and `helmert.ts`.
  - Step 1 (Select File): drag-and-drop / picker for `.dwg, .dxf, .zip, .kml, .kmz, .geojson, .json, .csv` with format chips, file size readout, async DWG Web Worker parse spinner, and friendly AR/EN error states.
  - Step 2 (CRS & Region Preview): auto-detected Damascus CRS (`EPSG:22780`, `EPSG:22770`, `EPSG:32637`, `EPSG:4326`, or `local`) with override selector, total/in-region/flagged outlier counts (e.g. CAD `Legend` near `(0, 0)`), and `skipOutOfRegion` toggle (default `true`).
  - Step 3 (CAD Layers & Parcel-Code Join): searchable/scrollable layer checklist with color swatches, entity counts, `frozen`/`off` badges (unchecked by default), Select All / Active Only / None actions, plus toggles for skipping `INSERT` noise (default `true`) and joining `TEXT`/`MTEXT` parcel codes onto enclosing polygons (default `true`).
  - Step 4 (Optional GCP Alignment): toggleable 2-pt Helmert (`solveHelmert2D`) or 3-pt Affine (`solveAffine2D`) control-point pairs with live RMS error in metres, per-point residuals, degenerate/collinear rejection, and one-click Skip button.
  - Step 5 (Target Project Folder & Chunked Import): new Project Folder (with optional `realestate.projects` link), existing folder, or ungrouped; 1 GIS layer per selected CAD layer or merge into 1 layer; schema-safe geometry/property sanitization (exploding `MultiPoint`, stripping 3D Z coords, safely skipping degenerate slivers); live chunked progress bar (`imported / total`), success toast, and viewport fit to imported bounds.
- **Multi-Format `ExportModal.tsx` (+ 7 tests in `ExportModal.test.tsx`) & Workspace Wiring (`LayerTree.tsx`, `WorkspacePanel.tsx`, `MapWorkspace.tsx`):**
  - Wired `exportGeoJson`, `exportDxf` (with Syrian metric CRS selector `EPSG:32637`, `EPSG:22770`, `EPSG:22780`), `exportKml`, and `exportCsv` (UTF-8 BOM) with scope switching (visible layers, single layer, or project folder), live feature/layer/filename preview, and browser download trigger.
  - Added per-layer and per-folder export triggers in `LayerTree.tsx` (available to all staff) and **Import Master Plan** (`استيراد مخطط تنظيمي`, disabled when `!canEdit`) + **Export** buttons in `WorkspacePanel.tsx` while preserving the quick GeoJSON file input for existing E2E compatibility.
- **Complete MSA Arabic & English i18n (`apps/web/src/i18n/locales/ar.json`, `en.json`):** Added `masterImport.*` and `exportModal.*` translation namespaces; verified with `locales.test.ts`.
- **Strict non-overlap preserved:** Zero edits to `FeatureInspector.tsx`, `PromoteFeatureModal.*`, `promote.*`, `package.json`, `pnpm-lock.yaml`, `packages/**`, `apps/portal/**`, `apps/api/**`, `zoning.ts`, `marota-supplement.ts`, or `public/basemap/**`.

## Verification

- `pnpm typecheck`: **passed** (0 errors across all 5 workspace packages).
- `pnpm --filter @damascus/web test`: **341 / 341 passed** across 57 test files (including 12 new tests in `MasterPlanImportModal.test.tsx`, 7 new tests in `ExportModal.test.tsx`, and `locales.test.ts`).
- `pnpm -r --workspace-concurrency=1 --if-present test`: **662 / 662 passed** across 101 test files (`packages/shared`: 101/10, `packages/ui`: 8/2, `apps/api`: 136/16, `apps/portal`: 76/16, `apps/web`: 341/57).
- `pnpm run test:basemap`: **61 / 61 passed**.
- `pnpm --filter @damascus/web build` and `pnpm build`: **passed** (clean production bundles; `dwg-worker` and `libredwg-web.wasm` remain isolated in lazy worker assets).
- `pnpm run format:handoff && pnpm run test:handoff`: **passed** before push.
- **Not run:** Playwright `pnpm e2e`, live browser `.dwg` WASM run against a physical `.dwg` file, real-device mobile checks, live preview deploy, or live SQL.

## Risks and next steps

- Ready for Wave 6 consolidation with Agent B (`PromoteFeatureModal` + `FeatureInspector`) and live Playwright Light/Dark desktop + mobile AR RTL QA + real `.dwg` worker smoke test on `/admin/map`.
- No live deployment, Neon SQL, or `main` push performed in this session.
