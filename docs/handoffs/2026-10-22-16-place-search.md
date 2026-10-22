# Handoff: 2026-10-22 place search over boundaries, places and landmarks

Branch: `feat/place-search`, based on `main` (`eb4cf94`) and merged with `main` (`3132224`,
pull request #4), not pushed. Code commits: `d9fe655` (the search, first pass), `4f74632`
(fixes from the browser check, E2E) and `af34657` (refresh workflow). Author/agent: Claude
Code (Claude Opus 5.5), in the owner's sessions.

## Changes

- Why: the owner chose place search as the next feature (record 15 suggested it). Agreed
  scope: the OCHA COD-AB areas and neighbourhoods, OSM places, every GeoNames name, and the
  important OSM landmarks (hospitals, universities and schools, mosques and churches,
  government offices and police, heritage sites and museums, parks, cemeteries, bus
  stations). Streets are a later, separate step. The panel's coordinate box moved into the
  search field.
- Pull request #4 (quarterly refresh, preview-deployment record) was merged by the agent at
  the owner's explicit request in chat, as a merge commit (`3132224`), and `main` was then
  merged into this branch. No other push.
- Matching (`packages/shared/src/search.ts`, with tests): one Arabic/Latin matcher serves
  the place search, the panel's feature filter and the label build
  (`scripts/basemap/places.mjs`).
  - It folds diacritics, hamza carriers and the hamza itself, ى/ی, ة, Arabic-Indic digits
    and Latin accents, and drops the article and generic words (حي، قرية، بلدة، مدينة).
    مشفى and مستشفى match alike.
  - Ranks, best first: whole name, start of name, start of each word or the same words
    spelt differently (Saydnaya/Sidnaya), anywhere in the name, then the start of the
    consonant skeletons. Facilities rank one step lower than places of the same name.
- Index (`scripts/basemap/build-search.mjs`, `search-index.mjs`, with tests;
  `pnpm build:search`): `apps/web/public/data/search-index.json` comes from committed files
  only: the COD-AB boundaries and labels, the GeoNames file and the OSM names in the
  basemap archive's z14 tiles.
  - 8,306 places: OCHA 147, OSM 2,698, GeoNames 5,461; 104 duplicates merged. Each has a
    context line (neighbourhood, sub-district, district).
  - 945 KB raw, about 195 KB gzip or 148 KB brotli. It is fetched on first use of the
    search, not at start-up.
  - The original GeoNames download is no longer in the local cache, and a new download no
    longer matches the pinned checksum, so the index does not read it.
- Interface:
  - `PlaceSearch.tsx` sits in the middle of the top bar through `header-slot.ts` and
    `Shell`. On phones an icon opens it over the bar. Arrow keys, Enter and Escape work in
    the list, and "/" opens the search from anywhere outside a text field.
  - Each result shows the name in the interface language, the other language's name, the
    kind and the context. A town comes before the units and facilities named after it, and
    nearer places come first among equals.
  - Choosing a result shows a pin and a card. COD-AB areas and OCHA neighbourhoods get their
    outline instead of a pin (`MapCanvas.showPlace`/`clearPlace`). The card names the
    source, and for OCHA adds that the boundaries are humanitarian, not legal.
  - Typed coordinates offer "Go to". Either order works, as do Arabic digits and separators.
    A point outside the region is refused with the usual message.
  - New `search.*` keys in `ar.json` and `en.json`.
- Camera beside the panel (`MapWorkspace`, `MapCanvas.applyInset`): on screens 768 px and
  wider, the map frames and centres the region in the part the side panel leaves visible,
  and the camera limits follow that part. This closes record 14's open issue of eastern Rif
  Dimashq under the panel. Collapsing the panel keeps the map where it is. When a language
  switch moves the panel to the other side, the middle of the visible part stays in view.
- Fixes from the browser check (`4f74632`):
  - The results list was see-through inside the blurred top bar and showed the map
    controls under it. It is opaque now.
  - After a language switch, the card, the field, the pin label and the card's close
    button kept the old language. A result keeps its index entry (`Place.origin`) and is
    renamed with `inLanguage()`. `MapCanvas.relabelPlace()` swaps the card text without
    moving the map, and the map handle now follows `t`.
  - Switching to another window or app closed the search. It now stays as it was.
- E2E:
  - `e2e/fixtures.ts` adds `placeSearch()` and `goToCoordinates()`. The workspace tests type
    coordinates into the search instead of clicking the removed "Go to coordinates" button.
  - The new `e2e/search.spec.ts` covers an Arabic name, an outlined neighbourhood, a language
    switch, a misspelt English name, coordinates outside the region and clearing.
  - The basemap bounds test now measures the map beside the panel, where the camera limits
    apply. On wider screens the strip under the panel may run past them.
- Refresh workflow (`.github/workflows/basemap-refresh.yml`): a step runs
  `build-search.mjs` after the new archive and before the checks, and the commit includes
  `search-index.json`. `pnpm build:places` stays out, because GeoNames has to be downloaded
  and pinned again by hand.
- `scripts/basemap/refresh-handoff.mjs`:
  - It now reports the index's place count.
  - It replaces the whole "Latest record" and "Branch" entries of `HANDOFF.md`. Both wrap
    onto a second line, so the old one-line patterns never matched. A refresh would have
    kept the previous record's link and stopped at `checkUpdate`, before its push.
  - A missing link now fails early, and `--dry-run` also prints the summary's heading.
- `docs/PROJECT_BRIEF.md`: a decision-log row for the place search. `HANDOFF.md` is updated.

## Verification

All on this machine:

- Browser check of the dev server (`web-5174`) in the desktop app's built-in Chromium pane,
  at 1280×800 and 375×812 (phone emulation), in Arabic and English, light and dark:
  - "داريا" listed the city first and showed a pin and a card.
  - "منطقة القطيفة" (district) and "باب توما" / "bab tuma" (OCHA neighbourhood) showed
    their outlines beside the panel.
  - The misspelt "umayyad mosk" found the Omayyad Mosque, and "sednaya" found Sidnaya on
    the phone layout.
  - "٣٣٫٥١١٢، ٣٦٫٢٩١١" jumped to the point. "48.8566, 2.3522" showed the outside-region
    message and the map stayed put.
  - Clearing removed the pin and the card.
  - After the fixes, switching between Arabic and English renamed the card, the field and
    the close and pin labels, and kept the neighbourhood in view beside the panel.
  - Every request went to localhost and the console had no errors.
- `pnpm test`: shared 12, API 11, web 41. `pnpm typecheck` was clean. `pnpm run test:basemap`
  passed 33/33. Prettier was clean on `apps/web/src`, `e2e`, `packages`, `scripts` and
  `.github`.
- `node scripts/basemap/build-search.mjs` rebuilt the committed index byte for byte (8,306
  places). `refresh-handoff.mjs --dry-run` with a test cache listed the index in the record,
  and replaced the Branch and Latest record entries of `HANDOFF.md` whole. The workflow
  YAML parsed with the new step in place.
- `pnpm build` passed; `apps/web/dist` has 6,553 files, one more than before (the index).
- `pnpm e2e` passed 16/16 (desktop and mobile Chromium) in 1.5 min.
  - Chromium 1248 is now installed, so the suite ran as is, without record 14's temporary
    config, against a dev server it started itself.
  - The first run passed 15/16: the bounds test failed until it measured the map beside
    the panel.
  - The suite ran on `4f74632`, before the merge of `main`. The merge and `af34657` changed
    only docs, the workflow and the refresh script.
- `pnpm run test:handoff` and `pnpm run format:handoff` passed with this record and
  `HANDOFF.md` in place.

Not verified: real iPhone/Safari, Firefox and WebKit; screen readers beyond the accessible
names; slow networks; how Cloudflare compresses the index; the refresh workflow on GitHub;
any deployment.

## Risks and next steps

- The matcher now also drops the hamza (ء). If `pnpm build:places` ran again, 30 names
  would get a different key in its duplicate check, so a few GeoNames labels could be kept
  or dropped differently. The committed label files are unchanged.
- Consonant-skeleton matches add loose results at the end of a list ("داريا" also lists
  "الدوير"). They rank last, after every closer match.
- Some unit tests expect specific results from the committed index ("Bab Touma" in
  English). A refresh whose OSM names change could fail `pnpm test` in the workflow. Review
  the data change first, then the expectations.
- The first search on a slow link waits for the 945 KB index; the list shows a loading
  line and a retry on failure.
- On wider screens the map under the side panel may show beyond the camera limits. It is
  covered by the panel and the background mask.
- The refresh workflow has still never run on GitHub; an admin must enable "Allow GitHub
  Actions to create and approve pull requests".
- Next: owner review. With the owner's approval, push `feat/place-search` and open a pull
  request to `main`; the colleague deploys after it merges. Then street search as its own
  step, then Neon + PostGIS. Still open: the owner's iPhone/Safari and Firefox checks, the
  owner's pending Neon invitation, and the imagery choice (Esri or Sentinel-2).
