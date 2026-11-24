# Handoff: 2026-11-24, Team map import and history restore RBAC hardening (record 92)

Branch: `obada/gis-admin-foundation` (on `obadasha22/GIS-workbench`, top of `3e21adc`). Author/agent: Antigravity (Worker A, on behalf of Obada Shabanieh).

## Changes

- Closed the two RBAC findings from Main Boss's audit of `3e21adc` in code commit `b442c54`:
- **`POST /manage/map/import` (`apps/api/src/v1/team-map.ts`):**
  - Added `changesClientVisibleFields` helper to detect adding, removing, disabling, or modifying `showToClients: true` items in `fieldSchema`.
  - Before running the `ON CONFLICT (id) DO UPDATE` CTE for non-supervisors (`!isSupervisor`), queried existing live (`deleted_at IS NULL`) rows matching:
    - `input.group?.id` in `gis.layer_groups` → rejects `403 access_denied` if `published = true`.
    - `input.layers.map(l => l.id)` in `gis.layers` → rejects `403 access_denied` if `published = true`, `locked = true`, `review_status IN ('approved', 'changes_requested')`, or `changesClientVisibleFields(incoming.fieldSchema, existing.field_schema)` is true.
    - `input.features.map(f => f.id)` in `gis.features JOIN gis.layers` → rejects `403 access_denied` if `f.published = true` or `l.locked = true`.
- **`POST /manage/map/history/:id/restore` (`apps/api/src/v1/team-map.ts`):**
  - On `layer` restore for `!isSupervisor`, also rejects `403 access_denied` if either the current layer OR the snapshot has `review_status IN ('approved', 'changes_requested')`, or if the snapshot introduces any `fieldSchema` item with `showToClients: true` not already `showToClients: true` on the live layer.
  - On `feature` restore, validates `snap.layerId` with `mapIdSchema.safeParse` before querying `$2::uuid`, returning `409 conflict` when invalid instead of raising a Postgres UUID cast error.
- **PostGIS DB regression tests (`apps/api/src/v1/team-map.db.test.ts`):**
  - Added DB tests verifying non-supervisor `POST /manage/map/import` returns `403 access_denied` and leaves DB rows intact for existing published groups, published/locked/`showToClients` layers, and published/locked-layer features.
  - Added DB tests verifying non-supervisor `POST /manage/map/history/:id/restore` returns `403 access_denied` on snapshots with `showToClients: true` or `reviewStatus: "approved"` (and over an approved live layer), plus `409 conflict` on a malformed non-UUID `layerId` feature snapshot.

## Verification

- `pnpm typecheck`: passed with 0 errors across all 5 workspace packages (`packages/ui`, `packages/shared`, `apps/api`, `apps/portal`, `apps/web`).
- `pnpm test`: **464/464 passed** across 66 test files (`packages/ui`: 4, `packages/shared`: 101, `apps/portal`: 52, `apps/api`: 130, `apps/web`: 177).
- `pnpm build`: passed cleanly (`apps/portal` and `apps/web` production bundles built with 0 errors).
- Real local Docker PostgreSQL 17 / PostGIS 3.5 (`db:up` → `test:db` → `db:down`):
  - All 13 migrations (`001`–`013_gis_pro.sql`) applied cleanly; 149 admin areas seeded.
  - Full `pnpm --filter @damascus/api test:db`: **18/18 test files, 230/230 passed** (including **13/13** in `src/v1/team-map.db.test.ts`); container stopped afterwards with `db:down`.
- `pnpm run format:handoff` and `pnpm run test:handoff`: verified after writing this record.
- Not run in this session: Playwright E2E (`pnpm e2e`), `pnpm run test:basemap`, live Neon SQL migration, Cloudflare Workers deployment, or real-device browser checks.

## Risks and next steps

- No new risks identified; `apps/api/migrations/013_gis_pro.sql` remains unapplied on Neon (`pilot-v1`) pending explicit owner approval before deploying any Worker build from this branch.
- Next steps: Main Boss re-verifies `obada/gis-admin-foundation` (`b442c54` + this handoff tip commit) and unlocks Agent B to build `/admin/layers` and upgraded `/admin/map` UI against these verified contracts and endpoints.
