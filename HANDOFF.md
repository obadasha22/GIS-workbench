# GIS platform handoff

Date: 2026-10-18 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `feat/syria-open-gis`; owner explicitly authorized publishing this work to `main`.

Latest record: [Owner-approved main integration and collaborator access](docs/handoffs/2026-10-18-07-main-access.md).

## Current project state

- The owner requested removal of frontend sign-in, core GIS tools, and a detailed
  Syria-only map. The new public editor saves to browser storage and makes no
  Neon Auth or protected API requests. It does not expose private team data.
- The other chat was preparing/deploying a preview in `feat/shared-map-editor`.
  Its uncommitted source was copied into an isolated worktree and preserved in
  two local snapshot commits before these edits. That checkout was not changed.
- Country/governorate GeoJSON and provenance are bundled under
  `apps/web/public/data`; boundaries represent 2017. Outside Syria is masked.
- The protected Worker API/migration remain in place and inactive. No live SQL,
  grants, remote account changes or real shared saves occurred in this task.
- The Syria workspace is deployed at
  https://damascus-gis-preview.double-h-design.workers.dev, Worker version
  `ce2bf81d-ac7d-47d4-bda5-c7821296b1ee`. The owner now authorized a fast-forward
  publication of the tested feature history to `origin/main`. This operation
  adds documentation only; it does not deploy or apply the prepared migration.
- GitHub confirms `yousefitesabbagh-ITE77` already has active repository write
  access. The earlier Neon collaborator invitation is still awaiting acceptance;
  no GIS project membership exists for him yet. The earlier Cloudflare invitation
  grants editor access to the GIS preview; its acceptance was not rechecked here.
- Previous records are immutable. Use pnpm in the platform; the historical
  prototype remains unchanged under `prototypes/damascus-gis`.

## Verification and limitations

See the latest record for checks and limits. Unit tests, types, production build,
security audit, handoff tests and browser tests have been exercised. Browser
storage is local and unencrypted; basemap access requires internet. No real
Safari/iPhone or live PostGIS verification is claimed. Satellite imagery, team
sync and advanced GIS/parcel workflows remain future work.

## Next agent

Read the brief, AGENTS and latest linked record. Preserve both active worktrees.
This delivery's main publication was explicitly authorized in chat. Future main
pushes, live SQL and deployments need their own owner approval. Validate
live routes/map/tools after any subsequent change and update the handoff with actual
results. Do not turn the protected API into anonymous shared writes.
