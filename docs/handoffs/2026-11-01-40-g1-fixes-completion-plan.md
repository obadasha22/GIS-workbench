# Handoff: 2026-11-01 Gate G1 review fixes and the completion plan for Phases 4 and 5

Branch: `p3/g1-fixes-qg85x2`. Author/agent: Claude Code (cloud session, continuing the
desktop session that reviewed Phase 3).

## Changes

- `b5eff00`: the G1 review fixes that were uncommitted on the desktop (moved to the cloud as a
  WIP snapshot), now a real commit. Both apps sign in with Neon Auth's SDK
  (`@neondatabase/auth` `0.7.0-beta`, exact pin) through `/api/auth/*`, which the Worker
  forwards to `NEON_AUTH_URL` so the session cookie is first-party on Safari
  (`apps/api/src/index.ts`, documented in `docs/api/realestate.md`). The back office reads the
  shared session (`apps/web/src/lib/auth.ts`); its own sign-in page is removed. Access routes
  and their database tests are extended; the listing page reveals the phone; built files under
  `/admin/assets/*` skip the Worker; `build:preview` builds both apps with
  `VITE_API_URL=/api/v1`; `docs/PILOT.md` follows code-based sign-up, trusted domains and custom
  SMTP.
- `pnpm-workspace.yaml`: `allowBuilds` named `core-js@3.50.0` while the lockfile has `3.51.0`,
  so a clean `pnpm install` refused to run scripts (CI's frozen install would fail too). It now
  names `core-js@3.51.0: false`.
- New `docs/plans/completion-plan.md`: the plan for the implementing AI from here to Gate G2:
  G1 close-out (G1-F), Phase 4 packets P4-1 … P4-6, Phase 5 packets P5-1 … P5-3, rules,
  checks, `CHANGES.md` format, open owner decisions with defaults, and the reviewer's checklist.
  Each packet names the existing routes, tables and columns it builds on (checked against the
  code on this branch).
- The Phase 3 plan moved from `.claude/deepseek/atlas-plan/PLAN.md` (a desktop working folder)
  to `docs/plans/phase-3-plan.md`, with a note that the completion plan replaces it from G1 on.

## Verification

Run in this session's Linux container (Node 22.23, pnpm 11.10), on the branch content of
`b5eff00` plus the docs of this commit:

- `pnpm install --frozen-lockfile`: failed before the `allowBuilds` fix ("Ignored build
  scripts: core-js@3.51.0"), passed after it.
- `pnpm typecheck`: passed.
- `pnpm test`: 292 passed (shared 53, portal 24, api 91, web 124).
- `pnpm build`: passed. `pnpm build:preview`: passed.
- `pnpm run test:basemap`: passed. `pnpm run test:handoff`: passed.
- `pnpm -C apps/api db:up` and `pnpm -C apps/api test:db`: 149 passed in 12 files, on a local
  Docker PostGIS (the Docker daemon had to be started in the container first). Never Neon.
- `pnpm e2e`: 28 passed (desktop and mobile Chromium). The first run failed to launch: the
  container's preinstalled Chromium is not the build Playwright 1.64.1 expects. It passed with
  a throwaway config outside git that set `launchOptions.executablePath`; no repository change.
- `pnpm run format:handoff` and `prettier --check` on the new plan files: passed.
- Not run: `wrangler dev` against a real Neon Auth branch, any real iPhone or Android, any
  deployment, any live SQL. The record-39 statement "E2E tests verified" was not backed by a
  run; this record's E2E result is the first one on the Phase 3 code.

## Risks and next steps

- `@neondatabase/auth` is a beta; keep the exact pin, keep SDK calls inside each app's
  `lib/auth.ts` (completion plan, G1-F task 5).
- Only `p3/contract-access` (`242587c`) is on GitHub; the branch names of record 39 were local.
  This branch carries the whole Phase 3 chain; one pull request to `main` would supersede pull
  request #11 (owner decides).
- E2E covers only the GIS workspace; G1-F task 2 adds a members' app spec. Token-renewal unit
  tests are missing (G1-F task 4).
- Next: the owner reviews the completion plan and the G1 result, answers the open decisions in
  its section 9, does the pilot's owner actions in `docs/PILOT.md`, and gives the go for
  Phase 4.
