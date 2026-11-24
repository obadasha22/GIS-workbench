# Handoff: 2026-11-24, Consolidated P1 Security + GIS Pro Wave 2 (GP-04 & GP-05) bridge (record 96)

Branch: `obada/gis-wave2-p1-security` (linearly consolidating `obada/p1-security-private-media` record 95 `e2e6c1e` + Wave 2 `GP-04`/`GP-05` code commit `78f23dc` cherry-picked from `1410403`). Author/agent: Antigravity (Main Boss, on behalf of Obada Shabanieh).

## Changes

- **Consolidated two Boss-audited parallel tracks with zero file overlap:**
  - **P1 Security & Private Media (record 95, `d6d3ea7` / `e2e6c1e`):** Member read routes bypass Cloudflare `caches.default` and emit `Cache-Control: private, no-store` without `X-Client-Cache-Control` or `Cache-Control: public`; `GET /manage/media/:id/file` streams staff-only `PRIVATE_MEDIA` bytes behind `access("back_office_read")` + `ownOnly(user)` with `inline`, `nosniff`, and `private, no-store`; admin `PhotoGallery` and `ReviewPage` load staff media via `Authorization: Bearer` into object URLs revoked on unmount; read-only `apps/api/scripts/audit-private-media.mjs` added.
  - **GIS Pro Wave 2 — GP-04 Survey Precision (`78f23dc`):** Added `apps/web/src/components/CoordStatusBar.tsx` (+ tests) with 5-CRS switcher (`EPSG:4326`, `WGS84_DMS`, `EPSG:32637`, `EPSG:22780`, `EPSG:22770`), live cursor readout, 1-click copy, Jump-to-Coord popover with region check, exact scale ratio + Scale Lock (`1:250`–`1:50,000`), and auto-stepped metric/graticule coordinate grid (`apps/web/src/map/coord-grid.ts`); raised `MapCanvas` `maxZoom` from `20` to `22`; upgraded `spatial.ts`, `MeasurementSummary.tsx`, and `referenceCard` to Karney WGS84 ellipsoidal geodesy.
  - **GIS Pro Wave 2 — GP-05 Non-Destructive Basemap Control & Overrides (`78f23dc`):** Extended `gis-layers.ts`, `map-store.ts`, and `local-map.ts` with `BasemapOverride` CRUD (`PUT/DELETE /manage/map/overrides/:id`) and `!API_MODE` fallback; added `basemap-overrides.ts` (MVT tile-seam polygon stitcher + non-destructive `composeHideBuildingsFilter` + clear-zone/ghost GeoJSON builders) and `basemap-groups.ts` (10 runtime basemap layer-group switches); wired z14+ basemap building pick (Hide / Adopt & Edit), Clear Zone demolition mask + supervisor `published` RBAC, Ghost Preview + 1-click Restore, and bilingual AR/EN i18n keys (`ar.json`, `en.json`).
- **Protected boundaries preserved untouched:** `apps/web/public/basemap/**`, `apps/web/src/map/zoning.ts`, `apps/web/src/map/marota-supplement.ts`, `packages/**`, and `apps/portal/**` remain untouched; `SAAE-Syria/GIS` `main` remains at `32ffda5` pending owner approval.

## Verification

- `pnpm typecheck`: **passed** (0 errors across all 5 packages: `packages/ui`, `packages/shared`, `apps/api`, `apps/portal`, `apps/web`).
- `pnpm -r --workspace-concurrency=1 --if-present test`: **504 / 504 passed** across 73 test files (`packages/shared`: 101/101 in 10 files, `packages/ui`: 4/4 in 1 file, `apps/api`: 136/136 in 16 files, `apps/portal`: 52/52 in 11 files, `apps/web`: 211/211 in 35 files).
- `pnpm run test:basemap`: **61 / 61 passed**.
- `pnpm build`: **passed** (`apps/portal` and `apps/web` production builds clean).
- Live Playwright Chromium visual QA on `/admin/map` (`1280×800` desktop and `375×812` mobile, Arabic RTL): **0 console errors / 0 page errors**, verified `CoordStatusBar` (WGS84 → EPSG:22780 Marota live conversion, projected metric grid overlay, Jump-to-Coord popover) and `WorkspacePanel` Basemap Control (all 10 switches, Clear Zone, Ghost Preview) with zero mobile horizontal overflow.
- Real Docker PostGIS `test:db`: **232 / 232 passed** on Agent A's sandbox for `d6d3ea7` (unchanged API/DB layer in this consolidation; Docker Desktop unavailable locally on Windows laptop).
- `pnpm run format:handoff` and `pnpm run test:handoff`: **9 / 9 passed**.
- **Not run:** Playwright `pnpm e2e`, live Neon `pilot-v1` audit/migration `013_gis_pro.sql`, Cloudflare Workers deploy, or real-device iPhone/Android tests.

## Risks and next steps

- **Live rollout gates (awaiting explicit owner approval):**
  1. Run read-only `DATABASE_URL=... node apps/api/scripts/audit-private-media.mjs` on Neon `pilot-v1` (`br-red-dream-bamiiklc`).
  2. Apply `apps/api/migrations/013_gis_pro.sql` to Neon `pilot-v1`.
  3. Fast-forward `SAAE-Syria/GIS` `main` from `32ffda5` to this consolidated commit (v1 Admin Layers + P1 Security + Wave 2 GP-04/GP-05 together).
  4. Build (`pnpm build:preview`) and deploy `damascus-gis-preview`, then smoke-test signed-in `/admin/layers`, `/admin/map`, and private authority document delivery.
- **Minor cosmetic note:** On `375 px` mobile initial load before the first map move/timer folds MapLibre's compact attribution box, the expanded attribution briefly peeks beneath `CoordStatusBar`; once folded into the `i` icon it clears cleanly.
