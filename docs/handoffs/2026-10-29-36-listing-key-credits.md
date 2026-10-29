# Handoff: 2026-10-29 Listing page key and compact map credits on small maps

Branch: `obada/listing-key-credits` (from `main` `12cec95`). Author/agent: Claude Code (Claude
Opus 5.5), at the owner's request after running v1 ("Yes, fix both").

## Changes

- `apps/portal/src/pages/ListingPage.tsx`: the property facts used their label as the React
  key, and in English two rows are called "Area" (the size and the place). React logged a
  duplicate-key error on every English listing page. The key is now the row's position plus
  its label.
- `apps/web/src/map/MapCanvas.tsx`: the credits were compact only on phone-width screens, so
  the back office's smaller maps (parcels next to the list, the listing editor's 288 px map)
  showed the full credits permanently over a large part of the map. A map now uses the compact
  credits when the screen is under 768 px wide or the map itself is narrower than 768 px or
  lower than 560 px. Compact credits still show on load and fold on the first move or after
  5 s, as on phones. The full-screen editor at `/` keeps its credits expanded.
- `apps/web/src/map/workspace.css`, `ParcelsPage.tsx`, `ListingEditor.tsx`: the wide-screen
  credits leave 26rem free for the editor's workspace panel. The back office's maps have no
  such panel, so their wrappers carry `gis-map-plain`, which only keeps the map controls clear
  (4.5rem). Before, the open credits were a column about 76 px wide on the parcel map.

## Verification

- In the browser: the English listing page in a fresh tab logs no console errors.
  `/admin/parcels` at 1100 × 760 opens the credits in one readable block and folds them to the
  "i" button after 5 s, and the button is the top element at its position. The listing
  editor's map does the same. The editor at `/` (1100 × 712 map) keeps the expanded credits.
- `pnpm test` (shared 50, portal 16, API 70, web 108), `pnpm typecheck`, `pnpm build`,
  Prettier on the changed files, and `pnpm e2e` (28/28, desktop and mobile Chromium) passed.
- Not checked: a real iPhone. The API's database tests were not run (not affected).

## Risks and next steps

- In a window under 768 px wide whose parcel map is lower than about 430 px (a short laptop
  window, not a phone), the back office's map controls still cover the folded credits
  button, as before this change. On phones the map is tall enough. Moving the controls or the
  credits there is a separate layout choice.
- No data, security or deployment changes. Next: the Phase 3 steps in `HANDOFF.md`.
