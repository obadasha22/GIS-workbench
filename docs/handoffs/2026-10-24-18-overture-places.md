# Handoff: 2026-10-24 businesses in the place search from OSM and Overture Maps

Branch: `feat/overture-places`, based on `feat/place-search` (`c2d112c`, pull request #5,
open), not pushed. Commits: `9779bce` (shared tile helpers), `d9d893e` (pipeline and index),
`c4ed41d` (interface and area pages), `f03ae72` (Latin spelling merge, E2E) and the commit
that adds this record. Author/agent: Claude Code (Claude Opus 5.5), in the owner's session.
Work happened in a separate worktree (`../GIS-overture-places`), so the uncommitted editor
fixes of `fix/editor-bugs` in the main checkout were not touched.

## Changes

- Why: the owner asked whether a Google Maps scraper kit
  (`Mahanaicoach/google-maps-scraper-kit`, a wrapper around the `gosom/google-maps-scraper`
  Docker engine) could fill the map's gaps, then decided that the platform stays
  independent of Google Maps: no scraping, no links, no data. Google's Maps terms forbid
  bulk downloads and building other map datasets from it, and the kit needs Docker and paid
  proxies. Decision recorded in `docs/PROJECT_BRIEF.md` (2026-10-24).
- Data (`scripts/basemap/overture-places.mjs`, `build-overture-places.mjs`, with tests;
  `pnpm build:overture-places`): the Overture Maps places theme, same release as the
  buildings (`2026-09-23.1`), read from `places.pmtiles` with range requests and cached
  under `.cache/basemap/overture-places/`. Of 6,134 unique places inside the union, 4,086
  are kept in the committed `apps/web/basemap/overture-places.json` (679 KB, not served):
  GERS id, kind, Arabic/English name, point and confidence only. Dropped: confidence below
  0.5 (1,122), categories that are not businesses or facilities or are mislabelled
  gazetteer copies such as "historic site" and "mountain" (871), BGN-style and Swedish
  Wikipedia gazetteer names (43), Foursquare records under Apache-2.0 (10) and junk names
  (2). Phones, emails, websites and social links are never stored. Bilingual names like
  "صيدلية أنس - Anas Pharmacy" are split into both languages.
- Search index (`scripts/basemap/search-index.mjs`, `build-search.mjs`,
  `packages/shared/src/search.ts`): 12 new kinds (hotel, restaurant, café, pharmacy,
  clinic, bank, fuel, shop, sport, entertainment, organization, business), listed after
  places of the same name. OSM's own businesses are now searchable too (they were left out
  before). Overture comes last, so an OSM entry always wins; an Overture listing merges into
  a same-kind or same-trade entry within 250 m whose name matches, also without trade words
  ("مطعم المير" and "المير") or city names ("Four Seasons Hotel Damascus"), and facilities
  of one kind now merge on Latin spellings within their radius ("Umayyad"/"Omayyad
  Mosque"). 18 Overture pages named only after a nearby settlement or area (a page called
  "باب توما") are dropped. Result: 15,502 places (8,306 before): OCHA 147, OSM 6,150,
  GeoNames 5,461, Overture 3,744; 511 duplicates merged. `search-index.json` is 1.67 MB raw
  and about 361 KB gzip (945 KB and 195 KB before), still fetched on first use.
- Interface: icons and Arabic/English names for the new kinds in `PlaceSearch.tsx` and the
  locale files, an Overture source line on the result card ("may be out of date;
  approximate position"), and a placeholder that mentions shops and restaurants.
- Refresh: `update-sources.mjs` picks the newest Overture release that has both
  `buildings.pmtiles` and `places.pmtiles` and moves both sources to it; the quarterly
  workflow runs `build-overture-places.mjs` before `build-search.mjs` and commits the
  extract; `refresh-handoff.mjs` reports the kept listings. Overture deletes release files
  60 days after publishing (the pinned release expires on 2026-11-25), which is why the
  extract is committed.
- `scripts/basemap/tiles.mjs` now holds `decompress`, `retry`, `pool` and `cachedTile`,
  shared by the buildings merge (unchanged behaviour) and the places extract.
- Docs: `apps/web/public/data/README.md`, the brief's decision log, this record and
  `HANDOFF.md`. `.prettierignore` skips the generated `apps/web/basemap/*.json`.

## Verification

- `pnpm test`: shared 12, API 11, web 42 passed. `pnpm typecheck` passed.
- `pnpm run test:basemap`: 41/41 passed (new tests: kinds, name splitting, drops, the
  committed extract, business merging, area pages, Latin facility spellings).
- `pnpm build` passed: 6,553 files, 56 MB; the Overture extract is not in `dist`.
- `pnpm e2e` (local desktop and mobile Chromium): 16/16 passed after the Latin-spelling
  fix. The first run failed 2/16 on "umayyad mosk", which found that duplicate. The new
  E2E step (an Overture-only restaurant, its pin and source line) then passed in
  `e2e/search.spec.ts` on both projects; the full suite was not rerun after adding it.
- `pnpm run test:handoff` passed (9/9); `pnpm run format:handoff` result is in the commit
  that adds this record.
- Built-in Chromium (dev server from the worktree): Arabic at about 800 px wide, "بيت الحطب"
  lists the Overture restaurant with its icon, kind and area, and its card shows the
  Overture source line; English at 1280×800, "Four Seasons" lists one merged OSM hotel and
  the card text follows the language. No console errors.
- `node scripts/basemap/update-sources.mjs --dry-run` reached Geofabrik and Overture:
  OSM 2026-10-22 and Overture `2026-10-21.0` (both archives present) are newer. Nothing was
  applied.
- Not run: the refresh workflow on GitHub, Firefox/WebKit, real phones.

## Risks and next steps

- Listings come mostly from Meta's place pages: some are closed or moved, some categories
  are wrong (a beauty centre labelled hospital), positions are approximate. The card says
  so. Merging is name-based, so some duplicates of OSM places remain.
- Overture places are only searchable; they are not drawn on the map. A map layer is the
  natural next step but touches `MapCanvas.tsx`, which has uncommitted changes in the main
  checkout (`fix/editor-bugs`); do it after those land.
- `HANDOFF.md` will conflict with the version on `fix/editor-bugs` when both merge; keep
  both sets of bullets.
- The main checkout's untracked `.claude/launch.json` gained a `web-overture-places`
  configuration that serves this worktree on port 5173.
- Next: the owner reviews; pushing this branch and opening a pull request (base
  `feat/place-search`, or `main` after #5 merges) needs the owner's approval. No push,
  deployment or live SQL happened. Mapping missing places in OSM itself improves both the
  basemap and the search at the next refresh.
