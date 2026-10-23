# Map overhaul plan (2026-10-24)

Owner's request: the map's colours, layers and some pixelated or unclear areas need work;
make the map more real, faster and lighter, and add layers and detail. Branch
`obada/map-overhaul` (from `feat/overture-places`, not pushed). The project brief, AGENTS.md
and the decision log still apply: free tiers only, no requests outside the app's origin,
Arabic first with RTL, interface text only from `ar.json`/`en.json`, code and comments in
English, no Google data.

## What is wrong today (seen in the browser, 2026-10-24)

1. **Pixelated land cover.** The ESA WorldCover baseline is a 3.4 MB GeoJSON of ~84–100 m
   grid polygons (`apps/web/public/data/landcover/worldcover-2021-v200-100m.geojson`). From
   z10 to z13 it shows as stair-stepped blocks and speckle (Ghouta, Zabadani), and it is the
   biggest download of the first view (about 4.1 MB GeoJSON in total).
2. **Flat terrain.** There is no relief. The Anti-Lebanon, Qasioun and Qalamoun look like
   the desert; the map reads as a diagram, not a place.
3. **Loud, generic colours.** Liberty's saturated yellow road network dominates z9–z13;
   the land is a cold beige; parks and the baseline greens fight each other.
4. **Buildings look cut out.** At z15+ buildings are flat grey with no depth; there is no 3D
   option.
5. **No dark map.** The interface has a dark theme, the map stays light.
6. **Few map layers to choose from.** Only the administrative boundaries can be switched.

## Target

A calm, natural cartography: warm paper land, soft natural land cover that blends instead
of stepping, shaded relief that makes the mountains read, quiet roads with a clear
hierarchy, crisp labels, depth on buildings, a matching dark map, and a small layers menu.
Less to download on the first view, not more.

## Data contract (shared by every phase)

| Item             | Archive (committed)                     | Served at (unpacked, git-ignored)                    | Format                                         |
| ---------------- | --------------------------------------- | ---------------------------------------------------- | ---------------------------------------------- |
| Basemap (exists) | `apps/web/basemap/damascus-rif.pmtiles` | `apps/web/public/basemap/tiles/`                     | MVT via `basemap://`                           |
| Land cover       | `apps/web/basemap/landcover.pmtiles`    | `apps/web/public/basemap/landcover/{z}/{x}/{y}.webp` | 512 px lossy WebP, z6–z11                      |
| Terrain (DEM)    | `apps/web/basemap/terrain.pmtiles`      | `apps/web/public/basemap/terrain/{z}/{x}/{y}.webp`   | 256 px Terrarium-encoded lossless WebP, z5–z11 |

- Raster archives cover every tile of the region's bounding box at each zoom (no holes, so
  no 404s and no console errors); sources set `bounds` to that box. Land-cover pixels outside
  the union may be transparent; the existing `region-mask` layer covers the outside anyway.
- Style ids: sources `landcover-raster` and `terrain-dem`; layers `landcover-baseline`
  (raster, replaces the GeoJSON fill, keeps its id and its place right after `background`),
  `hillshade` (above land cover and landuse, below water and roads), `building-shadow`
  (under `building`), `building-3d` (fill-extrusion, hidden by default), `contour-lines` and
  `contour-labels` (added at runtime, hidden by default).
- Size budget: land cover ≤ 6 MB, terrain ≤ 8 MB. If terrain is over budget, round elevations
  to whole metres (Terrarium blue channel = 0) before encoding, then drop z11 as a last resort.
