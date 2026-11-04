# Handoff: 2026-11-05, client access packages, live and in main

Branch: `obada/client-access`, deployment from `01d5ee9` (record 73). Author/agent: Claude Code
(Claude Opus 5.5). The owner answered "Yes, all three" to applying migration 011, deploying the
preview and pushing to `main`.

## Changes

- **Migration 011 on Neon `pilot-v1`.** Before: no access objects; 1 user (no clients), 1 user
  event, 2 history rows, 0 listings. Applied `apps/api/migrations/011_access_packages.sql` in
  one transaction. After: `realestate.access_packages` with the one seeded default
  "Everything" (full rules), the three user columns and `user_events.access`. Other row counts
  unchanged.
- **Preview deploy**, after the migration as record 73 requires:
  - `pnpm build:preview` with the Neon media base URL;
  - from `apps/api` with the SAAE Wrangler profile, a dry run, then
    `wrangler deploy --env preview --keep-vars --tag git-01d5ee9`;
  - version `388abc2e-ec7e-42e8-8145-fb72981a0021`; 10 changed assets;
  - dashboard variables kept, no secrets touched.
- `main` is fast-forwarded to this record's commit.

## Verification

- Live, signed out:
  - `/`, `/admin/access` and `/healthz`: 200;
  - `/api/v1/me/access`, `/api/v1/manage/access-packages` and `/api/v1/map-layers`: 403.
- The live portal entry `/assets/index-C29WL5PR.js` and admin entry
  `/admin/assets/index-66tVo6VA.js` are SHA-256 identical to the local build. The admin entry
  carries the client-access routes.
- Read-only on `pilot-v1` after the migration: see Changes.
- Code checks are in record 73.
- Not run:
  - signed in on the live preview (the agent's browser is signed out);
  - a limited client's view;
  - a real iPhone;
  - `pnpm e2e`.

## Risks and next steps

- Reload `/admin/access` signed in as the admin and check that the "Everything" package shows.
- Build a narrower package. Approve or assign a test client to it, then check `/` as that
  client: hidden types, no prices or contact if switched off.
- The risks in record 73 still apply: up to five minutes of browser cache after a change, and
  public photo URLs.
