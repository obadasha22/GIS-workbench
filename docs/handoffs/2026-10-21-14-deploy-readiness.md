# Handoff: 2026-10-21 deploy readiness — lighter start-up, credits and controls

Branch: `fix/deploy-readiness`, based on `main` (`7ead4ee`), not pushed. Code commits:
`52143df` (start-up load) and `673231e` (credits and controls). Author/agent: Claude Code
(Claude Opus 5.5).

## Changes

- Why: before the owner's colleague deploys the work now on `main`, the owner asked for a
  lighter first load (the page fetched about 9.6 MB of GeoJSON), for the credits text that
  overlapped the full-screen and boundaries buttons, for MapLibre labels shown in English,
  and for `HANDOFF.md`, which still described unpushed branches.
- Land-cover baseline (`scripts/basemap/worldcover.py`): `rounded()` was meant to round
  coordinates to five decimals, but shapely's `mapping()` returns a dict, which it passed
  through untouched, so the committed file held full-precision floats. It now rounds dicts
  too. The committed `worldcover-2021-v200-100m.geojson` was re-rounded with the same rule
  (Python `round(x, 5)` on the exact floats the script wrote, so a rebuild with the fixed
  script should give the same bytes): 6,401,270 -> 3,502,186 bytes, still 3,942 features
  and 155,226 vertices. The sidecar's `bytes` and `sha256` were updated; `built` stays
  2026-10-19 because the source tiles were not re-read. Rounding left 47 repeated
  consecutive vertices and one self-touching ring on polygons cut by the region edge.
- Start-up loading (`apps/web/src/map/basemap.ts`, `MapCanvas.tsx`): new
  `deferGeoJsonSources` starts the `gazetteer`, `subdistricts` and `neighbourhoods` sources
  empty and loads each file one zoom level before its first layer draws (z10, z8 and z12).
  Their credits still appear with them. The land cover, governorates, districts and admin
  labels load at start because they draw at the first view.
- Layout (`apps/web/src/map/workspace.css`, `MapWorkspace.tsx`, `ActionDock.tsx`):
  - On screens 768 px and wider, `.gis-workspace` was `100vh` tall under the 48 px header, so
    the credits, scale bar and the last map control sat below the screen. It now fills the
    space under the header.
  - The credits and the scale bar share one corner. On phones it is the start side, opposite
    the map controls. On wider screens, where the workspace panel takes the start side, it
    is the end side under the controls; `MapCanvas` reports the corner's height
    (`onCreditsResize`) and the controls are lifted above it. The credits wrap before
    reaching the panel and stay expanded.
  - The drawing toolbar scrolls sideways instead of widening the phone page (the page was
    about 462 px wide on a 390 px screen). On wider screens it is centred beside the panel
    instead of covering its collapse button.
- MapLibre labels: the hidden MapLibre zoom, full-screen and location controls duplicated
  `MapControls`, were never shown and carried English labels; they are removed. The map
  canvas and the credits toggle take their labels from the translations and follow a
  language switch. New key `map.credits` ("مصادر الخريطة" / "Map credits").
- `HANDOFF.md` now says that the earlier branches reached `main` without pull requests, and
  that the preview still serves `ef853e5`.

## Verification

All on this machine, on the committed tree:

- `pnpm test`: shared 6, API 11, web 30 passed (one new test for `deferGeoJsonSources`).
  `pnpm typecheck` clean. `pnpm run test:basemap` 28/28. Prettier on `apps/web/src` and
  `scripts` clean.
- `pnpm build` passed; `apps/web/dist` has 6,552 files, as before.
- E2E 14/14 (desktop and mobile Chromium) in 1.3 min, against the running dev server. This
  machine has Chromium build 1243, while `@playwright/test` 1.64.1 expects 1248, so the
  suite ran through a temporary config outside the repository that points Playwright at the
  installed 1243 binary. `pnpm e2e` itself would fail here until
  `pnpm exec playwright install chromium` downloads 1248 (not run).
- Headless Chromium against the dev server, at 1280×800, 768×1024 and 390×844, in Arabic
  and English:
  - The page no longer scrolls sideways; the map ends at the bottom of the screen.
  - The credits, scale bar, map controls and toolbar do not overlap each other or the panel.
  - The canvas label was "خريطة دمشق وريفها التفصيلية" and became "Detailed map of
    Damascus and Rif Dimashq" after switching to English.
  - No console errors.
- Start-up GeoJSON, measured in the browser:
  - Phone (first view z6.1): 4.05 MB, down from 9.62 MB on `main`.
  - Desktop (z8.0): 4.86 MB, because sub-districts load at z8.
  - Local brotli (quality 11) estimates are about 476 KB and 614 KB, against about 970 KB
    before. The deployed preview already serves GeoJSON with brotli; its exact sizes were
    not measured.
- Zooming central Damascus on a phone-sized view loaded sub-districts at z9.5, GeoNames at
  z11 (its credit appeared) and neighbourhoods at z13.6, each once. At z13.6, 19
  neighbourhood labels, 51 neighbourhood outlines and 6 GeoNames labels were drawn. The
  land-cover E2E check (Eastern Ghouta and Zabadani) passed with the rounded file.
- `pnpm run test:handoff` 9/9 and `pnpm run format:handoff` passed with this record and
  `HANDOFF.md` in place.

Not verified: real Safari/iPhone, Firefox and WebKit; slow-network timing on a real phone;
the in-app browser pane (not used); any deployment.

## Risks and next steps

- The rounded land cover was not rebuilt from the ESA tiles (they are not cached here). A
  future `pnpm build:landcover` with the fixed script should reproduce it; a different
  checksum would mean a library or input change, not this fix.
- Panning at z10–z12 now fetches GeoNames (1.27 MB raw), and z12 fetches neighbourhoods
  (0.58 MB). Labels appear a moment later on slow links, instead of the first view waiting
  for them.
- On wider screens the map controls move up once the credits are measured, a short shift
  while the map loads. On phones the toolbar's last buttons (measure area, undo, redo) need
  a sideways scroll.
- Unchanged and still open: on wider screens the first view does not account for the side
  panel, so part of eastern Rif Dimashq sits under it; files under `/data` and
  `/basemap/tiles` are served with `max-age=0, must-revalidate`, so every visit revalidates
  each file. Longer caching would need a decision on how monthly refreshes reach users.
- Next: owner review; with the owner's approval, push this branch and open a pull request to
  `main`; after it merges, the colleague deploys. The colleague still needs to enable
  "Allow GitHub Actions to create and approve pull requests" for the monthly refresh.
  Issue #1 (boundaries) can be closed with the owner's approval. Pushes to `main`,
  deployments and live SQL need separate owner approval.