- Sources and licences go in `scripts/basemap/sources.json` with the same fields as the other
  entries, and in `apps/web/public/data/README.md`:
  - Land cover: the existing `worldcover` entry (ESA WorldCover 2021 v200, CC BY 4.0), now
    rendered from the cached 10 m tiles instead of the vectorized GeoJSON.
  - Terrain: Mapzen/Tilezen Terrain Tiles on the AWS Open Data registry,
    `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, attribution
    `<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles</a> (SRTM, GMTED2010, ETOPO1)`.
    Downloaded once at build time and committed; the app never calls AWS.

## Phase 1 — data and style pipeline (worker packet 1)

### 1.1 Land-cover raster tiles

- New `scripts/basemap/raster_tiles.py` (Python 3.11, numpy + rasterio only; there is no PIL
  or scipy) with a `landcover` subcommand:
  - Inputs: the cached 10 m WorldCover GeoTIFFs listed in `sources.json` (`ensureSource`
    paths under the cache), the union GeoJSON `apps/web/public/data/damascus-rif-union.geojson`.
  - For every Web Mercator tile (512 px) of z6–z11 over the union's bounding box: read the
    sources through `rasterio.vrt.WarpedVRT` (EPSG:3857) at 2× the tile size with
    `Resampling.mode`, map classes to RGB floats, average 2×2 down to 512 px, then apply a
    light separable blur (radius ≈ 1 px, numpy) so class edges blend instead of stepping.
  - Natural light palette (RGB): tree cover `#b5d19a`, shrubland `#c9d5a3`, grassland
    `#d5e2b2`, cropland `#e7e0b4`, built-up `#dcd5ca`, bare/sparse `#ece2cb`, water
    `#a9cde1`, wetland `#bcd8ca`, anything else transparent.
  - Write WebP (quality ≈ 80) through GDAL's WEBP driver (`rasterio` `MemoryFile`) into
    `<cache>/work/landcover-tiles/{z}/{x}/{y}.webp`, plus a JSON summary (tile count, bytes).
- `scripts/basemap/build-landcover.mjs` keeps finding Python the same way (pyenv in the cache,
  `WORLDCOVER_PYTHON`), runs the subcommand, then packs the tiles into
  `apps/web/basemap/landcover.pmtiles` with `writeArchive` from `tiles.mjs` (tile type WebP,
  `tileSize` 512 in metadata, attribution in metadata) and writes a provenance sidecar
  `apps/web/basemap/landcover.meta.json` (source tiles + checksums, palette, zooms, count,
  bytes, sha256).
- Remove the served GeoJSON baseline (`apps/web/public/data/landcover/`) and the vectorizing
  path of `worldcover.py` that only produced it; keep anything else that is still used.
  Update every reference (style pipeline, `MapCanvas.tsx` source lists such as
  `landcover-baseline` in its start-up sources, tests, README).

### 1.2 Terrain tiles

- New `scripts/basemap/build-terrain.mjs` (`pnpm build:terrain`):
  - Downloads the Terrarium PNG tiles z5–z11 for the union's bounding box into
    `<cache>/terrain/{z}/{x}/{y}.png` with the existing `retry`/`pool` helpers (skip files
    already cached, 4–6 in parallel, polite user agent), then runs
    `raster_tiles.py terrain` which re-encodes each PNG as lossless WebP (GDAL WEBP driver,
    `LOSSLESS=TRUE`) into `<cache>/work/terrain-tiles/`, then packs
    `apps/web/basemap/terrain.pmtiles` (tile type WebP, metadata: encoding `terrarium`,
    tileSize 256, attribution) and `apps/web/basemap/terrain.meta.json`.
- Terrain is static data: it is not part of the quarterly refresh workflow.

### 1.3 Unpacking and serving

- Generalize `scripts/basemap/unpack-tiles.mjs` and the helpers in `tiles.mjs` so dev and
  build unpack all three archives, each into its own folder with its own `index.json`
  (archive sha256 + count) and the same skip-when-unchanged logic. Raster tiles are written
  as-is (no gzip); vector tiles keep today's behaviour.
- `.gitignore`: add `apps/web/public/basemap/landcover/` and `apps/web/public/basemap/terrain/`.
- New `apps/web/public/_headers` (Cloudflare static assets): `Cache-Control: public,
max-age=86400, stale-while-revalidate=604800` for `/basemap/*` and `/data/*`; nothing else.

### 1.4 Style (`scripts/basemap/style-quality.mjs`, regenerated `apps/web/public/basemap/style.json`)

