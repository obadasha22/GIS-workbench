# Handoff: Modern UI/UX redesign and local verification

Date: 2026-10-19 (Asia/Damascus).
Branch: `feat/ui-modernization`, based on `6f745ff`. Author/agent: Antigravity; review
fixes by Claude Code (Claude Opus 5.5).

## Changes

- Redesigned the web GIS interface (`apps/web`) and split the monolithic
  `MapWorkspace.tsx` into components. The scope and the Damascus and Rif Dimashq
  OCHA COD-AB union clipping are unchanged.
  - `Shell.tsx` (rewritten): slim header with app name, light/dark theme toggle and
    language switch (`data-testid="lang-toggle"`).
  - `ActionDock.tsx` (new): floating toolbar for select, point, line, polygon,
    rectangle, circle and freehand drawing, distance/area measurement, undo and redo.
  - `WorkspacePanel.tsx` (new): collapsible panel with layers, feature search, draft
    form, GIS tools, coordinate jump, buffer, import/export and data table.
  - `FeatureInspector.tsx` (new): selected-feature details with m² and dunum area,
    lengths, coordinate copy, attribute editing, duplicate, buffer and delete. It sits
    inline on mobile and floats on desktop.
  - `MapControls.tsx` (new): zoom, north reset, locate, whole-region view, fit
    features, boundary toggle and full screen.
  - `Toast.tsx` (new): non-blocking notifications for saves, deletions and errors.
- Restyled `index.css` and `workspace.css` with an indigo palette (`#4f46e5` /
  `#6366f1`), slate tones and frosted panels. Added `lucide-react` (icons only).
- Added bottom padding (`pb-32`) and the inline mobile inspector so floating controls
  do not hide form buttons at 390×664.
- Removed from the previous workspace: the page heading and subtitle, the "Reload
  saved work" button (`map-refresh`), the loading status line, the JSON fields help
  text, the viewer read-only note, the API-mode setup/account/conflict help and the
  feature list's separate Edit button (editing now starts from the inspector).
- Review fixes (Claude Code):
  - Seven translation keys used by the new components did not exist, so i18next
    showed raw keys (`map.zoomIn`, `map.select`, ...) as labels and the export button
    read `tools.export`. Missing keys were added to `ar.json` and `en.json`, or the
    components now use the existing keys (`map.export`, `tools.remove`).
  - About 30 hardcoded English labels, placeholders and toast messages now come from
    the locale files. `t(key) || "fallback"` was removed: i18next returns the key when
    it is missing, so the fallback never ran. Unknown error codes again fall back to
    `map.errors.storage_unavailable`, as before the redesign.
  - Toolbar undo/redo and the whole-region control use distinct names ("Undo last
    change", "Show the whole region") so they never duplicate the panel buttons that
    the E2E suite selects by exact name.
  - The theme choice was saved but never restored on load. `lib/theme.ts` now
    restores it in `main.tsx`; `@custom-variant dark` makes `dark:` utilities follow
    the toggle instead of the operating system; dark mode sets `color-scheme`.
  - Toolbar undo/redo now report errors instead of leaving rejected promises unhandled.
  - Removed `clsx`, which was added but never imported.
  - Added `src/i18n/locales.test.ts`: both locales must define the same keys, and every
    literal key used in `t("...")` or `t(cond ? "a" : "b")` must exist.
  - Formatted the changed source files with the repository's Prettier settings; the
    redesign had left seven of them unformatted.
- Desk review, not code: Google Maps Platform is unsuitable for building footprints
  here (Syria is a prohibited territory; the terms forbid bulk export and caching).
  Overture Maps Buildings and HDX/OSM data are the open alternatives to evaluate.

## Verification

Results after the review fixes, on Windows with the installed Playwright Chromium:

- `pnpm typecheck`: passed for `packages/shared`, `apps/api` and `apps/web`.
- `pnpm test`: passed. Web 25/25 in 5 files (`local-map`, `basemap`, `boundaries`,
  `spatial`, `locales`), API 11/11, shared 6/6. The new locale test was confirmed to
  fail on a deliberately unknown key, including a key inside a ternary.
- `pnpm build`: passed (Vite warns about a chunk over 500 kB).
- `pnpm e2e`: 12/12 passed on `chromium` and `mobile-chromium`; the E2E specs were not
  changed.
- `pnpm run test:handoff` (9/9) and `pnpm run format:handoff`: passed.
- Browser check on the local dev server: no raw translation keys and no English
  labels outside MapLibre's own canvas label in Arabic; labels correct in English; a
  dark theme choice survives a reload.
- Not verified: real Safari/iPhone, Firefox and WebKit; screen-reader use; the legal
  conclusions of the Google Maps desk review.

## Risks and next steps

- MapLibre's built-in canvas label still reads "Map" in Arabic; this predates the
  redesign and can be fixed with MapLibre's `locale` option.
- In dark mode the basemap stays light, because the self-hosted Liberty style has no
  dark variant.
- Browser storage remains local and unencrypted. Shared saving, sign-in and the Neon
  migration remain inactive.
- The removed refresh button and API-mode messages are not needed by the local-only
  editor. Restore them when shared saving returns.
- The branch is committed but not pushed. Open a pull request from it; pushing to `main`
  or redeploying the preview needs the owner's approval.
- Known issue, not fixed here: in a background tab the 25-second load timer in
  `MapCanvas.tsx` can show "basemap could not load" although nothing failed, and the
  message stays after the map loads. Retry clears it.
