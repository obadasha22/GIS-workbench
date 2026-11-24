# 03 — GIS Pro Roadmap, `/grill-me` Decisions & Real `.dwg` Audit

*Source: Antigravity Chat `2f1648ba-9f26-44c7-9b1a-3f09f3f1a230` (2026-11-22), full plan in `docs/plans/gis-pro-plan.md`, Wave 1 briefs in `docs/plans/gis-pro/GP-01.md..GP-03.md`.*

---

## 1. Strategic Objective
Upgrade `/admin/map` from a basic TerraDraw shape editor on read-only PMTiles into a **full-control, survey-grade browser GIS ("GIS Pro")** capable of importing Syrian municipal zoning master plans (**مخطط تنظيمي**, `.dwg`/`.dxf`/Shapefile/KML/GeoJSON/CSV), overriding basemap buildings/roads non-destructively, drafting with QGIS-grade snapping/COGO/geometry tools, and promoting master-plan plots directly into `realestate.parcels` and listings — all within the `$0` free-tier architecture.

---

## 2. All 9 Locked Design Decisions (`/grill-me`, 2026-11-22)

Do **not** reopen these decisions unless Obada explicitly reverses them:

1. **Master Plan Format:** Syrian urban zoning / master plan (**مخطط تنظيمي**) imported from CAD/GIS files (**native `.dwg`**, `.dxf`, Shapefile `.zip`, `.kml`/`.kmz`, `.geojson`, `.csv`) and editable directly on the map.
2. **DWG Licence & Adapter Call (GIS Expert Decision):** Lazy-load `@mlightcad/libredwg-web` (`GPL-3.0` WASM) inside a dedicated Web Worker (`apps/web/src/map/importers/dwg-worker.ts`) isolated behind a single `CadDocument` adapter interface. Staff drop `.dwg` files straight into `/admin/map` with zero desktop CAD software required; the rest of the codebase remains 100% MIT/BSD and swappable in one file.
3. **Full Map Control (Non-Destructive Basemap Overrides):** Postgres table `gis.basemap_overrides` — click any z14+ basemap building (`source_id`) to **hide/delete** or **adopt & edit** its footprint into an editable `buildings` layer; draw **zone-clear demolition masks** (`clear_zone`) for redeveloped blocks; toggle basemap layer groups. Applied to both `/admin/map` and `/`.
4. **Routes (`$0` Client-Side):** Click existing basemap road segments (`openmaptiles:transportation`) to adopt/edit/hide; A-to-B **snap-to-road** picking via an in-browser A* graph built from viewport road tiles; draw/import **planned street corridors** with exact `roadWidthMeters` (metric right-of-way polygon + centerline + arrows).
5. **Hierarchical Layer Tree & Symbology:** Collapsible **Project Folders** (`gis.layer_groups`, optionally linked to `realestate.projects`), drag z-order, per-layer & per-feature fill/outline/opacity/hatch/label styles, **attribute-driven thematic coloring** (zoning code, land use, floors) + legend, and **inline Named Areas editing** inside `/admin/map`.
6. **Survey-Grade World Coordinates & Sizing:** `EPSG:4326` (DD & DMS) + `EPSG:32637` (UTM 37N) + `EPSG:22770` (Deir ez-Zor / Syria Levant Stereographic) + `EPSG:22780` (Deir ez-Zor / Syria Lambert); Karney WGS84 ellipsoidal area & distance (`geographiclib-geodesic`); live cursor CRS bar + metric grid; exact map scale lock (`1:250`–`1:50,000`); live per-edge metre lengths & angles; **CAD/COGO numeric entry** & exact resize; `maxZoom: 22`.
7. **QGIS Drafting Suite:** Snapping (team + basemap vertices/edges/midpoints) + 90°/45° ortho lock, polygon **holes & MultiPolygon / MultiLineString**, split/cut, merge/union, clip/erase, rotate/scale/exact ΔX–ΔY move, multi-select batch actions, dockable editable attribute table with zoning area totals & CSV export.
8. **Scale & Real-Estate Integration:** Unified Damascus map supporting **15,000+ features** via bbox/layer-scoped reads and 500-feature chunked batch imports; one-click **"Create Parcel / Listing"** from any master-plan polygon or building (`realestate.parcels` + `realestate.project_parcels` + `gis.features.linked_parcel_id`).
9. **Governance & Clients' Map (`/`):** Editors draft basemap overrides & master-plan layers in `/admin/map`; supervisors/admins publish them to `/`. Signed-in clients get a clean **Layers & Legend** toggle on `/` strictly filtered by their Client Access Package.

---

## 3. Verified Real-File Benchmark (`المخطط_التنظيمي_كامل.dwg` — Marota City Plan 101)

The actual Syrian municipal master plan (`المخطط_التنظيمي_كامل.dwg`, binary kept locally outside git due to 7.38 MB size) was parsed with `@mlightcad/libredwg-web` (8.0 s, non-fatal error code `4`, full Arabic Unicode preserved):

