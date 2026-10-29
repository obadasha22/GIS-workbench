# Handoff: 2026-10-29 Release branch: the five Phase 2 tracks merged

Branch: `release/platform-v1` (from `main` `d2e5df1`). Author/agent: Claude Opus 5.5 (Claude
Code) for yousef sabbagh.

## Changes

The owner asked for the Phase 2 work to reach `main` through one pull request. This branch
starts Phase 3 of `docs/PLATFORM_PLAN.md`: it merges the five tracks in the plan's order with
merge commits, so each track's history stays readable.

1. `track/research` (`c23a1ed`), Track A: catalog v2, standards mapping, market study,
   wireframes, brief draft (record 25).
2. `track/basemap` (`880cbad`), Track E: hybrid satellite view, Douma drone imagery, WorldPop
   density, file budget test (record 26).
3. `track/api` (`a177cc2`), Track B: the real-estate API (records 27, 28 and 30).
4. `track/backoffice` (`5541cc4`), Track C: the back office at `/admin` (record 32).
5. `track/portal` (`b5e4f6c`), Track D: the public portal in `apps/portal` (record 33).

Every merge conflicted only in `HANDOFF.md`, which each track had rewritten for its own
branch; the code, the lockfile and the shared locale files merged without conflicts. This
commit replaces `HANDOFF.md` with one text that describes all five tracks and links their
records. `main` already held pull request #9 (`contract/b5-gaps`), which Track B's routes build
on. Pull request #8 (`sharesOffered`) is still open and is not included.

Nothing else changed: the apps still run on the sample data, nothing is deployed, no SQL was
run against Neon and no bucket was created.

## Verification

- On this branch, from the repository root: `pnpm install --frozen-lockfile` (the merged
  lockfile is consistent), `pnpm test` (shared 49, portal 16, API 70, web 108),
  `pnpm typecheck`, `pnpm run test:basemap` (62), `pnpm build` (web 11,489 files, under the
  Worker's 20,000; portal 9 files; only the old chunk-size warning), `pnpm run test:handoff`
  and `pnpm run format:handoff` passed.
- Not run on this branch: the API's database tests (`pnpm -C apps/api test:db`), because Docker
  was not running; they passed on `track/api` (126/126) before `main` gained pull request #9.
  Also not run: E2E, a real phone or Safari, Neon, R2, Workers AI and deployment.
- Before the merge, the owner tried each track by hand on 2026-10-29 from a written test list
  (portal, back office, basemap layers, API tests, research documents), all passing; those
  checks ran on the track branches, not on this merge.

## Risks and next steps

- Run `pnpm -C apps/api db:up` and `pnpm -C apps/api test:db` with Docker before building on
  the API, to confirm the database tests on the merged code.
- Phase 3 work left (plan section "Phase 3"): merge pull request #8 and add `shares_offered` to
  the API; swap the back office's `src/admin/data/store.ts` and the portal's
  `src/data/index.ts` for API calls; one Worker serving `/` (portal) and `/admin` (back office),
  which replaces today's editor at `/`; Neon Auth (and dropping the development role switcher);
  R2 for photos; the pilot area; a real iPhone check. Deploying and applying migrations to the
  live database need separate owner approval.
- Each track's deferred items and contract notes are in its own record (25–33).
- No new data, security or deployment risks: this branch only combines reviewed track
  branches.
