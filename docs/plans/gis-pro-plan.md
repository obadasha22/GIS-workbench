# GIS Pro Upgrade & Master Plan (مخطط تنظيمي) Plan — GP-01 to GP-14

Version 1, 2026-11-22. Base: `main` at `3a7fcd1` (record 80).
Branch: `obada/gis-pro` (dedicated worktree `work/GIS-pro`).
Roles: **Antigravity = Architect, Packet Spec Author, Diff Reviewer & QA Gatekeeper** · **Freebuff (DeepSeek v4.1 Flash) = Packet Implementer**.

---

## 0. How to work (Mandatory for every packet)

- Read first: `AGENTS.md`, `HANDOFF.md`, and ONLY the specific packet file under `docs/plans/gis-pro/GP-XX.md` plus the exact files listed in its **Files to Read** section.
- **DO NOT read huge or generated files:** never read `apps/web/public/basemap/style.json`, `apps/web/public/data/search-index.json`, `pnpm-lock.yaml`, `docs/handoffs/*`, or `prototypes/*`.
- **Fast start:** make your first file creation or edit within 6 tool calls.
- **One packet = one commit** on `obada/gis-pro` with a clear commit message (e.g. `feat(gis): GP-01 migration 013 and expanded GIS contracts`). Never commit to `main`.
- **Strict safety boundaries (owner yes required in chat):**
  - Never push or merge to `main`.
  - Never apply SQL to Neon `pilot-v1` (write migration files; test only against local PostGIS).
  - Never run `wrangler deploy` or touch Cloudflare dashboard variables.
  - Never print, read, or commit `apps/api/.dev.vars` or any `.env*` secret file.
  - Never touch `prototypes/damascus-gis` or unrelated worktrees.
- **i18n & RTL:** every user-visible string MUST come from `apps/*/src/i18n/locales/{ar,en}.json` (formal MSA Arabic first, logical CSS properties `ms-`, `me-`, `start-`, `end-`; code and comments in English).
- **Wave review gate:** stop after each wave (`Wave 1 = GP-01..03`, `Wave 2 = GP-04..06`, `Wave 3 = GP-07..10`, `Wave 4 = GP-11`, `Wave 5 = GP-12..13`, `Wave 6 = GP-14`). The Reviewer runs `pnpm typecheck`, `pnpm test`, `pnpm build`, local PostGIS DB tests, and desktop + 375 px AR/EN browser checks before unlocking the next wave.

---

## 1. Environment facts (Windows 11)

- Shell: PowerShell 5.1 (no `&&`; use `;` or separate commands) and Git Bash. Package manager: `pnpm@11.10.0`.
- Free tier only (`$0`): Cloudflare Workers Free + Neon Postgres/PostGIS + Neon Object Storage. Strict same-origin CSP (zero external map/routing/geocoding API calls).
- Port `5432` to Neon is blocked on this network; local PostGIS tests run against Docker (`apps/api/scripts/local-db.mjs`) or PGlite+PostGIS.
- Live preview: `https://damascus-gis-preview.saae-syria.workers.dev` (SAAE CF account `bec0f4a042e5f6ed2cde11b86bf0a105`, Neon `curly-silence-09545399` branch `pilot-v1`). Never touch without owner approval.

---

## 2. Locked Decisions (Fixed — do not reopen)

