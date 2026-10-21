# Boundaries: Damascus and Rif Dimashq governorates

The platform's map scope is the Damascus Governorate plus the Rif Dimashq (Rural Damascus)
Governorate. Their boundaries come from the official humanitarian Common Operational
Dataset for administrative boundaries (COD-AB) for Syria.

> **These are humanitarian administrative boundaries for operational and analytical use.
> They are not legal, cadastral or official determinations of any boundary**, and they must
> not be presented as such. Parcel or ownership work needs its own authoritative sources.

## Source

| Item              | Value                                                                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Dataset           | [Syrian Arab Republic - Subnational Administrative Boundaries](https://data.humdata.org/dataset/cod-ab-syr) (HDX `cod-ab-syr`)                |
| Publisher         | OCHA Field Information Services Section (FISS), with HDX                                                                                      |
| Contributor       | OCHA Syria (ROSC)                                                                                                                             |
| Original source   | United Nations Cartographic Section (UNCS) and partners                                                                                       |
| Licence           | [Creative Commons Attribution for Intergovernmental Organisations (CC BY-IGO 3.0)](https://creativecommons.org/licenses/by/3.0/igo/legalcode) |
| Dataset version   | `v02`                                                                                                                                         |
| Valid on          | 2020-12-17 (field `valid_on`; "valid for use by the humanitarian community")                                                                  |
| Reviewed          | 2024-04-01 ("reviewed for accuracy and completeness", per HDX)                                                                                |
| Resource modified | 2026-01-26 (HDX `last_modified` of the GeoJSON resource)                                                                                      |
| Retrieved         | 2026-10-18                                                                                                                                    |
| File              | `syr_admin_boundaries.geojson.zip`, member `syr_admin1.geojson`, CRS84                                                                        |
| SHA-256           | `448f0603d6c2866c095bf684ba7c7d3875656a3a145a7bba1cd5516ffcf7ee29`                                                                            |

HDX lists 1960-01-01 as both "boundaries created by the source" and "last edit before
publishing"; the creation date of the underlying lines is therefore effectively unknown.

The pinned URL, checksum and dates live in `scripts/basemap/sources.json`, and a copy of
the provenance is written next to the data in `apps/web/public/data/damascus-rif-source.json`.

## Selected features

The script selects ADM1 features by P-code and fails unless exactly one feature matches each.

| P-code | `adm1_name` (EN) | `adm1_name1` (AR) | `area_sqkm` (source) | Geometry                                     |
| ------ | ---------------- | ----------------- | -------------------- | -------------------------------------------- |
| `SY01` | Damascus         | دمشق              | 116.68               | Polygon, 1 ring, 1,352 positions             |
| `SY03` | Rural Damascus   | ريف دمشق          | 26,262.19            | Polygon, outer ring 2,329 positions + 1 hole |

The UI shows the source names. The English source name of SY03 is "Rural Damascus"; the
project also calls it Rif Dimashq.

## Method

`node scripts/basemap/prepare-boundaries.mjs` (dependencies: `fflate`) does the following:

1. Downloads the pinned GeoJSON archive into `.cache/basemap/cod-ab/` (git-ignored) and
   verifies its SHA-256. A changed upstream file stops the script; review a new release and
   update `sources.json` deliberately.
2. Checks the CRS, selects `SY01` and `SY03`, requires English and Arabic names
   (`lang`=`en`, `lang1`=`ar`), and checks that every ring is closed, has at least four
   positions and lies within Syria's envelope.
3. Keeps the geometry exactly as published: **no simplification, reprojection or rounding**.
   Polygon/MultiPolygon type, every part and every hole are preserved.
4. Builds the union. In this release Damascus is an enclave: the Damascus ring is identical,
   vertex for vertex, to the single hole of Rif Dimashq (1,351 distinct positions shared).
   The union is therefore built exactly by removing that hole, which introduces no new
   coordinates. If a future release breaks this topology the script fails instead of
   producing an approximate union.
5. Writes:
   - `apps/web/public/data/damascus-rif-adm1.geojson`: the two features with selected source
     fields (`adm1_pcode`, names, `valid_on`, `version`, `area_sqkm`, `center_lat/lon`, ...).
   - `apps/web/public/data/damascus-rif-union.geojson`: the union (one Polygon).
   - `apps/web/public/data/damascus-rif-source.json`: provenance and the union bounding box.

Union bounding box (west, south, east, north):
`35.81552861000006, 32.66404023200005, 39.12533184800003, 34.241510392000066`.

## Districts, sub-districts and neighbourhoods

The same pinned archive also provides `syr_admin2.geojson`, `syr_admin3.geojson` and
`syr_neighborhoods.geojson`. The script keeps the features whose `adm1_pcode` is `SY01` or
`SY03`, checks their rings and Arabic/English names, removes stray underscores from names,
and fails unless it finds exactly **10 districts, 37 sub-districts and 100 neighbourhood
areas** (a changed release must be reviewed). Geometry is unsimplified. Damascus is a single
district and sub-district identical to the governorate, so only Rif Dimashq's units are drawn
and labelled. The neighbourhood areas are dated 2016 and cover mostly Damascus city.

## How the platform uses it

- **Basemap clipping:** the OSM extract is clipped to the union buffered by 2 km
  (`scripts/basemap/build-basemap.mjs`); the buffer keeps features that cross the edge.
- **Display:** an edge mask in the background colour covers everything outside the union,
  so the buffer and ragged tile edges are never visible. The camera is limited to the union
  bounding box plus a margin. Both governorate outlines are drawn with Arabic/English names,
  with district lines from z7, sub-district lines from z9 and neighbourhood outlines from z13,
  all under the boundaries toggle. OpenStreetMap's own admin lines (levels 2–6) are hidden so
  no line is drawn twice; disputed lines stay.
- **Validation:** saved, edited and imported geometries must have every vertex inside the
  union (boundary included).

## Known limits

- Humanitarian, not legal or cadastral; positional accuracy is not documented by the source.
- OpenStreetMap features (roads, place areas, OSM's own administrative boundaries) were
  surveyed independently and can disagree with these lines near the edges.
- The earlier `syria-ADM0/ADM1` files from geoBoundaries (2017) used a different source mix;
  their edges do not exactly match COD-AB.
- Any boundary change in a later COD-AB release requires re-running the script and reviewing
  the diff; nothing updates automatically.

## Attribution

Show on the map: "Boundaries: OCHA COD-AB (UNCS and partners), CC BY-IGO 3.0".
