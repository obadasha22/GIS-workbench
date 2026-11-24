# 04 — Marota City (Plan 101) Precision Calibration, ESRI Fit & Team Reconciliation

*Sources: Antigravity Chats `2f1648ba` (2026-11-22), `2038c3db` (2026-11-22), `a9ae1cb0` (2026-11-22..23), Kimi comparison session, Codex 2026-11-23 `obada/marota-reference-match` (Records 86–87), and Abd's `docs/zoning/RULEBOOK.md` (Records 81–85).*

---

## 1. Timeline of How Marota City Was Studied, Calibrated & Shipped

1. **Initial Test & Kimi Run (2026-11-22):**
   - After inspecting `المخطط_التنظيمي_كامل.dwg` in Chat 3 (`2f1648ba`), Obada asked to test filling a real Marota City block on the GIS map with exact coordinates.
   - Kimi extracted 3 Marota blocks (`east-H14-M57`, `lower-H5-M87`, `upper-H9-S159`), but missed two parcels (`S158` & `S159` on the upper-left curb `52B6`) and had visible offset against ground imagery.
2. **ESRI World Imagery z19 Ultra-Precision Calibration (Chat 5 `a9ae1cb0`, 2026-11-22..23):**
   - Pulled high-resolution **Esri World Imagery** tiles at zoom 19 (`~0.3 m/px`), tested all Syrian projections, and proved the DWG uses **`EPSG:22780`** (Deir ez-Zor / Syria Stereographic, converted via `EPSG:32637` UTM Zone 37N).
   - Fitted a **4-parameter Helmert similarity transform** on **4 zero-parallax ESRI z19 ground control points** (SW roundabout + 3 paved 4-way intersections):
     - `SRC_PIVOT = (245378.471, 3709401.041)` (UTM 37N)
     - `DST_PIVOT = (245349.124, 3709432.218)` (UTM 37N)
     - `EAST_SHIFT = -29.347 m`, `NORTH_SHIFT = +31.177 m`
     - `ROT_DEG = 0.1849°`, `SCALE = 1.003468`
     - **Verified accuracy across the 600 m × 260 m 3-block pilot site:** **`RMS = 0.518 m`, max residual = `0.640 m`**.
   - Extracted **all 25 parcels** across the 3 blocks (fixing Kimi's missing `S158` & `S159`), 25 building footprints, 12 commercial arcades, 3 block boundaries, 3 outer curbs, and hole-free sidewalk polygons (`split_hole_free` algorithm preserving `<= 2 mm` chord error on CAD bulges) = **75/75 features passing the GIS schema**, 9 layers, `3,283 / 20,000` vertices.
   - All verified scripts, unit tests, and the GeoJSON live in **`docs/ai-handoff/marota-precision/`** (`marota_all_blocks.py`, `test_marota_all_blocks.py`, `extract_all3.mjs`, `serve-gis.py`, `marota-city-three-blocks-esri.geojson`).
3. **Full Marota Regulatory Import (2026-11-23):**
   - Expanded extraction across Marota City and loaded **910 shared team-map records across 15 layers** into live `pilot-v1` (verified round-trip geometry difference `<= 7.2 mm` in UTM 37N).
   - Audited CAD anomalies (full report in `docs/ai-handoff/marota-precision/marota-gis-verification.md` & `marota-feature-review.csv`):
     - `R246`: CAD handles `110F86` & `110F8E` are duplicate identical rings.
     - `R244`: `112581` repeats `11253C` with a colour override and `0.29 m` translation.
     - `M58` & `M60`: genuine overlapping residential & commercial footprints — both kept.
     - Schools (`G237/K230`, `G235/G236`, `K229/N226`): 6 distinct footprints across 3 school sites — all 6 kept with original CAD text positions.
     - 58 same-type overlaps `> 1 m²` logged in `marota-feature-review.csv`.
     - Independent check outside the 4 pilot GCPs at z17 Esri imagery: north roundabout (`7E3D`) `~5.5 m` SE offset, southeast roundabout (`ACC24`) `~3.6 m` SW offset — confirms district-wide survey accuracy still requires independent surveyed control points.
4. **Parallel Track — Abd's Staff-Only Plan 101 Layer (Records 81–85 on `main`, 2026-11-22..23):**
   - Abd (`abd-sheikh`) built a dedicated staff-only zoning layer (`packages/shared/data/zoning-plan-101.json`, `GET /api/v1/manage/zoning`, `apps/web/src/map/zoning.ts`, `docs/zoning/RULEBOOK.md`) plus clear-zone mask, Parks & Gardens toggle, and Esri World Imagery switch on `/admin`.
   - Abd calibrated Plan 101 using `EPSG:22780` + uniform shift **`[-33.5, +27.5]` m** against real roads, and extracted **3 different islands**:
     - Island 1: `SA183–SA186`
     - Island 2: `SA178–SA182 / H30–H33 / Y197`
     - Island 3: `B143–B144 / H34–H37` (zone `B`, shared-kerb rule)
5. **Reconciliation & Live Preview Deploy (`obada/marota-reference-match`, Records 86–87, 2026-11-23):**
   - Because the 910 Esri-calibrated shared records differed from Abd's Plan 101 by `~9.8–10.9 m` and overlapped 45 island shapes + 135 green polygons, Codex shipped `apps/web/src/lib/marota-registration.ts` + `apps/web/src/map/marota-supplement.ts` (`15ffcda`, Record 86) and deployed it to `damascus-gis-preview.saae-syria.workers.dev` (`8d68c1de`, Record 87):
     - **Read-only display alignment (zero DB writes on read):** normalizes the Esri-calibrated supplement into Plan 101's `EPSG:22780` + `[-33.5, +27.5]` m frame (19 matched footprints now agree within `1 cm`; client transform within `0.6 mm` of full forward/inverse projection across all 796 polygons + 114 lines).
     - **Priority suppression:** when Plan 101 Zoning switch is on, suppresses the 45 overlapping supplemental shapes across Abd's 3 islands; when Parks switch is on, suppresses 135 overlapping supplemental green polygons. Toggling either switch off cleanly restores the aligned supplemental shapes.
     - **Non-destructive:** saving a feature via the team editor stores its displayed position with updated registration provenance; all 910 source records stay intact in the panel and export.

---

## 2. Two Separate Systems — Know the Difference!

| Aspect | Staff Plan 101 Layer (`zoning.ts`) | Shared Team-Map Marota Supplement (`map-store.ts`) |
| :--- | :--- | :--- |
| **Author** | `abd-sheikh` (Records 81–85) | Obada / Antigravity / Codex (Chats 3–5 + Records 86–87) |
| **Data Location** | Committed JSON `packages/shared/data/zoning-plan-101.json` served via `GET /api/v1/manage/zoning` | Live Neon `pilot-v1` `gis.features` / `gis.layers` (910 records, 15 layers) |
| **Coverage Today** | 3 islands (`SA183–SA186`, `SA178–SA182/H30–H33/Y197`, `B143–B144/H34–H37`) + parks | Full Marota supplement (including 3 high-precision blocks `H14–M57`, `H5–M87`, `H9–S159` + schools + district features) |
| **Editability** | Read-only draft awaiting architect approval | Editable team-map features (`gis.features`) |
| **Registration** | `EPSG:22780` + `[-33.5, +27.5]` m shift | Normalized on display to match Plan 101 within `1 cm` (`marota-registration.ts`) |
| **Visibility** | `/admin/map` staff only (403 unauthenticated) | `/admin/map` team layers (can be selectively published to `/` by supervisor/admin) |

---

## 3. Open Technical Items for Marota / Plan 101
1. **Surveyed Ground Control Points (GCPs):** Both Plan 101 (`[-33.5, +27.5]` m) and the 4-GCP ESRI fit (`0.518 m` local, `3.6–5.5 m` at outer roundabouts) remain **draft** until official surveyed ground control is obtained from the architect/municipality.
2. **Esri World Imagery Licence:** Currently enabled under `/admin` only (`apps/web/public/_headers`). Commercial/production licensing status is still open (flagged in `docs/PROJECT_BRIEF.md` §6 and Record 81) — do **not** expose Esri tiles on the public/client `/` portal without explicit owner & licence sign-off.
3. **Continuing Island Extraction:** When extracting further islands for `zoning-plan-101.json`, follow `docs/zoning/RULEBOOK.md` strictly (visible layers only except explicitly flagged hidden layers like `floor nu`; hold-out tests; shared-kerb rule from Record 85). Remember Obada's `marota-supplement.ts` will automatically suppress overlaps for any island added to `zoning-plan-101.json` — verify its suppression count tests (`marota-supplement.test.ts`) whenever new islands land!
