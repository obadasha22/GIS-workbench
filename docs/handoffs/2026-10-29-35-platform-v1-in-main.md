# Handoff: 2026-10-29 Phase 2 in main: release/platform-v1 merged after listing shares

Branch: `main` (merged from `obada/merge-platform-v1`). Author/agent: Claude Code (Claude Opus
5.5), at the owner's request in chat ("we need this in main").

## Changes

- `release/platform-v1` (`9a525be`, pull request #10) was merged into `main` (`085dbd8`) with a
  merge commit. The branch was made before pull request #8 (`sharesOffered`) reached `main`, so
  GitHub showed the pull request as conflicting. The teammate's branch was not changed.
- The only conflict was `HANDOFF.md`. The merge commit takes the release text and adds record 29
  (listing shares) to the Phase 2 records; this commit then describes the state on `main`.
- One code fix the combination needed: `apps/portal/src/data/fixtures.ts` builds the sample
  search cards and now copies `listing.sharesOffered` into each card. Without it the portal
  typecheck and build failed, because pull request #8 added `sharesOffered` to the card shape.
- Record 34 and the track records are unchanged.

## Verification

- On the merged code: `pnpm install --frozen-lockfile` passed. `pnpm test` passed: shared 50,
  portal 16, API 70, web 108. `pnpm run test:basemap` passed.
- Before the fix, `pnpm typecheck` and `pnpm build` failed in `apps/portal` only (the missing
  `sharesOffered`). After the fix, `pnpm typecheck`, `pnpm build`, `pnpm run test:handoff` and
  `pnpm run format:handoff` passed, and the main handoff check passed against `085dbd8`.
- Not run: the API's database tests (they need Docker and a local PostGIS), E2E, a browser
  check of the portal and the back office, real phones, Neon, R2, deployment.

## Risks and next steps

- The API does not read or write `shares_offered` yet: the search card SQL in
  `apps/api/src/v1/search.ts` leaves `sharesOffered` out, so clients see no shares until Track B
  adds it. Migration 002 already has the column.
- Nothing was deployed and no SQL was run. Deploying and applying migrations need separate
  owner approval.
- Next: the Phase 3 steps in `HANDOFF.md`. The owner updates the Phase 2 tasks in the SAAE TMS
  (GIS project).
