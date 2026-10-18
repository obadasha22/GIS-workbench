# Handoff: explicit pnpm dependency build policy

Date: 2026-10-18 (Asia/Damascus). Agent: Codex. Target: GIS `main`.
Continues the owner's authorized main push and corrects its new CI setup.

## Changes

- The first main update is `e0f4fa1`. Its prototype CI job passed; the platform job
  stopped during fresh installation with `ERR_PNPM_IGNORED_BUILDS` for core-js,
  esbuild and workerd. This was not reproduced by the cached Windows installation.
- Added explicit, version-specific `allowBuilds` decisions in `pnpm-workspace.yaml`:
  allow esbuild 0.28.2 and workerd 1.20261012.1 binary installers; deny core-js
  3.50.0's informational postinstall. Other unreviewed scripts still fail closed.
- Reviewed the installed package manifests and installer entry points. No blanket
  script approval, strict-policy bypass, dependency upgrade or lockfile change.
- Updated the current handoff and added this fresh record. Earlier records are immutable.

## Verification

- Confirmed the failure in GitHub run `39108043110`; its handoff check passed.
- Consulted the primary pnpm build settings documentation for version-specific
  `allowBuilds` support and pnpm 11's strict dependency build behavior.
- Main integration's prior local checks passed: 5 platform tests, workspace types
  and build, 9 root hook tests, 9 prototype tests/build, and both formatting checks.
- `pnpm install --frozen-lockfile` and `pnpm rebuild esbuild workerd` passed
  locally. The follow-up GitHub run is the clean Linux installation check.
- No app source, auth behavior, database or UI changes. Auth E2E and real-device
  tests remain unrun, as documented in the preceding record.

## Risks and next steps

- An upgrade of these packages requires another reviewed version-specific build
  decision. Unlisted install scripts remain blocked by pnpm's strict default.
- Watch the follow-up CI run before declaring remote verification complete.
- Main approval is scoped to the correction commit and removed after pushing.
  Future pushes still require a new handoff and owner authorization for main.
- No deployment, live SQL, user creation, paid credits or data deletion performed.

Reference: [pnpm build settings](https://github.com/pnpm/pnpm.io/blob/main/docs/settings/build.md).
