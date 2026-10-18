# Handoff: Damascus + Rif Dimashq self-hosted basemap, phase 1

Date: 2026-10-18 (Asia/Damascus).
Branch: `feat/damascus-rif-basemap` (local; pushed only with the owner's approval, then
delivered by pull request to `main`). Author/agent: Claude Code (Claude Opus 5.5), working
with Yousef.

## Changes

- Scope is back to the Damascus and Rif Dimashq governorates (owner decision). The branch
  builds on `cce30e3`: `27cc8fb` (COD-AB boundaries, `docs/BOUNDARIES.md`) and `be3b68a`
  (osmium + Planetiler pipeline) came from the previous session.
- `f105d1d`: owner chose option 3 for generated files. Committed
  `apps/web/basemap/damascus-rif.pmtiles` (9.86 MiB, 5,757 tiles z0-14) with the Liberty
  style, sprites and 768 Noto Sans glyph files. `scripts/basemap/unpack-tiles.mjs` runs
  before `dev` and `build` in `apps/web` and writes the git-ignored gzip z/x/y tiles and
  `tiles/index.json`; shared helpers moved to `scripts/basemap/tiles.mjs`.
- `0b1ccc5`: `apps/web/src/map/basemap.ts` registers MapLibre's `basemap://` protocol
  (index lookup, empty tile when absent, gzip check `1f 8b` and `DecompressionStream`) and
  loads the style with absolute glyph/sprite URLs and `name:ar`/`name:en` labels.
  `MapCanvas` adds the outside cover in the style background colour, COD-AB outlines and
  labels at the source centre points, expanded credits (OpenMapTiles, OSM, OCHA COD-AB
  CC BY-IGO 3.0, Liberty) and loading/failure states with retry. Camera limits come from
  `regionCamera` and are recomputed on resize, so portrait phones see the whole width.
  Validation for save, edit, import, buffer, coordinate jumps and GPS now uses the union
  (`requireRegion`, error `outside_region`). Removed OpenFreeMap, OSM raster, the
  switcher, "Try OSM basemap", `syria-ADM0/ADM1` and their provenance files. UI strings,
  page title and `data/README.md` describe Damascus and Rif Dimashq.
- Design choice made in this session: OSM's own country/governorate lines (admin levels
  2-4) and state labels are hidden because they drew conflicting double lines next to
  the COD-AB outline; district and sub-district lines stay. The scale bar is forced LTR.
- `cb198a5`, `8f1107e`: unit tests for the boundaries, union, region checks, labels,
  mask, camera, tile index, gzip decoding and style loader. E2E gets an automatic guard
  that fails any test making a request to another origin, plus specs for the clipped
  view, AR/EN label switching and retry after a failed load.
- `769eabb`: `PROJECT_BRIEF.md` (no more "Syria only", Protomaps, Fastify or Docker
  Compose; resolved open items; decision-log rows), `DEPLOYMENT.md` (serving, rebuild
  steps, Obada's deploy checklist) and `README.md`.
- The browser storage key stays `syria-gis-workspace-v1`, so earlier local work is
  kept; features outside the region remain stored and exportable but cannot be saved
  again until they are inside it.

## Verification

- `pnpm test`: shared 6, API 11, web 23 tests passed. `pnpm typecheck` passed.
  `pnpm build` passed with the existing large-chunk warning; a build with no unpacked
  tiles (the CI path) unpacked 5,757 tiles first. `pnpm run test:handoff` passed 9/9;
  `pnpm run format:handoff` passed. Prototype files are unchanged, so its checks were not
  rerun.
- Re-unpacking produced tiles byte-identical to the previous session's output; the
  archive SHA-256 `e43f229a...` matches the tile index.
- E2E: 12/12 passed (6 tests on desktop Chromium and the iPhone 13 emulation) in four
  full runs at successive code states; the last one started its own dev server with
  freshly unpacked tiles (55 s). After the final hosted-run skip, `basemap.spec.ts` was
  rerun alone: 6/6 passed.
  Playwright 1.64.1 expects Chromium build 1248, which is not installed; the runs used the
  installed headless shell build 1243 through a git-ignored local config, without
  downloading anything. CI does not run E2E. A throwaway spec confirmed that a request to
  another host fails the guard; it was deleted.
- Screenshots (git-ignored): `.cache/screenshots/damascus-rif-basemap/`. Manual check in
  the in-app browser at desktop and phone width: Arabic shaping, English labels with the
  local-name fallback, disabled zoom-out at the region's lowest zoom.
- Not verified: any Cloudflare deployment (none was made or authorized), font URLs with
  spaces on Cloudflare, real iPhone/Safari, Firefox or WebKit.

## Risks and next steps

- Nothing is pushed. With the owner's approval: push this branch, open the pull request
  to `main`; Obada merges and deploys following `docs/DEPLOYMENT.md` and checks the tile,
  index and font URLs listed there. No new secrets, bindings or SQL are needed.
- The repository grows by about 15 MB; each archive refresh adds about 10 MB of history.
- Liberty logs harmless console warnings about road-shield filters (`ref_length` null).
- Validation checks vertices only: a segment between two inside vertices can cross the
  concave edge, as before. Boundaries are humanitarian COD-AB lines, not legal ones.
- The map-inspection E2E specs need the dev-only `window.__gisMap` and skip on hosted
  runs. Installing Playwright's Chromium 1248 locally needs the owner's approval.
