# Handoff: 2026-11-05, photos and the simpler back office, live on the preview

Branch: `obada/admin-simple`, deployment from `c6e9750` (records 75 and 76). Author/agent: Claude
Code (Claude Opus 5.5). The owner answered "Yes, deploy preview".

## Changes

- **Preview deploy:**
  - `pnpm build:preview` with the Neon media base URL;
  - from `apps/api` with the SAAE Wrangler profile, a dry run (same bindings as before), then
    `wrangler deploy --env preview --keep-vars --tag git-c6e9750`.
- Version `5d3e9fa8-83af-45ec-aa2b-cfd4fff8538b` of `damascus-gis-preview`; 10 changed assets.
- Dashboard variables were kept and no secrets were touched. No migration: records 75–76 need
  none.
- Not pushed and not in `main`.

## Verification

- Live, signed out:
  - `/`, `/admin`, `/admin/listings`, `/healthz` and `/healthz/db`: 200;
  - `GET /api/v1/manage/listings`, `GET /api/v1/manage/parcels/:id/media` and
    `PUT /api/v1/manage/media/:id`: 403. The PUT route did not exist before this.
- The live entries are SHA-256 identical to the local build, and the admin entry carries the
  small-copy key (`-480`) and the per-person menu prefs:
  - admin entry `/admin/assets/index-5dWybgBe.js`;
  - portal entry `/assets/index-B9r9iWws.js`.
- Code checks are in records 75 and 76.
- Not run:
  - anything signed in, because the agent's browser is signed out;
  - a real upload to Neon storage, and whether it returns the stored `Cache-Control`;
  - `pnpm e2e`;
  - a real iPhone.

## Risks and next steps

- Signed in as the admin on the preview:
  1. Open a listing and add two or three photos. Star one as the cover.
  2. Check that the listings list and Home show its cover thumbnail.
  3. In the browser's network panel, check that the list loads the `…-480.webp` file and that
     both files answer with `Cache-Control: public, max-age=31536000, immutable`.
  4. Check the photo on the clients' map `/`.
- Try the grouped menu and "Customize your back office" on the phone.
- Pushing to `main` needs the owner's yes. The risks in records 75 and 76 still apply.
