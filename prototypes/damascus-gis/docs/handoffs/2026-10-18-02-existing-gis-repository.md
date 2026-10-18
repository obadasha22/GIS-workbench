# Handoff: correct push destination to existing GIS repository

Date: 2026-10-18 (Asia/Damascus). Agent: Codex.
Branch: `feat/damascus-platform`.
Authorized repository: https://github.com/obadasha22/GIS (private).

## Changes

- The owner corrected the destination after the initial push: use the existing
  `obadasha22/GIS` repository, not the newly created `damascus-gis` repository.
- Inspected GIS branches and source before pushing. Its main branch already has
  a pnpm monorepo, API/shared packages, authentication, translations and E2E tests.
  Main was at `148b84c8c697e6d619b4623317a0477618d253f3` during inspection.
- Retargeted `origin` to GIS and retained the prior destination as
  `prototype-backup`. Push only this previously absent feature branch; preserve
  GIS main, all existing platform files and the owner's original repository history.
- Updated current handoff, README and AI instructions to explain that this local
  checkout is the earlier prototype and has independent history from GIS main.
  Existing handoff records remain unchanged. No application code changes.

## Verification

- Confirmed GIS is private, its default branch is main, and the destination feature
  branch did not already exist. Read its AGENTS, README and project brief.
- The prior handoff records this session's passing 9 model tests, 7 handoff tests,
  production build, formatting and successful GitHub CI on the initial destination.
- Repeated local validation for this correction: 9 model tests and 7 handoff tests
  passed; production build and formatting passed. The existing Vite bundle-size
  warning remains. Check the GitHub run separately for the remote outcome.
- Previous browser attempts timed out; visual/mobile/Safari checks remain unavailable.
  This correction changes documentation and Git remotes only.

## Risks and next steps

- This branch is an independent prototype snapshot, not an integration into the
  existing monorepo. Do not merge it over main or force-push to main. Continue
  platform work from main, following its brief's selective reuse instructions.
- Handoff checks apply to this branch; they have not been installed into GIS main.
  Extending them to the monorepo needs a normal branch based on main with its own
  pnpm-compatible setup, preserving the existing instructions and application.
- The mistakenly created `damascus-gis` repository still exists. It was not deleted
  because deletion requires the owner's explicit approval.
- Local hooks must be installed in each clone and can be bypassed; CI flags
  violations after receipt, without server-side push rejection.
- No deploy, live database operation, data deletion or main-branch update is authorized.
