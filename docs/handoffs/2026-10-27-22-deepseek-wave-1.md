# Handoff: 2026-10-27 DeepSeek wave 1: phone sheet, start view, credits, coordinates, header

Branch: `obada/deepseek-wave-1` (from `ceefa50`), merged into `obada/integration`; both local
and not pushed. Author/agent: DeepSeek wrote the packet from a brief prepared by Claude Code
(Claude Opus 5.5); Claude Code reviewed it, fixed what the review found and merged it in the
owner's session, in the `../GIS-integration` worktree.

## Changes

- `df33b4c` applies DeepSeek's ten returned files unchanged. Its untouched copy of the packet
  matched the one sent byte for byte, so nothing else was edited.
  - Phone header (`Shell.tsx`, `PlaceSearch.tsx`): below 768 px the search slot is a fixed
    32 px box instead of a shrinkable one that let the search button sit over the title; the
    title truncates and hides below 360 px, the logo stays; header buttons are 32 px high.
  - Credits (`MapCanvas.tsx`, `workspace.css`): phones use MapLibre's compact control, which
    shows the credits on load; they fold to the "i" button after five visible seconds or the
    first user move. Wider screens keep them expanded. Two compact-pill paddings are physical on
    purpose (MapLibre pins its button at physical `right: 0`); the comment above them says so.
  - Layers menu (`MapLayersMenu.tsx`): anchored to the button's bottom edge, grows upward,
    capped and scrollable in a short window.
  - Coordinates in Arabic: the search field is `dir="auto"` while typing; a result card line with
    no letters is `dir="ltr"`; the data table's attributes are `dir="ltr"`. No text changed.
  - Start view (`spatial.ts`, `MapCanvas.tsx`, `WorkspacePanel.tsx`): `START_BBOX` (Damascus,
    the Ghouta and the western suburbs) is the first view, the Home control and the re-frame on
    panel resize; camera limits still come from `REGION_BBOX`; the panel's "All Damascus & Rif"
    calls the new `fitRegion()`.
  - Phone layout (`MapWorkspace.tsx`, `WorkspacePanel.tsx`, `Toast.tsx`, `workspace.css`,
    `index.css`): the shell is exactly the viewport and the map fills it; the panel is a bottom
    sheet with a handle button (`data-testid="sheet-handle"`, tap cycles, drag snaps) at three
    heights; its height is published as `--gis-sheet` so the controls, credits and toasts sit
    above it. The desktop panel is unchanged.
- `a4edc43`, review fixes:
  - The sheet opened half way as soon as a drawing tool was picked (it keyed on `draft`, which
    exists before the shape), covering the map being drawn on; six mobile E2E tests failed on
    it. It now steps down to its handle while drawing and opens half way once the shape is
    finished, or for a layer form, an import preview or an error.
  - With the sheet half or fully open, the map controls were lifted under the drawing toolbar,
    hiding zoom-in; on phones they now show only beside the closed sheet (pinch still zooms).
  - The closed sheet adds `env(safe-area-inset-bottom)` to its height, so the home-indicator
    padding does not cut its title row.
  - The map was re-measured on every frame of the sheet's height change though its size never
    changes under the sheet; that call and the handle's `resize()` are gone.
  - The Home control still said "Show the whole region" but now returns to Damascus; it reads
    "Back to Damascus" / "العودة إلى دمشق" (the brief had missed the label).
  - `dir="auto"` on the empty search field resolved to left-to-right in Chromium, pushing the
    Arabic placeholder away from the icon; the field now follows the page until text is typed.
- `1c9a562` merges `obada/deepseek-wave-1` into `obada/integration` without conflicts.

## Verification

- On `obada/deepseek-wave-1`: `pnpm typecheck` passed; `pnpm test` shared 12, API 11, web 68.
  Local desktop and mobile Chromium E2E: 20 passed and 8 failed on DeepSeek's files (six from
  the sheet covering the map, two from dev-server reloads while files were edited); the 8 passed
  after the drawing fix, and the full suite passed 28/28 after all review fixes.
- Headless Chromium against the dev server, phone 320, 360 and 390 px in Arabic and English: no
  header elements overlap, the search, theme and language buttons are 32 px or more, the page
  does not scroll; the credits are expanded on load and folded after eight seconds; the sheet
  measures 72, 422 and 780 px at its three heights with the controls above the closed one and
  hidden over the open ones; drawing a point opens it half way; a typed pair computes
  left-to-right and its card line is `dir="ltr"` (`33.51150، 36.30650`); the empty Arabic field
  is right-to-left with the placeholder beside the icon; no console errors.
- Desktop 1440 × 900 Arabic: the first view is Damascus and the Ghouta (zoom 10.56); "All
  Damascus & Rif" zooms out to the region (7.68); credits expanded. At 1280 × 560 the layers
  menu opens upward and ends above the credits.
- On `obada/integration` after the merge: `pnpm typecheck`, `pnpm test` (shared 12, API 11, web
  68), `pnpm build` and local desktop/mobile Chromium E2E (28/28) passed. `pnpm run test:handoff` and `pnpm run format:handoff` passed with
  this record and `HANDOFF.md` in place.
- Not verified: a real iPhone (Safari `100svh`, touch drag feel, the safe-area inset), Firefox
  and WebKit, print output after the layout change, and the five-second credits fold on a slow
  device.

## Risks and next steps

- The drag thresholds (4 px tap versus drag, a 400 ms click guard) are untested with a real
  finger.
- On phones the map controls (zoom, compass, locate, Home, layers, boundaries, full screen) are
  hidden while the sheet is open; if that proves inconvenient, a compact control set for the
  open sheet is the next step.
- On a narrow portrait phone `START_BBOX` is fitted by its width, so the first view still shows
  much of Rif Dimashq around Damascus.
- No new data, security or deployment risks.
- Next: test on a real iPhone; the owner decides whether `obada/integration` is pushed and how
  it reaches `main`.