1. **Project "Organizational Chart" = Syrian Urban Zoning Master Plan (مخطط تنظيمي):** imported from CAD/GIS files (**native `.dwg`**, `.dxf`, Shapefile `.zip`, `.kml`/`.kmz`, `.geojson`, `.csv`) and editable directly on the map.
2. **DWG Handling (GIS Expert Call):** Lazy-load `@mlightcad/libredwg-web` WASM inside a dedicated Web Worker (`apps/web/src/map/importers/dwg-worker.ts`) isolated behind a single `CadDocument` adapter interface so staff drop Syrian `.dwg` files directly into `/admin/map` with zero desktop software required, while keeping the rest of the codebase 100% MIT/BSD and easy to swap.
3. **Full Map Control (Basemap Overrides):** Non-destructive Postgres override table (`gis.basemap_overrides`) — click any z14+ basemap building (`source_id`) to **hide/delete** or **adopt & edit** its footprint into an editable `buildings` layer; draw **zone-clear demolition masks** (`clear_zone`) for redeveloped master-plan footprints; toggle basemap layer groups. Applied to both `/admin/map` and `/`.
4. **Routes (`$0` Client-Side):** Click existing basemap road segments (`openmaptiles:transportation`) to adopt/edit/hide; A-to-B **snap-to-road** picking via an in-browser A* graph built from viewport road tiles; draw/import **planned street corridors** with exact `roadWidthMeters` (metric right-of-way polygon + centerline + direction arrows).
5. **Layers & Area Coloring:** Full hierarchical GIS layer tree — collapsible **Project Folders** (`gis.layer_groups`, optionally linked to `realestate.projects`), drag z-order, per-layer & per-feature fill/outline/opacity/hatch/label styles, **attribute-driven thematic coloring** (zoning code, land use, floors) with legend, and **inline Named Areas editing** inside `/admin/map`.
6. **Survey-Grade World Coordinates & Sizing:** `EPSG:4326` (WGS84 DD & DMS) + `EPSG:32637` (UTM Zone 37N) + `EPSG:22770` (Deir ez-Zor / Syria Levant Stereographic) + `EPSG:22780` (Syria Lambert); Karney WGS84 ellipsoidal area & distance (`geographiclib-geodesic`); live cursor CRS bar + metric grid; exact map scale lock (`1:250`–`1:50,000`); live per-edge metre lengths & interior angles; **CAD/COGO numeric entry** & exact resize; `maxZoom: 22`.
7. **QGIS Drafting Suite:** Snapping (team + basemap vertices/edges/midpoints) + 90°/45° ortho lock, polygon **holes & MultiPolygon / MultiLineString**, split/cut, merge/union, clip/erase, rotate/scale/exact ΔX–ΔY move, multi-select batch actions, dockable editable attribute table with zoning area totals & CSV export.
8. **Scale & Real-Estate Integration:** Unified Damascus map supporting **15,000+ features** via bbox/layer-scoped reads and 500-feature chunked batch imports; one-click **"Create Parcel / Listing"** from any master-plan polygon or building (writes `realestate.parcels` + `realestate.project_parcels` + `gis.features.linked_parcel_id`).
9. **Governance & Clients' Map (`/`):** Editors draft basemap overrides & master-plan layers in `/admin/map`; supervisors/admins publish them to `/`. Signed-in members get a clean **Layers & Legend** toggle on `/` strictly filtered by their Client Access Package.

---

## 3. Verified Benchmark: Real Project Master Plan (`المخطط_التنظيمي_كامل.dwg`)

Inspected 2026-11-22 with `@mlightcad/libredwg-web` (8.0 s parse, non-fatal error code `4`, full Arabic Unicode intact):

- **File:** `7.38 MB`, AutoCAD 2010–2012 binary **`AC1024`**.
- **CRS:** **`EPSG:22770`** (Syria Levant Stereographic) — median `(-268157.33, -74178.12)` projects to **`33.4995° N, 36.2601° E`** (Damascus — Mazzeh / Kafr Sousa / Marota City).
- **Counts:** `220` CAD layers, `21,650` modelspace entities, `104` blocks (`LWPOLYLINE: 4171`, `ARC: 4057`, `INSERT: 3943`, `LINE: 3856`, `HATCH: 2564`, `CIRCLE: 1613`, `TEXT: 1029`, `MTEXT: 346`, `SPLINE: 26`, `ELLIPSE: 20`).
- **Critical import requirements proved by this file:**
  1. **Default frozen/off CAD layers to unchecked** (`00`, `0`, `bicycle lines`, old `أرقام المقاسم` are already frozen).
  2. **Out-of-region outlier filter:** `Legend` (`587` entities) sits near `(0, 0)` outside Damascus — offer "Skip out-of-region entities (e.g. Legend)" instead of failing the whole import.
  3. **Noise awareness:** `furn` alone has `5,941` entities (27% furniture/trees); `INSERT` blocks should default to skipped/optional.
  4. **Geometry richness:** must tessellate `ARC`/`CIRCLE`/`ELLIPSE`/`SPLINE`/bulges, extract **`HATCH` zoning loops** (`hatch of B/H/m/S/t/v`), and optionally **join `TEXT` parcel codes** (`أرقام المقاسم بعد التعديل2`: `S115`, `B41`, `T11'`) onto enclosing plot polygons.

---

## 4. Packet Roadmap (Waves 1–6, Packets GP-01 to GP-14)

Detailed, self-contained coder briefs for each wave live in `docs/plans/gis-pro/GP-XX.md`.

### Wave 1 — Foundation, Survey Geodesy & Scaled API (Briefs Ready)
- **[GP-01](gis-pro/GP-01.md)** — Migration `013_gis_pro.sql`, update `local-db.mjs` (`001`–`013`), expand `packages/shared/src/map.ts` (Multi*/holes, styles, thematic rules, layer groups, basemap overrides) + compile-safe geometry narrowing updates in `apps/web`.
- **[GP-02](gis-pro/GP-02.md)** — Survey CRS (`EPSG:4326` DD/DMS, `EPSG:32637`, `EPSG:22770`, `EPSG:22780`, Damascus auto-detector) & Karney ellipsoidal geodesy in `packages/shared/src/crs.ts` + Damascus/Marota vector tests.
- **[GP-03](gis-pro/GP-03.md)** — Scaled Team-Map & Overrides API (`apps/api/src/v1/team-map.ts`): `/manage/map/groups/*`, `/manage/map/overrides/*`, bbox/layer `/manage/map/features`, chunked `POST /manage/map/import` (500/batch, 15,000+ capacity), `GET /basemap-overrides` (member), expanded `GET /map-layers` + DB tests.
- **Wave 1 Review Gate:** Antigravity reviews diff, runs `pnpm typecheck`, `pnpm test`, `pnpm build`, and local PostGIS DB tests across `001`–`013`.

