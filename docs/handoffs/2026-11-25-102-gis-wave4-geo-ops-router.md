# Handoff: 2026-11-25, GIS Wave 4 headless geometry ops, viewport road router, and Helmert/Affine alignment engines (record 102)

Branch: `obada/gis-wave4-geo-ops-router` (off `origin/main` `3326ee1`, code commit `1c7cbca`). Author/agent: Antigravity (Agent B, on behalf of Obada Shabanieh).

## Changes

- **Dependency (`apps/web/package.json`, `pnpm-lock.yaml`):** Added `polygon-clipping@0.15.7` (MIT license) to `@damascus/web`, with safe ESM/CJS default unwrap compatible with TypeScript `verbatimModuleSyntax` and Vite production builds.
- **GP-09 — CAD/QGIS Geometry Operations Engine (`apps/web/src/map/geo-ops.ts`, `apps/web/src/map/geo-ops.test.ts`):**
  - Implements `splitPolygonByLine`, `mergePolygons`, `clipOrErasePolygon` (`"clip"` / `"erase"`), `cutCourtyardHole`, `transformGeometry`, and `batchTransformGeometries` (supporting both raw `Geometry[]` and `{ geometry }[]` multi-selections around a shared group centroid or per-feature pivots).
  - Projects polygons to local-shifted `EPSG:32637` (UTM 37N) metres via `@damascus/shared` (`fromWgs84`/`toWgs84`) and quantizes boolean inputs to a `10 µm` integer grid (`1e5` units/m) before `polygon-clipping` to avoid sub-nanometre `SweepLine`/`RingOut` roundtrip instabilities.
  - `splitPolygonByLine` uses an extended-interior `0.5 mm` half-width ribbon with boundary piercing for edge-snapped cut lines, re-snaps split vertices back onto the cut line for `< 0.1%` area conservation, drops degenerate slivers (`< 0.05 m²`), and normalizes all output rings to RFC 7946 right-hand winding (outer CCW, holes CW, closed `>= 4` points).
- **GP-11 — Client-Side Viewport Road Graph, A\* Snap-to-Road Router & Metric Corridor (`apps/web/src/map/road-router.ts`, `apps/web/src/map/road-router.test.ts`):**
  - Implements `buildRoadGraph` over GeoJSON `LineString`/`MultiLineString` features (`openmaptiles:transportation` properties: `class`, `subclass`, `oneway`, `name`, `name:ar`, `name:en`), noding shared endpoints, mid-segment T-junctions, and X-crossings within `snapToleranceMeters` (default `1.5 m`) using spatial-grid indexing and class cost multipliers (`>= 1.0`).
  - Implements `snapPointToRoadGraph` (continuous mid-edge projection with `t ∈ [0, 1]`), `routeAStar` (virtual-splitting start/end edges, admissible Euclidean heuristic, oneway enforcement/override, binary min-heap, clean straight-line fallback on unreachable islands), and `routeViaWaypoints` (multi-stop junction-deduplicated stitching).
  - Implements `buildStreetCorridor` computing clamped `1..120 m` metric right-of-way `Polygon`/`MultiPolygon` in `EPSG:32637` (flat end caps + smooth round interior bend joins on a `10 µm` integer grid), exact Karney `areaSqM` & `centerlineLengthMeters` via `spatial.ts` (`measurement`), and evenly spaced centerline direction arrows with true-North bearings.
- **GP-12 Prep — 2D Helmert & Affine GCP Alignment Solver (`apps/web/src/map/helmert.ts`, `apps/web/src/map/helmert.test.ts`):**
  - Implements exact/least-squares `solveHelmert2D` (`N >= 2`, `dx`, `dy`, `scale`, `rotationDeg`, `rmsErrorMeters`, per-point residuals) and 6-parameter `solveAffine2D` (`N >= 3`, shear/anisotropic scale, scale-invariant collinearity & singularity rejection) with automatic Damascus CRS vs. `"local"` CAD metre resolution via `detectDamascusCrs`.
  - Implements `applyTransformToPoint` and `applyTransformToGeometry` across all GeoJSON geometry types with RFC 7946 winding normalization (including reflections where `det < 0`).
- **Strict non-overlap preserved:** Zero edits to UI/map-shell components, i18n files, `packages/**`, `apps/portal/**`, `apps/api/**`, `zoning.ts`, `marota-supplement.ts`, or `public/basemap/**`.

## Verification

- `pnpm typecheck`: **passed** (0 errors across all 5 packages).
- `pnpm --filter @damascus/web test`: **266 / 266 passed** across 42 files (including 32 new tests: `geo-ops.test.ts` 16, `road-router.test.ts` 8, `helmert.test.ts` 8).
- `pnpm -r --workspace-concurrency=1 --if-present test`: **587 / 587 passed** across 86 files (`packages/shared`: 101/10, `packages/ui`: 8/2, `apps/api`: 136/16, `apps/portal`: 76/16, `apps/web`: 266/42).
- `pnpm run test:basemap`: **61 / 61 passed**.
- `pnpm --filter @damascus/web build` and `pnpm build`: **passed** (`apps/portal` and `apps/web`).
- `pnpm run format:handoff` and `pnpm run test:handoff`: run before push (see final push check).
- **Not run:** Playwright `pnpm e2e`, browser/UI checks (no UI files touched), Docker PostGIS `test:db`, real-device checks, or any deployment/live SQL.

## Risks and next steps

- **No new risks identified** for existing features (strictly additive headless modules with zero UI/API changes).
- **Next steps:** Consolidate `obada/gis-wave4-geo-ops-router` with Agent A's Wave 4 snapping/COGO/UI wiring branch, then wire `geo-ops.ts`, `road-router.ts`, and `helmert.ts` into the `/admin/map` toolbar actions, route picker, and GP-12/GP-13 Master Plan Import modal.