- **File:** `7.38 MB` (`7,734,762` bytes), binary **`AC1024`** (AutoCAD 2010–2012).
- **Scale:** `220` CAD layers, `21,650` modelspace entities, `104` blocks.
- **Entity breakdown:** `LWPOLYLINE` (4,171), `ARC` (4,057), `INSERT` (3,943), `LINE` (3,856), `HATCH` (2,564), `CIRCLE` (1,613), `TEXT` (1,029), `MTEXT` (346), `SPLINE` (26), `ELLIPSE` (20).
- **CRITICAL CRS CORRECTION (Proved in Chat 5 & Abd's Rulebook):**
  - Initial rough inspection in Chat 3 tested `EPSG:22770` (Syria Levant Stereographic) because median `(-268157, -74178)` landed in Mazzeh/Marota.
  - **Subsequent ESRI z19 ground-truth calibration (Chat 5) and Abd's `docs/zoning/RULEBOOK.md` PROVED that Plan 101 is actually `EPSG:22780` (Deir ez-Zor / Syria Stereographic / Levant) — NOT `EPSG:22770`!** (See `04-MAROTA-CITY-CALIBRATION-AND-VERIFICATION.md` for the exact transform & residual proof.)
  - **Action for `GP-02` & `GP-12`:** Update the Damascus auto-detector and vector tests in `docs/plans/gis-pro/GP-02.md` so `EPSG:22780` is treated as primary for Marota Plan 101 (while keeping `EPSG:22770` supported as Syria Lambert for files that use it), AND always run the 2-point/4-point Helmert fine alignment!
- **4 Mandatory CAD Import Rules Proved by This Real File:**
  1. **Default frozen/off CAD layers to unchecked:** `00`, `0`, `bicycle lines`, and old `أرقام المقاسم` are already frozen in the DWG. Visible numbering is `أرقام المقاسم بعد التعديل2`.
  2. **Skip out-of-region outlier entities:** `Legend` (`587` entities) sits near `(0, 0)` outside Damascus — offer "Skip out-of-region entities" instead of rejecting the entire import.
  3. **Filter block noise:** `furn` alone has `5,941` entities (27% furniture/trees); `INSERT` blocks default to skipped/optional.
  4. **Rich geometry + label join:** Tessellate `ARC`/`CIRCLE`/`ELLIPSE`/`SPLINE`/bulges (≤ 2 mm chord error), extract `HATCH` loops (`hatch of B/H/m/S/t/v`), and join `TEXT` parcel codes (`S115`, `B41`, `H14`) onto enclosing plot polygons.

---

## 4. Reconciling `GP-01..GP-14` With What Changed on `main` (`a782d17` → Record 88)

`docs/plans/gis-pro-plan.md` and `docs/plans/gis-pro/GP-01.md..GP-03.md` were written on 2026-11-22 against `3a7fcd1` (Record 80). **Three important things changed right after they were written:**

1. **`local-db.mjs` is ALREADY fixed!** Commit `ea7918c` (P0.5 local PostGIS harness, now in `obada/full-handoff-2026-11-24`) replaced the hardcoded 001–007 list with `apps/api/scripts/migrations.mjs` (auto-discovers all `001`–`012`+ migrations) + `test-db-target.mjs` guard. In `GP-01`, do **NOT** revert `local-db.mjs` — simply verify `013_gis_pro.sql` is picked up cleanly by `migrations.mjs`!
2. **Abd shipped `zoning.ts` + Plan 101 clear-zone + Esri satellite switch (Records 81–85):**
   - `apps/api/src/v1/zoning.ts` (`GET /api/v1/manage/zoning`)
   - `apps/web/src/map/zoning.ts` (renders Plan 101 islands, plots, buildings, parks, and a clear-zone mask over basemap buildings)
   - `apps/web/src/components/MapLayersMenu.tsx` (now includes Zoning plan, Parks & gardens, and Esri satellite toggles)
   - `GP-05` (Basemap Overrides) and `GP-06` (Layer Tree) MUST preserve and integrate cleanly with `zoning.ts`, `marota-supplement.ts`, and `MapLayersMenu.tsx` — do NOT break Abd's Plan 101 layer!
3. **CRS test vectors in `GP-02.md`:** Verify both `EPSG:22780` (Marota Plan 101 ground truth) and `EPSG:22770` with `proj4` so neither projection has any axis/shift error.

---

## 5. Multi-Agent Execution Model (Planner + Freebuff / DeepSeek v4.1 Flash)

- **Role split:** Senior AI (Antigravity / Claude / Codex) = Architect, Packet Spec Author, Diff Reviewer & QA Gatekeeper; **Freebuff (`DeepSeek v4.1 Flash`)** = Packet Implementer.
- **Wave order (14 atomic packets, 3–8 files each):**
  - **Wave 1 (Briefs ready in `docs/plans/gis-pro/`):** `GP-01` (Migration `013_gis_pro.sql` + shared contracts) → `GP-02` (CRS & Karney geodesy) → `GP-03` (Scaled team-map & overrides API).
  - **Wave 2:** `GP-04` (Coord bar, metric grid, scale lock, `maxZoom: 22`) → `GP-05` (Basemap overrides, adopt/hide building, clear-zone mask) → `GP-06` (Layer tree, Project Folders, hatches, thematic styles, inline Named Areas).
  - **Wave 3:** `GP-07` (Snapping + 90°/45° ortho + live edge labels) → `GP-08` (CAD/COGO numeric panel & vertex table) → `GP-09` (`polygon-clipping` split/merge/clip/hole/rotate/scale/move + multi-select) → `GP-10` (Dockable attribute table & zoning summaries).
  - **Wave 4:** `GP-11` (`$0` client-side road picker, A* snap-to-road, metric street corridors).
  - **Wave 5:** `GP-12` (Web Worker CAD/GIS parsers + Helmert alignment + multi-format export) → `GP-13` (5-step Master Plan Import Wizard + 1-click Create Parcel/Listing).
  - **Wave 6:** `GP-14` (Clients' Map `/` overrides, corridors, hatches, Access-Package-gated `ClientLayerPanel`, i18n parity, E2E + 375 px mobile audit).
- **Non-negotiable review gate:** Never trust coder self-reports. After every wave, independently run `pnpm typecheck`, `pnpm test`, `pnpm build`, local Docker PostGIS DB tests, and AR/EN desktop + 375 px mobile visual checks.