- `landcover-baseline`: raster layer on `landcover-raster` (tiles
  `/basemap/landcover/{z}/{x}/{y}.webp`, tileSize 512, minzoom 6, maxzoom 11, bounds),
  `raster-resampling: linear`, `raster-fade-duration: 0`, opacity 0.9 up to z11 → 0.6 at
  z13 → 0.25 at z15 → 0 at z16.
- `hillshade`: on `terrain-dem` (`raster-dem`, tiles `/basemap/terrain/{z}/{x}/{y}.webp`,
  `encoding: terrarium`, tileSize 256, minzoom 5, maxzoom 11, bounds). Use the strongest
  method MapLibre 6.14 supports (check `hillshade-method` in
  `node_modules/maplibre-gl` types; prefer `multidirectional` or `igor`), shadow
  `rgba(74,60,40,0.45)`, highlight `rgba(255,252,245,0.35)`, accent `rgba(90,75,55,0.25)`,
  exaggeration 0.55 at z5 → 0.4 at z11 → 0.2 at z14 → 0 at z16.
- If relative tile URLs do not work for raster sources in MapLibre, register a protocol the
  same way `registerBasemapProtocol` does; do not hard-code a host.
- Light palette (replace Liberty's colours, keep its structure and widths):
  - background / land `#f4f0e8`; residential `#ece6dc`; commercial/retail `#efe5de`;
    industrial `#e8e3e8`; school/hospital/university keep a faint tint of their current hue.
  - park/grass `#d6e6c1`, wood `#c2d8a6`, scrub `#d3ddb2`, farmland `#ede8cc` (lower the OSM
    landcover opacities so they sit over the raster without speckle), sand/bare `#efe5cd`,
    rock `#e4ded3`.
  - water `#a9cde1`, waterways `#8dbad6`, water labels `#4f7f9e`.
  - roads: motorway `#f1b46e` / casing `#d38f48`; trunk & primary `#f7d48c` / `#d8ae5e`;
    secondary & tertiary `#fdf6dc` / `#d3c5a4`; minor & service `#ffffff` / `#dbd4c7`; paths
    `#b8ac99`. Start minor roads one zoom later than today at z11–z12 so the overview is not a
    yellow mesh.
  - rail `#a49f97`; buildings fill `#ddd7cd`, outline `#c5beb2`; `building-shadow` is the
    same source with `fill-translate` [1.5, 1.5] px (scaled up a little by zoom),
    `rgba(90,80,65,0.18)`, from z15.
  - labels: places `#3a352f` with halo `#f7f4ee` (halo width ≥ 1.4), road names `#5d564e`,
    keep POI icon colours.
- `building-3d`: fill-extrusion from `openmaptiles`/`building`, minzoom 14, visibility
  `none`; height from the building's real height properties when present (check
  `scripts/basemap/buildings.mjs` and the OpenMapTiles schema: `render_height`,
  `render_min_height`, `height_known`), otherwise a modest default (6 m) — never present the
  default as data. Opacity 0.85, colour as buildings.
- Dark palette: write `style.metadata["gis:dark"] = { "<layer id>": { "<paint property>":
value } }` for every layer whose colours change in dark mode (background, land use and
  cover, water, roads and casings, buildings, labels and halos, hillshade colours, land-cover
  raster `raster-brightness-max` ≈ 0.42 / `raster-saturation` ≈ -0.35). Dark tones: land
  `#1c2024`, residential `#22272c`, parks `#22302a`, wood `#243426`, farmland `#262a24`,
  water `#14304a`, waterways `#2b5677`, buildings `#2d3338` / outline `#3a4147`, motorway
  `#a5713d`, primary `#87703f`, secondary `#4a4e54`, minor `#3a3f45`, casings `#15181b`,
  labels `#d8dde2` with halo `#15181b`, hillshade shadow `rgba(0,0,0,0.55)`, highlight
  `rgba(255,255,255,0.06)`. The app's own overlays (boundaries, drawing, search) keep their
  colours unless they become unreadable.
