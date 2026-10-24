# Handoff: 2026-10-24 map overhaul — raster land cover, terrain, palette, dark map, layers menu

Branch: `obada/map-overhaul`, based on `feat/overture-places` (`f30f036`, local, not pushed),
not pushed. Commits: `a9b6507` (plan), `37b975c` (rasters and palette), `b1d5592` (style
tests), `a94114e` (layers menu, dark map, contours, 3D buildings), `9e1005c` (menu focus) and
the commit that adds this record. Author/agent: Claude Code (Claude Opus 5.5), orchestrating
OpenCode workers (DeepSeek v4.1 Flash, GLM 5.3 Flash, MiniMax M3.1 Flash) overnight at the
owner's request; every worker diff was reviewed, corrected and verified here. Work happened
in a separate worktree (`../GIS-map-overhaul`), so the uncommitted editor fixes of
`fix/editor-bugs` in the main checkout were not touched.

## Changes

- Why: the owner reported pixelated and unclear areas, weak colours and layers, and asked for
  a more real, faster and lighter map with more layers and detail. The plan is
  `docs/MAP_OVERHAUL_PLAN.md`.
- Land cover: ESA WorldCover 2021 v200 is now rendered from the cached 10 m tiles into 512 px
  WebP raster tiles (z6–z11, mode resampling, 2×2 averaging and a light blur so class edges
  blend) by `scripts/basemap/raster_tiles.py` and `build-landcover.mjs`:
  `apps/web/basemap/landcover.pmtiles` (333 tiles, 1.11 MiB) with `landcover.meta.json`. The
  3.4 MB ~100 m GeoJSON that drew as stair-stepped blocks, and `worldcover.py`, are removed.
- Terrain: Tilezen Terrain Tiles (Terrarium PNG on the AWS Open Data registry; SRTM, GMTED2010,
  ETOPO1) for z5–z11 over the region's bounding box, re-encoded as lossless WebP by
  `build-terrain.mjs` (`pnpm build:terrain`): `apps/web/basemap/terrain.pmtiles` (334 tiles,
  7.09 MiB) with `terrain.meta.json` and a `sources.json` entry. Downloaded once at build time;
  the app never calls AWS. Static data, not part of the quarterly refresh.
- Serving: `unpack-tiles.mjs` and `tiles.mjs` unpack all three archives before dev and build
  into `apps/web/public/basemap/{tiles,landcover,terrain}/` (git-ignored), each with its own
  index and skip-when-unchanged check; a missing raster archive only warns. The
  `basemap://` protocol in `basemap.ts` also serves `basemap://landcover|terrain/z/x/y` from
  those folders. New `apps/web/public/_headers`: one-day cache with a week of
  stale-while-revalidate for `/basemap/*` and `/data/*`.
- Style (`scripts/basemap/style-quality.mjs`, regenerated `style.json`, idempotent): raster
  `landcover-baseline` (fades out from z13 to z16), an `igor` hillshade above land use and
  below water and roads (sand moved under it: here sand is inland desert), a warmer neutral
  palette with quieter roads, minor-road casings one zoom later, a building shadow from z15,
  a hidden `building-3d` extrusion (real heights where `height_known`, otherwise 6 m), lower
  OSM land-cover opacities, label halos, and `metadata["gis:dark"]` with the dark palette.
- Interface: a "Map layers" button in the map controls opens switches for terrain shading,
  land cover, contour lines and 3D buildings (`MapLayersMenu.tsx`, state in
  `map/map-layers.ts`, saved as `gis.mapLayers` in browser storage). Strings are under
  `map.basemapLayers` in both locale files; `map.layers` stays the editing panel's heading so
  the uncommitted `WorkspacePanel.tsx` edits on `fix/editor-bugs` keep working.
- Dark map: `map/map-theme.ts` swaps paint values when `<html>` gains or loses `dark`
  (`setPaintProperty`, no style reload, drawings stay), including the region mask and boundary
  overlays drawn by `MapCanvas.tsx`.
- Contours: `map/contours.ts` builds contour lines from the same terrain tiles with
  `maplibre-contour` 0.1.1 (new exact dependency in `apps/web`, no dependencies of its own),
  loaded on first use as a separate 30 KB chunk; labels in metres follow the language.
- `MapCanvas.tsx` gained 13 lines (imports, install/cleanup calls, label refresh) and lost the
  old land-cover source id; `MapWorkspace.tsx` is untouched.

## Verification

- `pnpm test`: shared 12, API 11, web 53 passed. `pnpm typecheck` passed.
- `pnpm run test:basemap`: 49/49 passed (new: raster sources same-origin with bounds, layer
  order, valid dark-palette properties, idempotent style, ascending zoom stops, tile ranges,
  raster unpacking).
- MapLibre's style validator on the generated style: 0 errors (an earlier worker version had
  three duplicate zoom stops that blanked the map; fixed and covered by a test).
- `pnpm build` passed: 7,221 files, 63 MB (6,553 files and 56 MB before). Main chunk
  2,075 KB (557 KB gzip); contours are a separate 30 KB chunk.
- `pnpm e2e` (local desktop and mobile Chromium): 18/18 passed on the final run. An earlier
  run failed 2/18 on the old land-cover test, which queried GeoJSON features; it now checks
  the raster tiles. New: `e2e/layers.spec.ts` (menu, saved state, Esc focus, dark map).
- Built-in Chromium on the dev server, light and dark: Ghouta z11.5, Zabadani z10.5, central
  Damascus z13.5, the Old City z16.5 (2D and 3D at 50° pitch), contour lines with labels on
  Qasioun z13, the menu at 375 px in English and Arabic (RTL, opens on the mirrored side). No
  console errors.
- First phone view (dev server, 375×812): about 0.8 MB of map data — GeoJSON 274 KB, vector
  tiles 18 KB, land cover 8 KB, terrain 176 KB, style 150 KB (dev StrictMode fetches it twice).
  The previous record measured about 4.1 MB of GeoJSON alone for that view.
- Handoff checks: see the commit that adds this record.
- Not run: real iPhone Safari, Firefox, WebKit, a production deployment, the refresh workflow.

## Risks and next steps

- The repository grows by about 8.2 MiB (two raster archives) and loses the 3.4 MB GeoJSON;
  neither archive changes in the quarterly refresh.
- Terrain Tiles' attribution lists its sources by link; check the credit wording satisfies
  the owner. The credits line is longer on phones.
- 3D buildings with unknown heights use a uniform 6 m; that is a display default, not data.
- Contour lines come from ~30–90 m elevation data: fine for orientation, not for engineering.
- `HANDOFF.md` will conflict with `fix/editor-bugs` and `feat/overture-places` when they
  merge; keep every bullet.
- Next: the owner reviews the map; pushing `obada/map-overhaul` (and `feat/overture-places`
  under it) needs the owner's approval. Follow-ups in the plan: Overture places as a map
  layer, boundaries and GeoNames labels as vector tiles, optional 3D terrain.
