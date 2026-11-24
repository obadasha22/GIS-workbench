# Handoff: 2026-11-24, P1 Security — member edge-cache bypass, authenticated private media delivery, and legacy media audit (record 95)

Branch: `obada/p1-security-private-media` (off `origin/main` `5eb75d6`, code commit `d6d3ea7`). Author/agent: Antigravity (on behalf of Obada Shabanieh).

## Changes

- **Bypassed shared Cloudflare edge cache on all member-authenticated routes:**
  - Removed `edgeCache` / `canonicalSearch` middleware from every `access("member")` read route in `apps/api/src/v1/listings.ts` (`/listings/search`, `/listings/pins`, `/listings/map`, `/listings/shapes`, `/listings/:id`, `/projects/:id`), `apps/api/src/v1/parcels.ts` (`/parcels`, `/parcels/:id`), `apps/api/src/v1/catalog.ts` (`/catalog`), and `apps/api/src/v1/settings.ts` (`/settings/contact`).
  - Every member read route now emits `Cache-Control: private, no-store` and never reads/writes `caches.default` or emits `X-Client-Cache-Control` / `Cache-Control: public`, preventing cross-member Client Access Package leakage or stale rule reuse.
  - Hardened `apps/api/src/v1/cache.ts` (`edgeCache`) as defense-in-depth so any authenticated request (`user`, `claims`, `clientAccess`, or `Authorization` header) bypasses `caches.default`, strips `X-Client-Cache-Control`, and forces `Cache-Control: private, no-store`; truly anonymous `public` responses (none currently attached) never emit `X-Client-Cache-Control`.
  - Updated `apps/api/src/v1/app.ts`, `docs/api/realestate.md`, `apps/api/src/v1/cache.test.ts`, `public.test.ts`, `public.db.test.ts`, `catalog.db.test.ts`, and `manage-admin.db.test.ts`.
- **Implemented authenticated private media delivery (`GET /manage/media/:id/file`):**
  - Added `GET /manage/media/:id/file` in `apps/api/src/v1/media.ts` behind `access("back_office_read")` (denies unauthenticated/member callers with `403`, allows read-only `observer` + `editor` + `supervisor` + `admin` via `ownOnly(user) === null`, and restricts `agent` strictly to staff media on their own listings `l.author_id = user.id` or own projects `pr.created_by = user.id`, returning `404` for parcel media, other agents' media, public media, soft-deleted rows, and missing bucket objects, or `503 setup_required` when `PRIVATE_MEDIA` is unbound).
  - Streams bytes from `PRIVATE_MEDIA` with `Content-Type` from DB/metadata, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.
  - Added unit and real PostGIS DB tests in `apps/api/src/v1/media.test.ts` and `apps/api/src/v1/media.db.test.ts`.
  - Wired authenticated blob loading (`fetchMediaBlob(mediaId)`) via `Authorization: Bearer` headers (never tokens in URLs) in `apps/web/src/admin/data/store.ts`, `apps/web/src/admin/data/api.ts` (+ `api.test.ts`), `apps/web/src/admin/PhotoGallery.tsx` (`MediaImage` preview with `URL.createObjectURL` + unmount revocation), and `apps/web/src/admin/ReviewPage.tsx` (staff authority document preview and open/download button with unmount cleanup).
- **Added dry-run-only legacy private media audit script:**
  - Created `apps/api/scripts/audit-private-media.mjs` (and unit tests in `apps/api/scripts/audit-private-media.test.mjs`) that runs strictly inside `BEGIN TRANSACTION READ ONLY` … `ROLLBACK`, inspecting `realestate.media` for any `visibility = 'staff'` or `kind = 'document'` rows lacking the `staff/` prefix or expected `staff/<owner_type>/<owner_id>/<id>.<ext>` naming (plus any `public` rows under `staff/`), printing counts and offending row IDs as table/JSON without mutating DB or storage.

## Verification

- `pnpm typecheck`: passed with 0 errors across all 5 packages (`packages/ui`, `packages/shared`, `apps/api`, `apps/portal`, `apps/web`).
- `pnpm test`: **482 / 482 passed** across 69 test files (`packages/ui`: 4, `packages/shared`: 101, `apps/portal`: 52, `apps/api`: 136 including `cache.test.ts` 6/6, `media.test.ts` 15/15, `audit-private-media.test.mjs` 2/2, `apps/web`: 189 including `api.test.ts` 10/10).
- `pnpm build`: passed (`apps/portal` and `apps/web` built cleanly).
- Real Docker PostGIS (`pnpm --filter @damascus/api db:up && pnpm --filter @damascus/api test:db && pnpm --filter @damascus/api db:down`): **232 / 232 passed** across all 18 DB test files (including new `GET /manage/media/:id/file` role/ownership/header/404 coverage in `media.db.test.ts` and `private, no-store` assertions in `public.db.test.ts`, `catalog.db.test.ts`, and `manage-admin.db.test.ts`).
- Dry-run check of `node apps/api/scripts/audit-private-media.mjs --json` against the local PostGIS database: exited 0 and output valid read-only JSON summary.
- `pnpm run format:handoff` and `pnpm run test:handoff`: passed.
- Not run: Playwright E2E (`pnpm e2e`), live Neon `pilot-v1` audit/queries, Cloudflare Workers deployment, or real-device checks.

## Risks and next steps

- **Neon / Cloudflare untouched:** No live SQL, Neon migrations, or Cloudflare deployments were executed. When the owner is ready to check live data on Neon `pilot-v1`, run `DATABASE_URL=... node apps/api/scripts/audit-private-media.mjs` (read-only dry run) to verify whether any legacy staff/document rows lack the `staff/` prefix before planning any remediation.
- **No schema migration required:** All changes operate on the existing `realestate.media` schema (`002_realestate.sql`).
- **Next step:** Review and merge `obada/p1-security-private-media` with owner approval, and verify private authority document preview/download signed in as supervisor and agent on preview once deployed.
