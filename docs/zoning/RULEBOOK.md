# Rulebook: from any zoning-plan CAD file to the GIS map

The method we follow for every مخطط تنظيمي that comes as AutoCAD. Written 22 Nov 2026 from plan 101 (Marota City), tested on islands SA183–SA186 and SA178–SA182 / H30–H33 / Y197. The extraction scripts named below (`extract_island.py`, `fit_offset.py`, …) are Python and live with the CAD file in SAAE's GIS research folder, not in this repo.

## In this repo

- `packages/shared/data/zoning-plan-101.json`: the extracted islands (generated, do not edit by hand), checked by `zoningPlanSchema` (`packages/shared/src/zoning.ts`) and its tests.
- `GET /api/v1/manage/zoning` (`apps/api/src/v1/zoning.ts`): staff only; the file is never a public static asset. In sample mode only a development build loads it.
- The team map (`/admin/map`) draws it as the "Zoning plan" layer (`apps/web/src/map/zoning.ts`): pavement, island, plots (a derived plot dashed), buildings and their numbers; a click opens the plot's or building's card. The plan stays `draft` until the architect approves its islands.
- The plan's green spaces have their own "Parks and gardens" switch (same file, same card): see §4b.
- The satellite switch (Esri World Imagery) sits in the same layers menu, for the staff console only (`apps/web/public/_headers`).

## 1. Intake (once per file)

1. Copy the file to its own folder. The original is never edited.
2. Convert DWG to DXF (LibreDWG `dwg2dxf`). Record the CAD version, file size and date received in `RECEIPT.md`.
3. List every layer with its shape count and whether it is switched off (`dxfinfo.py`). **Only visible layers count**, except hidden layers we read on purpose (such as floor numbers), which must be marked as hidden wherever we use them.

## 2. Layer map (once per file, confirmed by a person)

Every council draws differently, so each file gets a filled-in layer map before anything is extracted. For plan 101:

| Role           | Rule                                                       | Plan 101                                               |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------------ |
| Island (جزيرة) | one closed shape per block, the property line              | «حد مقسم كامل»                                         |
| Kerb           | closed shape around the island, the road edge              | «poly rods»                                            |
| Plot (مقسم)    | closed shape on a layer whose name contains «حد»           | «s' حد سكن عالي», «H حد سكن متصل», …                   |
| Building       | closed shape on a zone layer without «حد», inside one plot | «SA سكن عالي», «H سكن متصل», «Landmark», …             |
| Plot number    | the visible numbering layer                                | «أرقام المقاسم بعد التعديل2»                           |
| Floors         | text inside the plot                                       | «floor nu» (hidden)                                    |
| Building rules | the legend table, one row per zone code                    | layer «منهاج الوجائب» + «Legend»                       |
| Green spaces   | one layer per kind: closed outlines and fill patterns      | «حديقة مركزية», «sabara», «حدائق», «حدائق خاصة مشتركة» |

When a file has several numbering layers, use the one that matches the ground. Check it against independent data, such as OSM buildings named with plot numbers or council records. In plan 101 the visible numbering matched 19 of 22.

## 3. Coordinates (once per file)

1. **Find the system.** If the sheet's grid labels equal the drawing coordinates, try the Syrian systems: EPSG:22780 (stereographic, origin 34.2 N 39.15 E) and EPSG:22770 (Lambert). The right one puts the plan in the right city. If none does, the file is truly local: go to step 5.
2. **Convert** with the official EPSG conversion (Syria onshore, "(5)").
3. **Measure the shift.** Fit the plan's road centrelines (or kerbs) to real roads (`fit_offset.py`), and also fit scale and rotation (`verify_fit.py`).
4. **Accept the placement only if all of these hold:**
   - scale within ±500 ppm (0.5 m per km), and rotation under 0.05°; otherwise the file is distorted and needs control points
   - road median distance under 3 m, and 70 % or more of road points matched
   - hold-out test (fit one half, test the other) median under 3 m in all four directions
   - independent check: 80 % or more of named plots fall in the plan plot with the same number, or surveyed points agree within 3 m
   - a person looks at two islands on the satellite photo
