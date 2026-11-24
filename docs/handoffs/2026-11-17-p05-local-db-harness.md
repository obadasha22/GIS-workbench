# Handoff: 2026-11-17, P0.5 local database harness

Branch: `obada/atlas-v2-exclusion`, based on `3a7fcd1`. Author/agent: Codex, building on the
reviewed P0.5 implementation in the existing checkout.

## Changes

- `apps/api/scripts/local-db.mjs` discovers every numbered migration, prints its SHA-256,
  checks the existing Docker image and port binding, recreates `gis_test`, and verifies 21
  schema objects before loading geography. No migration SQL was changed.
- All 18 database suites use the same test-target guard. It accepts only a loopback PostgreSQL
  URL naming `gis_test`, with no query or fragment. This closes the `pg` host and port override
  bypass and avoids echoing credentials in invalid-URL errors. The regression tests exercise
  the pool entry point without connecting.
- Updated the local run instructions and migration-discovery references in the plans.

## Verification

- `pnpm --filter @damascus/api db:up` on local Docker PostGIS at `127.0.0.1:55432`: applied
  migrations 001–012, passed schema checks and loaded 149 administrative areas.
- `pnpm --filter @damascus/api test:db` against that test database: 221 passed across 18 files.
- `pnpm test`: 419 tests passed across five packages. `pnpm typecheck` and `pnpm build` passed.
  Vite reported large chunks during the app builds.

## Risks and next steps

P0.5 is verified locally. The alternate Docker port is machine-specific; see
[the pilot dry-run instructions](../PILOT.md#5-local-dry-run-reviewer-no-owner-accounts) for the
two matching environment variables. Browser E2E and iPhone Safari were not run because this
change is confined to the local test harness. No live SQL or deployment was performed.
