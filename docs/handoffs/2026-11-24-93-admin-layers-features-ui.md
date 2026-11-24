# Handoff: 2026-11-24 — Admin Dashboard layers governance console, feature manager, and upgraded team map UX

Branch: `obada/admin-layers-ui` (branched off `origin/obada/gis-admin-foundation` at `57de3a8`). Author/agent: Agent B (Senior GIS Frontend & Admin Dashboard Engineer).

## Changes

Implements the three-part Admin Dashboard Features & Layers Management frontend on `obada/admin-layers-ui` (code commit `94bd01d`), strictly inside `apps/web/src/*` without modifying any protected basemap/zoning/Marota files, `apps/api/*`, `packages/shared/*`, `apps/portal/*`, or `pnpm-lock.yaml`.

### Part 1 — Typed GIS Layers API Client & Field Schema Helpers

- Created `apps/web/src/admin/data/gis-layers.ts` and `apps/web/src/admin/data/gis-layers.test.ts`:
  - `ApiGisLayersClient` wraps all `/manage/map/*` routes (`GET /layers`, `GET /features` with `layerId`, `groupId`, `bbox`, `q`, `sort`, `dir`, `limit`, `cursor`, `PUT/DELETE /groups/:id`, `PUT/DELETE /layers/:id`, `POST /layers/:id/duplicate`, `PUT/DELETE /features/:id`, `PATCH /features/batch`, `GET /history`, `POST /history/:id/restore`) with runtime validation backed by `@damascus/shared` schemas (`gisHistoryEntrySchema`, `layerCatalogSchema`, `featuresPageSchema`, etc.) and typed `GisLayersError` status/code propagation (including HTTP 409 conflicts and 403 RBAC rejections).
  - `LocalGisLayersClient` and `createGisLayersClient` provide clean sample/local fallback when `!API_MODE` using `LocalMapStore` plus localStorage-backed groups and history snapshots.
- Created `apps/web/src/lib/field-schema.ts` and `apps/web/src/lib/field-schema.test.ts`:
  - Pure `inferFieldSchemaFromFeatures(features)` infers typed `FieldSchemaItem[]` (`text`, `integer`, `number`, `boolean`, `date`, and low-cardinality `select`) from existing layers.
  - Pure `coerceFieldValue(field, raw)`, `validateDraftAgainstSchema(properties, fieldSchema)`, `propertiesToCsv(...)` (with UTF-8 BOM), and `extractUnmappedKeys(...)` support soft warnings by default and strict blocking when `strictSchema: true`.

### Part 2 — Dedicated `/admin/layers` & `/admin/layers/:id` Governance Console

- Registered `layers` (`level: "staff_read"`) in `apps/web/src/admin/pages.ts` under `MENU_GROUPS.mapData`, wired the `Layers` icon in `apps/web/src/admin/AdminLayout.tsx`, mounted `/admin/layers` and `/admin/layers/:id` routes in `apps/web/src/App.tsx`, added `changes_requested` tone to `StatusBadge` in `apps/web/src/admin/ui.tsx`, and updated `apps/web/src/admin/guards.test.tsx` and `apps/web/src/admin/data/store.test.ts`.
- Created `apps/web/src/admin/LayersPage.tsx` (`/admin/layers`): search bar, status filter pills (`All`, `Published`, `Draft`, `Awaiting Review`, `Changes Requested`, `Locked`), layer `kind` filter, collapsible project folders (`gis.layer_groups`) with create/rename/reorder/publish/delete-folder actions, access-package counts (`accessPackageIds`), responsive desktop table and `375 px` stacked cards, plus row actions (Manage Features, Open on Map, Settings, Duplicate with optional feature copy, Submit for Review, Publish/Approve, Lock/Unlock, Delete).
- Created `apps/web/src/admin/LayerSettingsDrawer.tsx`: four-tab governance drawer:
  - Tab 1 (General & Governance): name, kind, folder, description, `crsSource`, `minZoom`/`maxZoom`, `zIndex`, lock toggle, `strictSchema`, review workflow (`draft` / `in_review` / `approved` / `changes_requested` + `reviewNote`), and supervisor publish toggle with access-package summary.
  - Tab 2 (Field Schema Builder): add/edit/reorder/remove typed bilingual fields (`ar`/`en`), options for `select`, required flags, plus 1-click Auto-Infer from current layer features.
  - Tab 3 (Symbology & Thematic Rules): fill color & opacity, outline color/width/style, hatch pattern, `labelField`, `useCustomBuildingColor`, `colorBy` + rule editor, and Copy/Paste Style clipboard JSON.
  - Tab 4 (History & Restore): entity audit log from `GET /manage/map/history` with 1-click supervisor/admin restore and `ConflictResolverModal` on HTTP 409.
- Created `apps/web/src/admin/LayerDetailPage.tsx` (`/admin/layers/:id`): server-paginated dynamic schema attribute table (`limit=50`, cursor pagination, search, sort), inline editing with `SchemaFieldsForm` and 409 conflict resolution, multi-select batch action bar (bulk field update, bulk move to layer, bulk delete), per-feature history/restore modal, GeoJSON and UTF-8 BOM CSV export, and `375 px` mobile cards.