- Low-zoom declutter: fewer POIs below z15, village labels from z11, keep capitals and towns.
- Attribution: the terrain credit joins the credits control; check it still fits on a phone.

### 1.5 Tests (Phase 1)

- Update `scripts/basemap/style.test.mjs`, `apps/web/src/map/basemap.test.ts` and any other
  test that referenced the GeoJSON baseline.
- New tests: tile-range maths for the bounding box (count per zoom, no holes), the
  unpacker's skip logic for raster archives, the style has the new sources/layers in the
  right order with bounds, every `gis:dark` key names an existing layer and a paint property
  that layer type supports, no style URL points outside the origin.

## Phase 2 — interface (worker packet 2)

Rule: `MapCanvas.tsx` and `MapWorkspace.tsx` also have uncommitted editor fixes on another
branch. Keep edits there to a few lines (calling new modules); put the logic in new files.

- `apps/web/src/map/map-theme.ts`: on load, remember the light value of every property listed
  in `gis:dark`; apply dark values when `<html>` has class `dark` (see `src/lib/theme.ts`),
  restore when it is removed (MutationObserver), without reloading the style or touching
  drawings.
- `apps/web/src/map/map-layers.ts`: a typed list of switchable layers and their layer ids:
  terrain shading (`hillshade`, on), land cover (`landcover-baseline`, on), contour lines
  (`contour-lines`, `contour-labels`, off), 3D buildings (`building-3d`, off; turning it on
  eases the pitch to 50° if it is flat, turning it off eases back to 0°), administrative
  boundaries (existing toggle; keep its behaviour and test ids). State persists in
  `localStorage` (`gis.mapLayers`, wrapped in try/catch).
- Contours: add `maplibre-contour` (pin an exact version that supports MapLibre 6) and build
  contour lines from `/basemap/terrain/{z}/{x}/{y}.webp` (absolute URL from
  `location.origin`, Terrarium encoding, maxzoom 11). Intervals: z11 200 m (major 1000), z12
  100/500, z13 50/250, z14+ 20/100. Thin brown lines (`#a08a6a`, dark `#6b5c46`), majors
  bolder, labels on majors in metres; the unit text comes from the locale files
  (`map.layers.metres`), numbers formatted for the current language.
- Layers menu: a "Layers" button in `components/MapControls.tsx` (lucide `Layers` icon)
  opening a small panel of switches (role `menuitemcheckbox` or a labelled checkbox list),
  Esc and outside click close it, focus returns to the button, logical CSS properties for RTL,
  works at 375 px, keeps the existing boundaries button working.
- Strings in both `ar.json` and `en.json` under `map.layers.*` (Arabic first, natural
  wording): الطبقات / Layers, تظليل التضاريس / Terrain shading, الغطاء الأرضي / Land cover,
  خطوط الكنتور / Contour lines, مبانٍ ثلاثية الأبعاد / 3D buildings, م / m.
- E2E `e2e/layers.spec.ts` (desktop and mobile projects): open the menu, switch contours on
  and the land cover off, check layer visibility through `window.__gisMap` on the dev server,
  switch the theme and check the map background changes, no console errors.

## Phase 3 — verification and polish (Claude)

- Run `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm run test:basemap`, `pnpm e2e`,
  handoff checks; compare transfer sizes of the first view before/after (Network panel).
- Browser review at z8, z11 (Ghouta), z13 (city), z16 (Old City), z11 (Zabadani mountains),
  light and dark, Arabic and English, 375 px and desktop; screenshots in the handoff.
- A second model reviews the diff; fix what is real.

## Not in this round (proposed follow-ups)

- Overture places drawn as a map layer (quality and licence questions; it is search-only).
- Moving boundaries and GeoNames labels from GeoJSON into vector tiles.
- Full 3D terrain (`setTerrain`): heavier on phones and awkward for drawing; maybe later as
  an option.
- Satellite imagery: no free source that keeps every request on our origin.
