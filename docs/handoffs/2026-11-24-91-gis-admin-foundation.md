# Handoff: 2026-11-24, Unified GIS Pro & Admin Dashboard backend/contracts foundation (record 91)

Branch: `obada/gis-admin-foundation` (on `obadasha22/GIS-workbench`, off `origin/main` `195f208`). Author/agent: Antigravity (Worker A, on behalf of Obada Shabanieh).

## Changes

- Unified Packet **GP-01** (`docs/plans/gis-pro/GP-01.md`), Packet **GP-03** (`docs/plans/gis-pro/GP-03.md`), and the 6 Owner/Boss-approved Admin Dashboard Layer/Feature Management schema and API additions (`docs/plans/world-class-gis-benchmark.md`) in code commit `88a51aa`:
- **Database migration (`apps/api/migrations/013_gis_pro.sql`):**
  - Wrapped in `BEGIN; ... COMMIT;` with `-- Apply to a live database only with the owner's approval.` (NOT applied to Neon).
  - Created `gis.layer_groups` (`z_index`, `project_id`, `published`, soft-delete, live/project partial indexes) and `gis.basemap_overrides` (`hide_building`, `hide_road`, `clear_zone`, GiST/live/source indexes, `ST_IsValid`, `<= 5000` points).
  - Expanded `gis.layers` with deterministic `DO $$` constraint replacement (`kind IN ('general','buildings','areas','routes','zoning')`), `group_id`, `z_index`, `style` (16 KiB), `crs_source` (`EPSG:4326`/`32637`/`22770`/`22780`/`local`), `description` (1000 chars), `field_schema` (16 KiB JSON array), `metadata` (8 KiB JSON object), `locked`, `strict_schema`, `min_zoom`/`max_zoom` (`0..22` with `min_zoom <= max_zoom`), `review_status` (`draft`/`in_review`/`approved`/`changes_requested`), `review_note` (500 chars), and `layers_group_idx`.
  - Expanded `gis.features` with `MULTILINESTRING`/`MULTIPOLYGON` and `ST_NPoints <= 10000`, `style` (4 KiB), `basemap_source_id`, `linked_parcel_id`, and partial indexes.
  - Expanded `gis.history` `entity_type` check to include `layer_group` and `basemap_override`, added `history_created_idx` and `history_entity_version_idx`, and revoked `PUBLIC` privileges on the two new tables.
  - Left `apps/api/scripts/local-db.mjs` and `apps/api/scripts/migrations.mjs` untouched (auto-discovery picked up `001`–`013` cleanly).
- **Shared contracts (`packages/shared/src/map.ts`, `packages/shared/src/map.test.ts`):**
  - Expanded `geometrySchema` for `MultiLineString`, `MultiPolygon`, polygon holes (`1..100` rings), `MAX_GEOMETRY_VERTICES = 10000`, `geometryPositions`, and `countGeometryVertices`.
  - Added `MAP_LAYER_KINDS` (5 kinds), `CRS_SOURCES`, `featureStyleSchema`, `thematicRuleSchema`, `layerStyleSchema`, `fieldSchemaItemSchema` / `fieldSchemaListSchema` (unique keys, max 50) + `validatePropertiesAgainstFieldSchema`, `layerMetadataSchema`, `reviewStatusSchema`, `layerGroup*`, `layerCatalogItemSchema`, `layerCatalogSchema`, `basemapOverride*`, `publishedBasemapOverrideSchema`, `featuresPageSchema`, `batchFeatureMutationSchema`, `duplicateLayerInputSchema`, `gisHistoryEntrySchema` / `GisHistoryEntry` / `GIS_HISTORY_ENTITY_TYPES` (prefixed `gis` to avoid star-export collision with `packages/shared/src/realestate` `historyEntrySchema`), `batchImportInputSchema`, and expanded `mapSchema`, `publishedFeatureSchema`, `publishedLayerSchema`, and `publishedLayersSchema`.
  - Preserved TypeScript source compatibility on `Layer`, `LayerInput`, `MapData`, `PublishedLayer`, and `PublishedLayers` by typing newly added defaulted keys as optional while keeping Zod runtime defaults.
- **Minimal compile-safe `apps/web` `Multi*` narrowing (no Admin UI work):**
  - Updated `apps/web/src/map/spatial.ts`, `apps/web/src/components/MeasurementSummary.tsx`, `apps/web/src/map/MapCanvas.tsx`, `apps/web/src/map/MapWorkspace.tsx`, `apps/web/src/components/FeatureInspector.tsx`, `apps/web/src/lib/marota-registration.ts`, and `apps/web/src/lib/map-store.ts` (preserving `zoning.ts` and `marota-supplement.ts` untouched).
