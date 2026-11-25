# Handoff: 2026-11-25, Wave 5 GP-12 Headless CAD/GIS Importers, Post-Processor & Multi-Format Exporters (record 104)

Branch: `obada/gis-wave5-importers-exporters` (off `origin/main` `401a1ec`, code commit `646dd58`). Author/agent: Antigravity (Agent B, on behalf of Obada Shabanieh).

## Changes

- **Dependencies (`apps/web/package.json`, `pnpm-lock.yaml`):** Added `@mlightcad/libredwg-web@^0.9.3` (strictly isolated inside the lazy Web Worker) and `fflate@^0.8.3` into `@damascus/web`.
- **Unified Importer/Exporter Engine (`apps/web/src/map/importers/**`, 12 source modules + 8 test suites):**
  - `types.ts`, `geometry-utils.ts`, `index.ts`: Unified `CadLayerInfo`, `ImportedFeature` (`CadEntity`), `CadTextEntity`, `CadDocument`, `detectImportFormat`, and `parseSpatialFile` dispatcher across `.dwg`, `.dxf`, `.shp`/`.zip`, `.kml`, `.kmz`, `.geojson`, and `.csv`/`.tsv`, plus shared ACI/TrueColor mapping, bulge/arc/circle/ellipse/B-spline tessellation, ring hole classification, and UTF-8 / Windows-1256 / `\U+XXXX` / MTEXT decoding.
  - `dxf.ts` (+ 4 tests): Pure TypeScript ASCII DXF parser supporting `TABLES -> LAYER` frozen (`70`) and off (`-62`) flags, `LWPOLYLINE` bulges, `POLYLINE/VERTEX/SEQEND`, `LINE`, `ARC`, `CIRCLE`, `ELLIPSE`, `SPLINE`, `HATCH` polyline & edge loops with courtyard holes, `POINT`, `TEXT`, `MTEXT` formatting-code stripping, optional `INSERT` skip default, and Arabic UTF-8 + Windows-1256 + `\U+XXXX` decoding.
  - `dwg-adapter.ts` & `dwg-worker.ts` (+ 1 test): Isolates ALL `@mlightcad/libredwg-web` imports strictly inside `dwg-worker.ts`, loaded lazily via `new Worker(new URL("./dwg-worker.ts", import.meta.url), { type: "module" })` with same-origin bundled WASM (zero external CDN URLs, zero main-chunk impact). Pure `mapLibreDwgToCadDocument` mapper tested directly in Node against mock LibreDWG payloads mirroring `المخطط_التنظيمي_كامل.dwg`.
  - `shapefile.ts` (+ 2 tests): Unzips `.zip` via `fflate`, parses binary `.shp` (Point/MultiPoint/PolyLine/Polygon with multi-part & hole classification), `.dbf` (UTF-8 / Windows-1256 Arabic attributes), and `.prj` (`EPSG:4326`, `EPSG:32637`, `EPSG:22770`, `EPSG:22780`).
  - `kml.ts` (+ 2 tests): Pure TypeScript `.kml` & `.kmz` (`fflate`) parser extracting nested `<Folder>`, `<Placemark>`, `<Point>`, `<LineString>`, `<Polygon>` (`outerBoundaryIs` + `innerBoundaryIs`), `<MultiGeometry>`, and `<ExtendedData>` / `<SimpleData>`.
  - `geojson.ts` (+ 2 tests): Validates & normalizes `FeatureCollection`, `Feature`, and bare `Geometry` / `GeometryCollection` with RFC 7946 ring winding and full property/layer retention.
  - `csv.ts` (+ 2 tests): Parses UTF-8/BOM & Windows-1256 CSV/TSV with RFC 4180 quotes, auto-detects `lng`/`lon`/`x`/`easting` & `lat`/`y`/`northing` or WKT `geometry` columns, and projects from selected/detected Damascus CRS to WGS84.
  - `postprocess.ts` (+ 2 tests): Reuses `@damascus/shared` (`detectDamascusCrs`, `toWgs84`, `UNION_BBOX`), `helmert.ts` (`solveHelmert2D`, `solveAffine2D`, `applyTransformToGeometry`, `applyTransformToPoint`), and `@turf/boolean-point-in-polygon` for Damascus CRS projection, `(0, 0)` Legend out-of-region outlier filtering (`skipOutOfRegion: true` default), frozen/off layer & `INSERT` filtering, deduplicated smallest-enclosing-polygon `TEXT`/`MTEXT`-to-`properties.parcelCode` joining, and optional 2-pt Helmert / 3-pt Affine GCP alignment.
  - `exporters.ts` (+ 5 tests): Implements `exportGeoJson` (RFC 7946), `exportDxf` (valid ASCII DXF with closed `LWPOLYLINE`, `POINT`, `TEXT` projected into `EPSG:32637`, `EPSG:22770`, or `EPSG:22780`), `exportKml` (KML 2.2 with `<ExtendedData>` and holes), and `exportCsv` (UTF-8 BOM `\uFEFF` with WGS84 + UTM 37N centroids and all attributes for Arabic Excel).
- **Strict non-overlap preserved:** Zero edits to `MapCanvas.tsx`, `MapWorkspace.tsx`, `WorkspacePanel.tsx`, `ActionDock.tsx`, `FeatureInspector.tsx`, `ar.json`, `en.json`, `packages/**`, `apps/portal/**`, `apps/api/**`, `zoning.ts`, `marota-supplement.ts`, or `public/basemap/**`.

## Verification

- `pnpm install --frozen-lockfile`: **passed** (lockfile verified against supply-chain policies).
- `pnpm typecheck`: **passed** (0 errors across all 5 workspace packages).
- `pnpm --filter @damascus/web test`: **307 / 307 passed** across 53 test files (including 8 new importer/exporter suites / 20 tests).
- Remaining workspace unit tests: `packages/shared` **101 / 101** (10 files), `packages/ui` **8 / 8** (2 files), `apps/api` **136 / 136** (16 files), `apps/portal` **76 / 76** (16 files) — **628 / 628 total across 97 files**.
- `pnpm run test:basemap`: **61 / 61 passed**.
- `pnpm --filter @damascus/web build` & `pnpm --filter @damascus/portal build`: **passed** cleanly (`apps/web/dist/assets/index-BCGIviIt.js` has zero main-chunk bloat; standalone Vite 8 bundling check also verified `dwg-worker.ts` compiles cleanly as a lazy worker bundle with zero external URLs).
- `pnpm run format:handoff` and `pnpm run test:handoff`: **passed** before push.
- **Not run:** Real-browser binary `.dwg` WASM execution against `المخطط_التنظيمي_كامل.dwg`, Playwright `pnpm e2e`, real-device checks, live preview deploy, or live SQL.

## Risks and next steps

- **CSP note for GP-13 UI wiring:** `apps/web/public/_headers` currently sets `script-src 'self'` on `/admin/*`. When GP-13 wires `MasterPlanImportModal.tsx` to load binary `.dwg` files in browsers, verify whether `/admin/*` needs `'wasm-unsafe-eval'` in `script-src` so Chrome/Safari can instantiate the same-origin bundled `libredwg-web.wasm` inside the worker.
- **Next steps:** Consolidate Agent A (`GP-09` + `GP-11` UI wiring) and Agent B (`GP-12` importers/exporters) on `GIS-workbench`, then implement **GP-13** (`MasterPlanImportModal.tsx` 5-step wizard + `PromoteFeatureModal.tsx`) verified directly in Chromium against `المخطط_التنظيمي_كامل.dwg`.
