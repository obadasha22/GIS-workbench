# Handoff: 2026-11-04, SAAE map styling live on the pilot preview and in main

Branch: `obada/saae-map`, deployment from `cca603b` (record 69). Author/agent: Claude Code
(Claude Opus 5.5). The owner answered "Deploy and push" to deploying record 69 to the preview
and pushing it to `main`.

## Changes

- Preview deploy: `pnpm build:preview` with the Neon media base URL, then from `apps/api` with
  the SAAE Wrangler profile, a dry run and `wrangler deploy --env preview --keep-vars --tag
git-cca603b`. Version `55ac7f6b-3ed4-45ea-bdf0-195bda39d05a` at
  `https://damascus-gis-preview.saae-syria.workers.dev`. 8 changed assets uploaded; startup
  106 ms. Dashboard variables kept; no secrets touched. No migration and no SQL.
- `main` is fast-forwarded to this record's commit, which adds only this record and the
  `HANDOFF.md` update on top of `cca603b`.

## Verification

- Live, signed out: `/`, `/admin/map`, `/healthz` 200; `/api/v1/map-layers` 403.
- Live portal entry `/assets/index-Cu_H0bV5.js` and admin entry
  `/admin/assets/index-DJE7nW6R.js` are SHA-256 identical to the local build. The served bundles
  that carry the SAAE credit return 200; no admin bundle contains "Source: OpenStreetMap".
- Code checks and the local browser check are in record 69.
- Not run: the signed-in map on the live preview (the agent's browser is signed out), a real
  iPhone, `pnpm e2e`.

## Risks and next steps

- Reload `/admin/map` and `/` once to get the new bundles. Then check the drawn building on the
  team map, with and without "3D buildings", and the credits on both maps.
- No new risks beyond record 69.
