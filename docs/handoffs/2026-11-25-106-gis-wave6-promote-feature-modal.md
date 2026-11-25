# Handoff: 2026-11-25, Wave 6 Agent B — GP-13 Part 2 One-Click GIS Feature to Parcel / Listing Promotion (record 106)

Branch: `obada/gis-wave6-promote-feature-modal` (off `origin/main` `4896ebb`, code commit `5e744be`). Author/agent: Antigravity (Agent B, on behalf of Obada Shabanieh).

## Changes

- **GP-13 Part 2 — One-Click GIS Feature -> Parcel / Listing Promotion (zero overlap with Agent A):**
  - **`apps/web/src/admin/data/promote.ts` (+ 17 tests in `promote.test.ts`):**
    - `extractFeaturePromoteDefaults(feature, layerName?)`: extracts pre-filled parcel and listing fields from GIS feature properties (`parcelCode`/`code`/`parcelNumber`, `cadastralZone`/location summary, `name`/`title`, `zoningCode`/`landUse`/`floors`, `ownerKind`, `legalClass`), computes Karney WGS84 ellipsoidal `areaSqM` & `dunums` via `measurement(feature.geometry)` and interior `centroid` via `pointOnSurface`, infers active catalog `category`/`subtype`, and validates geometry eligibility (`Polygon`/`MultiPolygon` inside Damascus & Rif Dimashq for parcel boundaries; `Point`/`Polygon`/`MultiPolygon` for listings).
    - `promoteFeatureToParcel(deps, feature, input)`: validates against `parcelInputSchema`, creates a draft `realestate.parcels` record via `BackOffice.putParcel` (supporting both live `API_MODE` and `!API_MODE` `SampleBackOffice`), persists `linkedParcelId` back onto the GIS feature via `saveFeature` (with fallback to `onUpdateProperties`), and maps `BackOfficeError`/`GisLayersError` codes cleanly.
    - `promoteFeatureToListingDraft(deps, feature, input)`: reuses `feature.linkedParcelId` or creates & links a parcel first when `createParcelIfMissing` is enabled, validates against `listingInputSchema` (handling `rentPeriod`, timed `offerDeadline`, E.164 phone normalization, and catalog codes), saves a draft `realestate.listings` record via `BackOffice.putListing`, and returns `{ parcelId, listingId, listingUrl: "/admin/listings", listingDetailUrl, parcelDetailUrl, ... }`.
  - **`apps/web/src/i18n/promote-strings.ts`:** Self-contained typed formal MSA Arabic and English dictionary (`getPromoteStrings(language)`) keeping zero conflict with `apps/web/src/i18n/locales/ar.json` and `en.json`.
  - **`apps/web/src/components/PromoteFeatureModal.tsx` (+ 10 tests in `PromoteFeatureModal.test.tsx`):** Brandkit v1.0 accessible dialog (`role="dialog"`, `aria-modal="true"`, `bg-surface-raised`, `dark:shadow-none`, `16 px` `bg-surface-sunken` inputs, `bg-primary`/`hover:bg-primary-hover`, `gis-icon-rtl`, Western digits via `formatGisNumber`, Escape & backdrop close) with **Create Parcel** and **Create Listing Draft** tabs, geometry & Karney area preview badge, RBAC write enforcement, and direct post-save links to `/admin/parcels` and `/admin/listings`.
  - **`apps/web/src/components/FeatureInspector.tsx`:** Renders a Brandkit `ok-subtle` linked-parcel badge with a direct link to `/admin/parcels?id=...` whenever `linkedParcelId` is set, adds a **Promote to Parcel / Listing** CTA for editable Point/Polygon/MultiPolygon features, and mounts `PromoteFeatureModal` self-contained with safe `SessionProvider` fallback for unit tests and immediate local `linkedParcelId`/version synchronization.
- **Strict zero-overlap preserved:** `MapWorkspace.tsx`, `WorkspacePanel.tsx`, `LayerTree.tsx`, `ActionDock.tsx`, `MapCanvas.tsx`, `ar.json`/`en.json`, `_headers`, `package.json`, `packages/**`, `apps/portal/**`, and `apps/api/**` were not modified.

## Verification

- `pnpm typecheck`: **passed** (0 errors across all 5 workspace packages).
- `pnpm --filter @damascus/web test`: **349 / 349 passed** across 57 test files (including 17 new tests in `promote.test.ts` and 10 new tests in `PromoteFeatureModal.test.tsx`).
- `pnpm test`: **670 / 670 passed** across 101 test files (`packages/ui`: 8/2, `packages/shared`: 101/10, `apps/portal`: 76/16, `apps/api`: 136/16, `apps/web`: 349/57).
- `pnpm run test:basemap`: **61 / 61 passed**.
- `pnpm --filter @damascus/web build` and `pnpm build`: **passed** (clean production builds for `@damascus/web` and `@damascus/portal`).
- Brandkit v1.0 static scan on all touched files: **0 matches** for forbidden tokens (`#1C6B4C`, `emerald-`, `rose-`, `amber-`, `slate-900`).
- `pnpm run format:handoff` and `pnpm run test:handoff`: **passed** before push.
- **Not run:** Playwright `pnpm e2e`, live `API_MODE` end-to-end promotion against Neon PostGIS, real-device mobile checks, or any deployment/live SQL.

## Risks and next steps

- **Version sync after live promotion in `/admin/map`:** Because `MapWorkspace.tsx` was intentionally left untouched for zero-overlap with Agent A, persisting `linkedParcelId` via `mapStore.saveFeature` increments the GIS feature's version in storage; `FeatureInspector` tracks the updated `linkedParcelId` and version locally, while a subsequent property edit from `MapWorkspace` in live `API_MODE` will trigger the existing `ConflictResolverModal` unless consolidated with a reload callback in `MapWorkspace.tsx`.
- **Next steps:** Consolidate `obada/gis-wave6-promote-feature-modal` with Agent A's Wave 6 `MasterPlanImportModal` / `ExportModal` branch, optionally pass an `onFeatureUpdated` callback from `MapWorkspace` to keep in-memory feature state synced immediately, and run Playwright Light/Dark desktop & mobile AR RTL visual QA.
