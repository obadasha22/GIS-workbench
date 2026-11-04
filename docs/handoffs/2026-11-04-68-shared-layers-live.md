# Handoff: 2026-11-04, shared layers live on the pilot preview

Branch: `obada/shared-layers`, deployment from `e51eaee` (record 67). Author/agent: Claude Code
(Claude Opus 5.5). The owner answered "Yes, apply and deploy" to applying migration 009 to
`pilot-v1` and deploying the preview.

## Changes

- **Migration 009 on Neon `pilot-v1`.** Before: `gis.layers`, `gis.features` and `gis.history`
  had 0 rows each, and 009's columns and index were absent. Applied
  `apps/api/migrations/009_team_layers.sql` in one transaction. After: `layers.kind`,
  `layers.published`, `layers.deleted_at`, `features.deleted_at` and `features_live_layer_idx`
  exist; row counts unchanged (0). No data was written or deleted.
- **Preview deploy.** `pnpm build:preview` with the Neon media base URL, then from `apps/api`
  with the SAAE Wrangler profile (`XDG_CONFIG_HOME` → `.wrangler-saae`): dry run, then
  `wrangler deploy --env preview --keep-vars --tag git-e51eaee`. Version
  `5c53b15b-23fe-42e7-b250-b1644a4749fb` at `https://damascus-gis-preview.saae-syria.workers.dev`.
  10 changed assets uploaded; startup 125 ms. Dashboard variables kept; no secrets touched.

## Verification

- Live, signed out: `/`, `/admin/map` 200; `/healthz` 200 `ok: true`; `/api/v1/map-layers` and
  `/api/v1/manage/map` 403 `access_denied`; the removed `/api/map` 404.
- Live portal entry `/assets/index-BgOYWH7o.js` and admin entry
  `/admin/assets/index-DAkaQdK8.js` are SHA-256 identical to the local build. The clients' map
  chunk that reads `/map-layers` is served (200).
- In-app browser: `/admin/map` asks to sign in; the only console errors are the signed-out
  401/403.
- Not run: signed-in drawing, publishing and the clients' map on the live preview; a real
  iPhone; `pnpm e2e`. Code checks are in record 67.

## Risks and next steps

- Sign in as an editor at `/admin/map`: make a Buildings layer, draw a building, then as a
  supervisor turn on "Show on the clients' map" and check it on `/` as a member.
- Browsers with shapes saved locally before this deploy get the one-time move offer on
  `/admin/map`.
- The branch is not pushed; `main` does not have records 67–68. Pushing or merging needs the
  owner's yes. No new risks beyond record 67.