- **Scaled & governed Team Map API (`apps/api/src/v1/app.ts`, `apps/api/src/v1/team-map.ts`, `apps/api/src/v1/team-map.db.test.ts`, `docs/api/realestate.md`):**
  - Added `"PATCH"` to CORS `allowMethods` and raised the body limit to `2 MiB` exclusively on `/manage/map/import` (`128 KiB` elsewhere).
  - Implemented `GET /manage/map` (`?metaOnly=1`), `GET /manage/map/layers`, `GET /manage/map/features` (`layerId`, `groupId`, `bbox`, `q`, `sort`, `dir`, `limit`, composite `cursor`), `PUT`/`DELETE /manage/map/groups/:id` (unlink & `?cascade=1`), `PUT`/`DELETE /manage/map/layers/:id`, `POST /manage/map/layers/:id/duplicate`, `PUT`/`DELETE /manage/map/features/:id`, `PATCH /manage/map/features/batch`, `POST /manage/map/import` (single atomic CTE), `PUT`/`DELETE /manage/map/overrides/:id`, `GET /manage/map/history`, `POST /manage/map/history/:id/restore`, `GET /map-layers` (groups, `zIndex`, `style`, MultiPolygon area, opted-in `showToClients` `extraProperties` excluding `notes`, and `clientAccess` filtering), and `GET /basemap-overrides`.
  - Documented all new routes and limits in `docs/api/realestate.md`.

## Verification

- `pnpm typecheck`: passed with 0 errors across all 5 workspace packages (`packages/ui`, `packages/shared`, `apps/api`, `apps/portal`, `apps/web`).
- `pnpm test`: **464/464 passed** across 66 test files (`packages/ui`: 4, `packages/shared`: 101 including `src/map.test.ts`, `apps/portal`: 52, `apps/api`: 130, `apps/web`: 177).
- `pnpm build`: passed cleanly (`apps/portal` and `apps/web` production bundles built with 0 errors).
- Real local Docker PostgreSQL 17 / PostGIS 3.5 (`pnpm --filter @damascus/api db:up`):
  - Auto-discovered and applied all 13 migrations (`001_shared_map.sql` through `013_gis_pro.sql`) with 0 errors and seeded 149 admin areas.
  - `pnpm --filter @damascus/api exec vitest run -c vitest.db.config.ts src/v1/team-map.db.test.ts`: **11/11 passed** (covering all GP-01/GP-03/Admin endpoints, RBAC, `locked`, `strict_schema`, `allowedGeometries`, `showToClients`, `batch`, `duplicate`, `import`, `overrides`, `history`/`restore`, and `clientAccess` filtering).
  - Full `pnpm --filter @damascus/api test:db`: **18/18 test files, 228/228 passed** with 0 regressions; container stopped afterwards with `pnpm --filter @damascus/api db:down`.
- `pnpm run format:handoff` and `pnpm run test:handoff`: verified after writing this record.
- Not run in this session: Playwright E2E (`pnpm e2e`), `pnpm run test:basemap`, live Neon SQL migration, Cloudflare Workers deployment, or real-device browser checks.

## Risks and next steps

- **Migration `013_gis_pro.sql` is NOT applied to Neon (`pilot-v1`).** Do not deploy an API build containing these routes before explicit owner approval to apply `013_gis_pro.sql` on Neon.
- **Notes for Agent B (Admin Dashboard UI `/admin/layers` & `/admin/map`):**
  - Import GIS history contracts as `gisHistoryEntrySchema`, `GisHistoryEntry`, `GIS_HISTORY_ENTITY_TYPES`, and `GisHistoryEntityType` from `@damascus/shared` (the unprefixed `historyEntrySchema` belongs to `./realestate`).
  - Locked-layer mutation refusals by non-supervisors return HTTP `403` with `{ error: "access_denied" }` to stay within `ApiError["error"]`.
  - `GET /map-layers` omits `style` when `null` and omits `extraProperties` when empty; client-visible custom fields require `showToClients: true` on the layer's `fieldSchema` (supervisor-only to toggle on), and `notes` is never exposed to clients.
  - `POST /manage/map/import` accepts up to `2 MiB` and `500` features per batch (`128 KiB` on all other JSON endpoints).
- Earlier local WIP branch `obada/gp01-core-contracts` (`087d982`) remains unpushed locally.
- Next steps: Main Boss reviews `obada/gis-admin-foundation`, merges/bridges approved work as appropriate, and hands off verified contracts/endpoints to Agent B for `/admin/layers` and upgraded `/admin/map` UI.
