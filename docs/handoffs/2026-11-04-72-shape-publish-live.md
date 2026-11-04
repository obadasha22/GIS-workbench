# Handoff: 2026-11-04, show one shape on the clients' map, live and in main

Branch: `obada/shape-publish`, deployment from `be12eb7` (record 71). Author/agent: Claude Code
(Claude Opus 5.5). The owner answered "Yes, all three" to applying migration 010, deploying the
preview and pushing to `main`.

## Changes

- **Migration 010 on Neon `pilot-v1`.** Before: no `gis.features.published`; 1 layer, 4 shapes,
  12 history rows. Applied `apps/api/migrations/010_shape_published.sql` in one transaction.
  After: the column and `features_published_idx` exist; row counts unchanged. No data written.
- **Preview deploy**:
  - `pnpm build:preview` with the Neon media base URL;
  - from `apps/api` with the SAAE Wrangler profile, a dry run, then
    `wrangler deploy --env preview --keep-vars --tag git-be12eb7`;
  - version `661fbaf4-756f-485f-9c6c-cff8f699cac5`; 9 changed assets; startup 71 ms;
  - dashboard variables kept, no secrets touched.
- `main` is fast-forwarded to this record's commit.

## Verification

- Live, signed out: `/`, `/admin/map`, `/healthz` 200; `/api/v1/map-layers` and
  `/api/v1/manage/map` 403.
- Live portal entry `/assets/index-mdXlBw8i.js` and admin entry
  `/admin/assets/index-B5lHgOL0.js` are SHA-256 identical to the local build; the admin entry
  carries the new shape checkbox.
- Read-only on `pilot-v1`: the one live layer (Buildings, not shown) has 1 live shape, 0 shown
  to members.
- Code checks are in record 71.
- Not run: ticking the checkbox signed in on the live preview (the agent's browser is signed
  out), a real iPhone, `pnpm e2e`.

## Risks and next steps

- Reload `/admin/map`. As an admin, open the drawn building, tick "Show on the clients' map",
  save, then check it on `/` as a member.
- No new risks beyond record 71.
