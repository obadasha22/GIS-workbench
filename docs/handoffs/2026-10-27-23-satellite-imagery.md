# Handoff: 2026-10-27 Satellite imagery (EOxCloudless 2025) and Overture businesses on the map

Branch: `obada/satellite-imagery` (from `obada/integration` `1773d8b`), fast-forwarded into
`obada/integration`, which was pushed on 2026-10-27 at the owner's request (not `main`).
Author/agent: Claude Code (Claude Opus 5.5) in the owner's session, in the `../GIS-integration`
worktree.

## Changes

- Satellite imagery, self-hosted like the rest of the basemap:
  - `scripts/basemap/build-imagery.mjs` (`pnpm build:imagery [--dry-run]`) downloads the
    EOxCloudless 2025 tiles that touch the region (z0–13), plus z14 over Damascus and the
    Ghouta (`detail.bbox` in `sources.json`, the map's opening view), and packs the JPEGs EOX
    serves, unchanged, into `apps/web/basemap/imagery.pmtiles` (33.86 MiB, 2,724 tiles) with
    `imagery.meta.json`. Downloads are cached under `.cache/basemap/imagery`, four at a time,
    retried, and checked for the JPEG signature. The script refuses an archive over 90 MiB.
    The app never calls EOX. The data is static, not part of the quarterly refresh.
  - `tiles.mjs`: an `imagery` archive profile (raw `jpg`, optional, unpacked to
    `public/basemap/imagery`, ignored by git) and `tilesTouching()`, which keeps only the tiles
    holding a vertex of the region or a corner inside it (about 4,900 → 2,724 tiles).
  - `style-quality.mjs`: two raster sources, `imagery` (z0–13, region bounds) and
    `imagery-detail` (z14 only, detail bounds, so z14 never requests blank tiles outside
    Damascus), drawn right above the hillshade and hidden by default, with the EOX attribution.
    The credit shows only while the layer is on.
  - `basemap.ts`: `basemap://imagery/...` reads the JPEG only when
    `/basemap/imagery/index.json` lists the tile; otherwise it returns a 1×1 transparent PNG,
    so the static host's SPA page is never decoded as a tile.
  - `map-layers.ts`: a "Satellite imagery" / "صور فضائية" switch at the top of the Map layers
    menu (off by default, saved like the others). While it is on, the basemap fills that draw
    above it (water, aeroway, road areas, building shadow and buildings) are hidden; roads,
    names, boundaries and the user's layers stay on top.
- Overture businesses on the map:
  - `build-search.mjs` also writes `apps/web/public/data/businesses.geojson` (1,399 points,
    274 KB): Overture places kept by the search merge (no OCHA, OSM or GeoNames entry already
    names them), minus points shared by three or more places (pages without an address sit on
    one city point; one Damascus point holds about 200) and entries under 0.7 confidence,
    which are often in the wrong category. Search still lists all of them.
  - `style-quality.mjs`: `business-major` (z15: landmarks, government, hospitals, schools,
    worship, hotels, stations...) and `business` (z16: shops, cafés, offices...) symbol layers
    below the OSM POIs, with bundled sprite icons per kind (`BUSINESS_ICONS`) and the dark
    palette. Airports and museums wait until z16 because Overture files nearby restaurants
    under those kinds.
  - `MapCanvas.tsx`: the businesses source loads one zoom before it draws (z14). Clicking a pin
    names it, its kind (falling back to the search kind names) and "Source: Overture Maps"
    (`identify.ts`, `identify.sources.overture` in both locales).
- Tests: style (imagery sources and order, business icons and filters, no stacked points),
  tile profile and `tilesTouching`, the `basemap://imagery` protocol with a missing tile, the
  satellite switch, and identifying a business.

## Verification

- `pnpm test`: web 71, API 11, shared 12 passed. `pnpm typecheck` passed. `pnpm build`
  passed; `apps/web/dist` has 9,948 files (Workers Free allows 20,000) and 103 MB.
- `pnpm run test:basemap`: 54 passed (including `applyBasemapQuality` reproducing the
  committed style).
- `node scripts/basemap/unpack-tiles.mjs`: unpacked 2,724 imagery tiles; the other archives
  matched.
- Built-in Chromium, Arabic, light theme, desktop width: the switch shows the satellite layer
  over the region with roads and names on top; the z14 detail tiles load over Jaramana
  (HTTP 200); a hotel search result shows its card with the Overture source; hotel and school
  business icons draw at street zoom. No console errors.
- Not checked in a browser: clicking a business pin (covered by the unit test only; the pane's
  screenshots were cropped), English, dark theme and phone widths with the satellite layer.
  Real iPhone Safari is unverified as before.
- `pnpm e2e` (desktop and mobile Chromium, local dev server): 28 passed, including the
  layers menu with the new switch.

## Risks and next steps

- Licence: EOxCloudless is CC BY-NC-SA 4.0, non-commercial only, attribution required. The
  owner decided on 2026-10-27 that the platform is free now and paid later, so a commercial
  EOX licence or other imagery is needed before anything is charged.
- Detail: about 10 m per pixel. Fine for districts and farmland; too coarse to trace city
  plots (a 20 m plot is two pixels). Parcel tracing needs sub-metre imagery or owners' plans.
- The repository grows by 34 MiB with the archive.
- Roads keep their map colours over the photo; a lighter "hybrid" road style is for the
  basemap picker work (DeepSeek wave 2).
- A few Overture places still carry a wrong kind; the map shows them under that kind.
- Product direction changed on 2026-10-27 (owner): a land and real-estate platform (parcels,
  ownership classes, sale/rent/project listings, a back office for the data team and a public
  portal). `docs/PROJECT_BRIEF.md` needs updating with the team before that work starts.
- Next: phase branches start from `obada/integration` (or `main` once it is merged there,
  which needs owner approval).