### Part 3 — Upgraded `/admin/map` Workspace & Symbology UX

- Created `apps/web/src/components/ConflictResolverModal.tsx`, `apps/web/src/components/SchemaFieldsForm.tsx`, and `apps/web/src/components/AttributeTableDrawer.tsx`.
- Upgraded `apps/web/src/admin/TeamMapPage.tsx`, `apps/web/src/pages/HomePage.tsx`, `apps/web/src/components/WorkspacePanel.tsx`, `apps/web/src/components/FeatureInspector.tsx`, `apps/web/src/map/MapWorkspace.tsx`, and `apps/web/src/map/MapCanvas.tsx`:
  - Deep-link focus support for `/admin/map?layer=<id>&feature=<fid>` with `fitLayer` on `MapCanvas`.
  - Collapsible folder/layer tree in `WorkspacePanel.tsx` with lock and zoom-range badges, quick per-layer opacity slider, direct links to `/admin/layers/:id`, and `SchemaFieldsForm` for both feature creation and `FeatureInspector` editing.
  - Replaced the inline 20-row feature list with a dockable bottom `AttributeTableDrawer` supporting height toggle, minimize, search, layer filter, column sort, geodesic area/dunum summary, map sync, batch mutations, and UTF-8 BOM CSV export.
  - Added optimistic concurrency `ConflictResolverModal` handling on HTTP 409 for feature and layer saves, and preserved advanced layer governance fields when editing from the quick layer modal.
  - Extended `MapCanvas.tsx` team-layer rendering (`shared-map-features` only) to honor `zIndex`, `minZoom`/`maxZoom`, `fillOpacity`, `outlineColor`, `outlineWidth`, `outlineStyle` (`solid` / `dashed` / `dotted`), `useCustomBuildingColor`, `labelField`, and `colorBy` thematic rules while keeping all basemap/zoning/Marota/contour files untouched.
- Added complete formal MSA Arabic and English i18n keys in `apps/web/src/i18n/locales/ar.json` and `apps/web/src/i18n/locales/en.json` with `lucide-react` icons only and logical RTL CSS utilities.

## Verification

All checks below were run after the final code edit and Prettier formatting of the 24 modified/created files:

- `pnpm typecheck`: passed across all workspace packages.
- `pnpm test`: passed — **68 test files / 474 unit tests**:
  - `packages/ui`: 1 file / 4 tests passed.
  - `packages/shared`: 10 files / 101 tests passed.
  - `apps/portal`: 11 files / 52 tests passed.
  - `apps/api`: 15 files / 130 tests passed.
  - `apps/web`: 31 files / 187 tests passed (including new `field-schema.test.ts` (5), `gis-layers.test.ts` (3), `locales.test.ts` (3), updated `guards.test.tsx` (20), `store.test.ts` (8), and `prefs.test.ts` (2)).
- `pnpm build`: passed (`apps/portal` built in 5.10s; `apps/web` built in 6.41s with all basemap archives verified).
- Static audit confirmed zero edits outside `apps/web/src/*`, zero emoji icons, zero non-logical directional CSS classes in new UI components, and 100% static/dynamic i18n key resolution in both `ar.json` and `en.json`.
- `pnpm run format:handoff` and `pnpm run test:handoff`: run on this tip commit before pushing `obada/admin-layers-ui`.

Checks **not** run in this session:

- `pnpm --filter @damascus/api test:db` (Docker PostGIS DB tests — backend was locked and untouched; last verified 230/230 on base commit `57de3a8`).
- `pnpm e2e` (Playwright E2E tests — not run in this environment).
- Live browser / physical `375 px` mobile device rendering checks against a running Neon/Cloudflare Worker backend (no live SQL or deployment performed).

## Risks and next steps

- **Main Boss visual & live-API QA:** Review `/admin/layers`, `/admin/layers/:id`, `LayerSettingsDrawer`, `AttributeTableDrawer`, and `/admin/map?layer=<id>&feature=<fid>` against a live local/preview API with real editor/supervisor/admin accounts and at `375 px` RTL/LTR mobile viewports.
- **MapLibre `hatch` pattern rendering:** `LayerSettingsDrawer` persists `style.hatch` (`none | diagonal | crosshatch | grid | dots`) per the `@damascus/shared` contract, while `MapCanvas.tsx` currently renders solid fill, opacity, outline style (`solid`/`dashed`/`dotted`), thematic `colorBy` rules, and 3D building color overrides; procedural canvas fill-pattern registration for `hatch` can be added in a follow-up map styling pass if needed.
- **Branch merge order:** `obada/admin-layers-ui` is branched from `origin/obada/gis-admin-foundation` (`57de3a8`) and depends on migration `013_gis_pro.sql` and the `/manage/map/*` endpoints from that branch; merge or apply `013_gis_pro.sql` before deploying the UI to preview/production (requires separate owner approval).