### Wave 2 — Precision Coordinates, Full Basemap Control & Layer Tree (Briefs written after Wave 1 review)
- **GP-04** — Live cursor CRS status bar (`CoordStatusBar.tsx`), CRS switcher, jump-to-coord in any CRS, metric/lat-lng grid layer, exact scale lock (`1:250`–`1:50,000`), `maxZoom: 22`, ellipsoidal `spatial.ts` & `MeasurementSummary.tsx`.
- **GP-05** — Basemap Control & Non-Destructive Overrides: tile-seam footprint stitching, click basemap building → **Edit Building** / **Hide Building**, **Clear Zone** demolition mask tool, basemap layer-group switches (Buildings, Roads, Labels, POIs, Landuse, Water, Boundaries, Terrain, Contours, Drone), hidden-basemap ghost preview.
- **GP-06** — Hierarchical Layer Tree (`LayerTree.tsx` with Project Folders linked to `realestate.projects`, drag z-order), `StyleEditor.tsx` (opacity, fill/outline/dash, canvas hatch patterns, building color override, attribute rule-based theming + legend), inline Named Areas editing inside `/admin/map`.

### Wave 3 — QGIS Drafting Suite, CAD/COGO & Editable Attribute Table
- **GP-07** — Real-time snapping engine (team + basemap vertices/edges/midpoints), 90°/45° orthogonal constraint guides, live per-edge metre length & angle labels on canvas.
- **GP-08** — `CogoPanel.tsx`: exact edge length (m) + bearing (°), exact `W × H` m rotated rectangle, exact radius circle, editable vertex coordinate table (WGS84 / UTM 37N / `EPSG:22770`), exact resize-to-dimensions or target m² area.
- **GP-09** — `polygon-clipping` geometry operations (`geo-ops.ts`): Split/Cut, Merge/Union, Clip/Erase, Cut Courtyard Hole, Rotate, Scale, Exact ΔX/ΔY metre Move, multi-select & batch actions.
- **GP-10** — Dockable resizable `AttributeTableDrawer.tsx`: filter by folder/layer/column, sort, inline attribute editing, grouped area/dunum summary by zoning class, CSV export.

### Wave 4 — Client-Side Routes & Planned Street Corridors
- **GP-11** — Viewport `openmaptiles:transportation` graph noding + client-side A* snap-to-road route picker (`$0`), single road segment adopt/edit/hide, `routes` exact `roadWidthMeters` metric corridor renderer + centerline/arrows/labels.

### Wave 5 — Master Plan (مخطط تنظيمي) Importer/Exporter & Real-Estate Promotion
- **GP-12** — Lazy Web Worker CAD/GIS parsers (**DWG** via isolated `@mlightcad/libredwg-web` adapter, **DXF**, **Shapefile `.zip`**, **KML/KMZ**, **GeoJSON**, **CSV**), `ARC`/`HATCH`/`TEXT`-to-polygon join, origin-outlier filter, 2-pt/3-pt Helmert alignment (`helmert.ts`), multi-format exporters (GeoJSON, DXF in UTM 37N / `EPSG:22770`, KML, CSV).
- **GP-13** — 5-step `MasterPlanImportModal.tsx` (verified directly against `المخطط_التنظيمي_كامل.dwg`) + `PromoteFeatureModal.tsx` (one-click **Create Parcel** → `realestate.parcels` + `project_parcels` + `linked_parcel_id`, or **Create Listing**).

### Wave 6 — Clients' Map (`/`) Integration & Full QA Gate
- **GP-14** — Apply published `gis.basemap_overrides` on `/`, render `routes` corridors, `zoning` hatches/thematic styles, `z_index`, MultiPolygons/holes, Access-Package-gated `ClientLayerPanel.tsx` on `/`, full `ar.json`/`en.json` parity, Playwright E2E + 375 px mobile & desktop AR/EN visual audit.

---

## 5. Verification Gates

### After every packet (Coder)
- `pnpm typecheck`
- Targeted unit tests (`pnpm --filter @damascus/shared test`, `pnpm --filter @damascus/api test`, `pnpm --filter @damascus/web test`, or `pnpm --filter @damascus/portal test`).

### After every wave (Reviewer — Antigravity)
- Full `git diff` review against packet file manifest and locked contracts.
- `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm build:preview`.
- Local PostGIS DB test suite (`apps/api/vitest.db.config.ts`) whenever SQL or API changes.
- Browser check at `1280 px` and `375 px` in Arabic RTL and English (console clean, no overflow).
- Before any push (only with owner yes): update `HANDOFF.md`, add one new `docs/handoffs/<date>-<n>-<topic>.md`, pass `pnpm run test:handoff` and `pnpm run format:handoff`.
