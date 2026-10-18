# GIS platform handoff

Date: 2026-10-18 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Delivery target: `main`, explicitly authorized by the owner in chat.

Latest record: [Explicit pnpm dependency build policy](docs/handoffs/2026-10-18-04-pnpm-build-policy.md).

## Current project state

- `apps/web`, `apps/api`, `packages/shared`, authentication, translations, workspace
  configuration, lockfile and `docs/PROJECT_BRIEF.md` are preserved from existing main.
- The earlier standalone prototype from `feat/damascus-platform` at `a78b50a`
  is preserved under `prototypes/damascus-gis`. It has local IndexedDB storage and
  is reference material for selective reuse, not the authenticated platform entry point.
- Continue platform development from main, following `AGENTS.md` and the brief.
  Root commands use pnpm; prototype commands use npm in its own folder.
- Main now has per-push handoff instructions, automatic local hook installation,
  handoff tests and GitHub CI. Every outgoing tip must add a new linked root
  `docs/handoffs/` record and update this file; earlier records stay immutable.
- The first main CI run passed the prototype job but stopped platform installation
  because pnpm 11 requires explicit dependency build-script decisions. The workspace
  now permits only the locked esbuild/workerd installers and denies core-js's
  informational postinstall. Dependency versions and the lockfile stay unchanged.
- Main pushes remain blocked unless the owner explicitly authorizes the exact
  outgoing commit. The one-shot local approval key must be removed after pushing.
- CI reports violations after receipt; local hooks require setup in each clone.
  There is no server-side push rejection. Do not claim absolute enforcement.

## Verification and limitations

See the latest record for actual checks. No deployment, live database operation,
browser-data deletion or paid service has been authorized. Real authentication
E2E creates users in a remote service and was not run without a configured test
environment. No new UI or real iPhone/Safari verification is claimed.

## Next agent

Read the brief and latest record, inspect status/remotes, install hooks, implement
only the requested change, verify it, then add a fresh record and summary update
before an owner-authorized push. Never overwrite the platform with the prototype.
