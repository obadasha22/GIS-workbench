# Handoff: 2026-11-25, GIS Brandkit v1.0 UI redesign of apps/web (record 100)

Branch: `obada/gis-brandkit-web` (off `origin/main` `e756bd4`, code commit `777aabb`). Author/agent: Antigravity (Agent B, on behalf of Obada Shabanieh).

## Changes

- **Unified Summit Navy Header & Place Search (`apps/web/src/components/Shell.tsx`, `apps/web/src/components/PlaceSearch.tsx`, `apps/web/src/index.css`):**
  - Replaced the translucent header and old green `"GIS"` badge with the official Brandkit v1.0 Summit Navy header (`bg-header text-on-header border-b border-header-line`, `min-h-[60px]`, consistent `#14305E` across light and dark modes with `#2C3B55` 1 px dark bottom border).
  - Rendered `<GisLogo variant="horizontal" onDark />` from `@damascus/ui` with a clean divider, truncated app title, subtle `lg+` workspace badge, high-contrast theme toggle (`Sun`/`Moon`), and `.gis-header__action` language toggle (`Globe` + `language.short`).
  - Restyled `PlaceSearch` for Summit Navy integration on desktop and `375 px` mobile, using `ArrowLeft` with `gis-icon-rtl`, `bg-surface-elevated`/`bg-surface-raised` with `dark:shadow-none`, `gisNumberLocale`, and `>= 14 px` labels/inputs.
- **Back-Office Navigation & All Admin Pages (`apps/web/src/admin/**`):**
  - Updated `AdminLayout.tsx`, `ui.tsx`, `format.ts`, `outline-map.ts`, `Dashboard.tsx`, `LayersPage.tsx`, `LayerDetailPage.tsx`, `LayerSettingsDrawer.tsx`, `ListingsPage.tsx`, `ListingEditor.tsx`, `OfferFields.tsx`, `AgentListingWizard.tsx`, `ParcelsPage.tsx`, `ParcelRights.tsx`, `GpsCornerTracker.tsx`, `NamedAreasPage.tsx`, `ReviewPage.tsx`, `InterestedPage.tsx`, `AccessRequestsPage.tsx`, `InvitationsPage.tsx`, `AccessPackagesPage.tsx`, `AccessEditor.tsx`, `UsersPage.tsx`, `CategoriesPage.tsx`, `SettingsPage.tsx`, and `PhotoGallery.tsx`.
  - Replaced all hardcoded `#1C6B4C` UI defaults with Brandkit Teal `#037E87` (preserving catalog seed values, `OWNER_COLORS`, `zoning.ts`, and `marota-supplement.ts`).
  - Replaced all hardcoded Tailwind color utilities (`emerald-*`, `rose-*`, `red-*`, `amber-*`, `sky-*`, `bg-white`, `dark:bg-slate-900`, `bg-primary ... text-white`) with Brandkit semantic tokens (`ok`/`ok-subtle`, `danger`/`danger-subtle`, `warn`/`warn-subtle`, `primary`/`primary-hover`/`primary-subtle`/`on-primary`, `gold-subtle`/`gold-ink`, `surface-elevated`, `surface-raised`, `surface-sunken`) and `dark:shadow-none` elevation-by-lightness.
  - Applied Tajawal Brandkit typography (`text-ink` bold headings, `text-ink-body` body, `16 px` inputs on `bg-surface-sunken`, `15 px / 700` primary buttons with `text-on-primary`, `>= 14 px` table cells/badges/labels), `gis-icon-rtl` on all directional icons (`LogOut`, `Undo2`, `Send`, `ArrowLeft`, `ChevronLeft`, `ChevronRight`), and Western-digit formatting via `gisNumberLocale` from `@damascus/ui`.
