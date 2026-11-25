# Handoff: 2026-11-25, GIS Brandkit v1.0 Portal UI redesign (record 100)

Branch: `obada/gis-brandkit-portal` (off `origin/main` `e756bd4`, code commit `85420e9`). Author/agent: Antigravity (Agent A, on behalf of Obada Shabanieh).

## Changes

- **Theme boot, Summit Navy header & Light/Dark toggle (`apps/portal/src/main.tsx`, `apps/portal/src/components/Shell.tsx`, `apps/portal/src/i18n/locales/ar.json`, `apps/portal/src/i18n/locales/en.json`, `apps/portal/src/index.css`):**
  - Bootstrapped the stored theme with `applyTheme(storedTheme())` from `@damascus/ui` before rendering in `main.tsx`.
  - Added a Light/Dark toggle (`Sun`/`Moon`, `aria-label` + `title` + `aria-pressed`) backed by new `theme.light` and `theme.dark` keys in both `ar.json` and `en.json` with 100% key parity.
  - Kept the Summit Navy `#14305E` `<Header>` + `<BrandMark>` lockup, raised the header role badge to `14px` (`text-sm`) with navy-safe translucent styling in both modes, added `gis-icon-rtl` to `LogOut`, and added compact `< 640px` mobile header spacing rules so `375px` viewports never overflow.
- **Landing page redesign (`apps/portal/src/pages/LandingPage.tsx`):**
  - Added the official stacked `<GisLogo variant="stacked" />` (light) and `<GisLogo variant="stacked" onDark />` (dark) with proper clear space and unmodified aspect ratio (wrapped so Tailwind `dark:hidden`/`dark:inline-block` avoids colliding with unlayered `.gis-logo`).
  - Refreshed the Damascus cartographic cadastral SVG in Brandkit v1.0 colours (Summit Navy `#14305E`, Ridge Blue `#4A7BB7`, Teal Water `#0E98A3`/`#38AEB7`/`#5CC3CB`, Land Green `#76923A`/`#93AE4F`, Slate borders; removed `#0284c7`) with dark-navy compatibility, added the 3 Brandkit pillar cards using existing `landing.pillar*` keys, applied `.gis-display` (`40/56`, `800`) and `.gis-body` (`16/26`, `500`), switched primary CTAs to `bg-primary hover:bg-primary-hover text-on-primary`, and enforced `>= 14px` text everywhere.
- **Auth & account flows (`AccountFields.tsx`, `SignInPage.tsx`, `RequestAccessPage.tsx`, `PendingPage.tsx`, `InvitePage.tsx`):**
  - Replaced all hardcoded `red-*`, `amber-*`, and `emerald-*` classes with semantic Brandkit tokens (`border-danger/30 bg-danger-subtle text-danger`, `border-warn/30 bg-warn-subtle text-warn`, `border-ok/30 bg-ok-subtle text-ok`).
  - Standardized cards (`bg-surface-elevated border-line shadow-sm dark:shadow-none`), `16px` sunken inputs (`.gis-input` to prevent iOS Safari zoom), `text-on-primary` primary submit buttons, `>= 14px` typography, Western-digit `formatDate`, and `gis-icon-rtl` on `LogOut`.
- **Discovery, search, listing detail, formatting & map chrome (`SearchPage.tsx`, `SearchBox.tsx`, `QuickFilters.tsx`, `Filters.tsx`, `FilterDrawer.tsx`, `ResultCard.tsx`, `ListingPage.tsx`, `ListingGallery.tsx`, `MiniCard.tsx`, `HoverCard.tsx`, `ClientLayerPanel.tsx`, `ResultsMap.tsx`, `LocationMap.tsx`, `lib/format.ts`, `index.css`):**
  - Updated `apps/portal/src/lib/format.ts` to delegate to `formatGisNumber`, `formatGisCompact`, `formatGisDate`, and `gisLang` from `@damascus/ui` (preserving Western digits `123`).
  - Replaced legacy green/gold map constants (`CLUSTER_COLOR` `#1C6B4C` -> `#037E87`, `GOLD` `#E8B53A` -> `#4A7BB7`, `LocationMap` `COLOR` `#1C6B4C` -> `#037E87`, active tag text switched to white on `#4A7BB7`) while keeping `OWNER_COLORS` / catalog owner colors intact.
  - Replaced all sub-`14px` text and all dark-mode-broken `bg-ink text-white` / `bg-primary text-white` pills with Brandkit tokens (`>= 14px` floor, `.gis-h1`/`.gis-h3`/`.gis-number`/`.gis-body`, `bg-surface-raised` with `dark:shadow-none` on drawers/popovers/cards/ClientLayerPanel).
  - Styled `.maplibregl-popup-content`, `.maplibregl-popup-tip`, and `.maplibregl-popup-close-button` in `apps/portal/src/index.css` for Light and Dark Navy modes, and raised `.named-area-card` / `.team-card-attr-row` typography to `14px` (`16px` title).
  - Added `gis-icon-rtl` to every directional Lucide icon (`ArrowLeft`, `ChevronLeft`, `ChevronRight`, `LogOut`).
- **Tests added:** Added `apps/portal/src/lib/format.test.ts` (3 tests) and `apps/portal/src/components/Shell.test.tsx` (2 tests).
- **Strict ownership respected:** Only `apps/portal/**`, `docs/handoffs/2026-11-25-100-gis-brandkit-portal.md`, and `HANDOFF.md` were touched. `packages/**`, `apps/web/**`, `apps/api/**`, and all earlier handoff records remain untouched.

## Verification

- `pnpm typecheck`: **passed** (0 errors across all 5 packages).
- `pnpm --filter @damascus/portal test`: **76 / 76 passed** across 16 test files (including `locales.test.ts`, `ClientLayerPanel.test.tsx`, `format.test.ts`, and `Shell.test.tsx`).
- `pnpm -r --workspace-concurrency=1 --if-present test`: **554 / 554 passed** across 83 test files (`packages/shared`: 101/10; `packages/ui`: 8/2; `apps/api`: 136/16; `apps/portal`: 76/16; `apps/web`: 233/39).
- `pnpm --filter @damascus/portal build` and `pnpm build`: **passed** cleanly (production bundle emits Tajawal WOFF2 fonts and Brandkit SVG logos).
- `pnpm run format:handoff` and `pnpm run test:handoff`: **passed** before push.
- **Not run:** Live Playwright browser E2E (`pnpm e2e`), real-device iOS/Android checks, and Cloudflare preview deploy (require separate owner authorization / live browser session).

## Risks and next steps

- **Parallel merge readiness:** Zero file overlap with Agent B (`apps/web/**`) or Phase 1 (`packages/ui/**`); `obada/gis-brandkit-portal` can be merged cleanly alongside Agent B's branch after visual review.
- **Next checks:** Run visual QA in Light and Dark Navy modes across desktop and `375px` mobile Arabic RTL (landing, sign-in, request-access, pending, invite, search/map popups, `ClientLayerPanel`, and listing detail) on a live preview build and real phone before promoting to `main`.
