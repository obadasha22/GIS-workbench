# Drone imagery (OpenAerialMap)

Councils and volunteers fly small drones over a neighbourhood and publish the orthophoto on
[OpenAerialMap](https://map.openaerialmap.org) (OAM). The map shows these sets over the
satellite photo, from z16 to z21 (about 6 cm per pixel), whenever the satellite switch is on.
The app never calls OAM: `pnpm build:drone` downloads each set once and packs every set into
`apps/web/basemap/drone.pmtiles`, which is committed and unpacked before `dev` and `build`.

Today there is one set: the Douma Local Council pilot (24 December 2025, 2.9 cm, CC BY 4.0).

## Add a council set

1. Ask the council or pilot to upload the GeoTIFF to OAM under **CC BY 4.0** (the build
   refuses any other licence; CC BY-NC cannot be used once the platform charges).
2. Find the image's id in the OAM catalogue for the region:
   `https://api.openaerialmap.org/meta?bbox=35.8,32.6,39.2,34.3`. Open
   `https://api.openaerialmap.org/meta/<id>` and copy from `results`:
   `properties.tms`, `geojson` (the footprint ring), `acquisition_start`, `gsd`, `provider`,
   `properties.sensor` and `properties.license`.
3. Add an entry to `sets` in `scripts/basemap/drone-sets.json`, after the older sets (later
   sets are drawn over earlier ones where they overlap). `id` is lowercase with dashes, such
   as `harasta-2026-05`; `attribution` must name the provider and OpenAerialMap. Leave out
   personal contact details.
4. Check the tile count, then build:

   ```sh
   pnpm build:drone --dry-run
   pnpm build:drone
   node scripts/basemap/apply-style-quality.mjs
   pnpm test:basemap
   ```

   The build needs Python with numpy and rasterio (see the message it prints when they are
   missing). It stops when the archive passes 40 MiB; lower the top zoom in `zooms` if so.

5. Check the new area in the app with the satellite switch on, then commit
   `drone-sets.json`, `apps/web/basemap/drone.pmtiles`, `drone.meta.json` and `style.json`.

## Budget

Every zoom level holds about four times the tiles of the one before it. Douma's
550 × 510 m pilot takes about 1,550 tiles at z16–z21. Unpacked tiles count towards the
Worker's 20,000-file limit (`pnpm test:basemap` checks the total), and every committed
megabyte stays in the repository history, so large sets may need a lower top zoom.