- **GIS Map Workspace & Dark Navy-Slate Map Theme (`apps/web/src/components/**`, `apps/web/src/map/**`):**
  - Updated `apps/web/src/map/map-theme.ts` `OVERLAY_DARK` from legacy charcoal-green tones to Brandkit Navy-Slate (`#0E1828` mask, `#172338` halos, `#38AEB7`/`#5CC3CB` Teal & `#6A93C7` Blue boundary accents, `#64738D` dark contours).
  - Updated `apps/web/src/map/hatch-patterns.ts` (`DEFAULT_COLOR` `#1c6b4c` -> `#037e87`) and `apps/web/src/map/thematic-style.ts` (`THEMATIC_PALETTE` led by `#037e87`, `#14305e`, `#4a7bb7`, `#76923a`, `#0e98a3`, `#93ae4f`).
  - Updated `MapWorkspace.tsx`, `MapCanvas.tsx`, `WorkspacePanel.tsx`, `LayerTree.tsx`, `StyleEditor.tsx`, `FeatureInspector.tsx`, `CoordStatusBar.tsx`, `AttributeTableDrawer.tsx`, `ActionDock.tsx`, `MapControls.tsx`, `MapLayersMenu.tsx`, `MeasurementSummary.tsx`, `SchemaFieldsForm.tsx`, `ConflictResolverModal.tsx`, `Toast.tsx`, and `workspace.css` to use semantic Brandkit tokens, `#037E87` default swatches, Brandkit-first preset palettes, `gis-icon-rtl` mirroring, Western-digit formatting (including `ar-SY-u-nu-latn` print dates), `>= 14 px` readable controls without breaking `375 px` mobile layout, and Brandkit Light/Dark Navy map popups, tooltips, and print headers.
- **Intentional test updates:**
  - `apps/web/src/map/map-theme.test.ts`: updated dark contour assertions (`#64738D`, `#172338`) and added a test asserting Brandkit Navy-Slate dark overlay colors (`#0E1828`, `#5CC3CB`, `#6A93C7`, `#172338`).
  - `apps/web/src/map/hatch-patterns.test.ts`: updated `hatchPatternImageId` tests and invalid-color fallback assertion from `#1c6b4c` to `#037e87` to match `DEFAULT_COLOR`.
- **Ownership boundary preserved:** Modified strictly 50 files inside `apps/web/src/**`; untouched `packages/**`, `apps/portal/**`, `apps/api/**`, `apps/web/public/basemap/**`, `apps/web/src/map/zoning.ts`, `apps/web/src/map/marota-supplement.ts`, and all earlier handoff records.

## Verification

- `pnpm typecheck`: **passed** (0 errors across all 5 workspace packages).
- `pnpm --filter @damascus/web test`: **passed** (39 test files / 234 tests passed, including updated `map-theme.test.ts` and `hatch-patterns.test.ts`).
- `pnpm test`: **passed** (81 test files / 550 tests passed: `packages/ui` 8/2, `packages/shared` 101/10, `apps/portal` 71/14, `apps/api` 136/16, `apps/web` 234/39).
- `pnpm run test:basemap`: **passed** (61 / 61 passed).
- `pnpm --filter @damascus/web build` and `pnpm build`: **passed** (`apps/web` and `apps/portal` built cleanly with self-hosted Tajawal WOFF2 and Brandkit SVGs).
- `pnpm run format:handoff` and `pnpm run test:handoff`: run before pushing `obada/gis-brandkit-web`.
- **Not run:** Playwright E2E (`pnpm e2e`), live browser visual inspection, real-device mobile (`375 px` iPhone/Android) verification, live API/Neon checks, or Cloudflare preview deployment.

## Risks and next steps

- **Visual & mobile QA:** Verify `/admin`, `/admin/layers`, `/admin/listings`, `/admin/parcels`, and `/admin/map` in both light and dark modes (Arabic RTL + English LTR) on desktop and `375 px` mobile viewports (especially `PlaceSearch`, `CoordStatusBar`, `MapControls`, and bottom sheets) once merged with Agent A's `apps/portal/**` Brandkit branch.
- **No new security, API, or database risks identified:** Changes are purely frontend styling, tokens, icon mirroring, Western-digit formatting, and dark overlay colors inside `apps/web/src/**`.
- **Next step:** Review and consolidate `obada/gis-brandkit-web` alongside Agent A's portal Brandkit branch, then run Playwright E2E and live desktop/mobile visual QA before requesting owner approval to merge to `main`.