5. **Truly local files:** take 4 or more points with known GPS positions (surveyed corners, road junctions), fit a similarity transform (shift, rotation, one scale), and report each point's error. Accept only under 3 m.
6. **Never** stretch or scale a plan to fit a photo. Plan dimensions are legal dimensions.

Plan 101 result: EPSG:22780 + shift of 33.5 m west and 27.5 m north; scale 0.99985; rotation 0.001°; road median 1.45 m; named plots 19/22.

## 4. Extracting an island (rules R1–R10, one plot number is enough to start)

- **R1** Visible layers only.
- **R2** The island is the island-layer shape that holds the plot number. If it is drawn more than once, use the largest and flag it.
- **R3** Plots are the closed plot-layer shapes inside the island.
- **R4** Plot numbers are the numbering-layer texts inside the island.
- **R5** Each plot must hold exactly one number. Zero or several numbers is a flag.
- **R6** A number with no drawn plot gets "the rest of the island" as its plot, marked _derived_, and flagged for confirmation.
- **R7** The building is the largest closed shape on a non-boundary layer fully inside the plot (under 90 % of the plot). No building is a flag.
- **R8** The zone code is the letters of the plot number (SA, H, Y, …). It selects the legend row: floors, height, setbacks.
- **R9** Setbacks are measured per side from the building to the plot line, and each side is marked street or neighbour.
- **R10** Checks: the plots must add up to the island (within 0.1 %), and the pavement is kerb minus island.
- **R10b** The kerb is the smallest kerb ring around the whole island. When that ring runs on around a neighbouring island or parking bays, the pavement is cut 15 m from the island line (plan 101 draws at most 7.5 m) and the cut is flagged.

## 4b. Green spaces (once per file, the whole plan at once)

Parks are not tied to islands, so they are extracted for the whole plan (`extract_parks.py`), with the same shift:

- **G1** One kind per green layer (plan 101: central park «حديقة مركزية», linear park along the highway «sabara», public garden «حدائق», shared private garden inside plots «حدائق خاصة مشتركة»). Tree symbols and the parking layer are not parks.
- **G2** A layer's closed outlines and its fill patterns (hatches, with their holes) are merged: often only one of the two covers a piece.
- **G3** Where two kinds overlap, the higher one wins: central > linear > garden > private. So no ground is counted twice.
- **G4** Pieces under 20 m² are dropped, and so are pieces more than 250 m from every island (stray copies drawn off the sheet) and slivers narrower than 1.5 m.
- **G4b** Private gardens belong to plots: keep them only inside islands already extracted, so they never fill a block whose plots and buildings are not on the map yet.
- **G5** Check each kind's total area against the drawing, and look at them on the satellite photo.

Plan 101 result: central 22.4 ha, linear 26.0 ha, gardens 1.6 ha; private gardens 2.4 ha inside the two extracted islands (27.7 ha in the whole plan); 237 pieces.

## 5. Flags

| Flag                                            | Blocks publishing?                                         | Who decides               |
| ----------------------------------------------- | ---------------------------------------------------------- | ------------------------- |
| number in no plot, or plot with 0 or 2+ numbers | yes                                                        | architect                 |
| derived plot (no boundary drawn)                | yes, until confirmed                                       | architect                 |
| no building in a plot                           | no, if the plot is meant to be empty (garden, school yard) | architect                 |
| island drawn twice                              | no (largest used), but reported                            | data team                 |
| plots do not add up to the island               | yes                                                        | data team, then architect |
| setback below the legend rule                   | no, reported                                               | architect                 |
| floors read from a hidden layer                 | no, reported                                               | —                         |

## 6. Each island's life

`extracted` → `flagged` (if any) → `reviewed by the architect` → `approved` → `published to the GIS`. Only approved islands go on the map. Each shape keeps: plan number, island, plot number, zone, areas, setbacks, rules, source file, extraction date, shift used, and review status.

## 7. Never

- edit the source file
- use a hidden numbering without evidence
- scale to fit imagery
- publish an island that is not approved
- upload plan data to OpenStreetMap or any public server
