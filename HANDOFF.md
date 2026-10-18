# GIS platform handoff

Date: 2026-10-19 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `release/gis-basemap-live-20261019`, based on merged `main` at `ef853e5`.

Latest record: [Verified live Damascus/Rif deployment](docs/handoffs/2026-10-19-09-basemap-live.md).

## Current project state

- Scope is the Damascus and Rif Dimashq governorates only (owner decision; it replaces
  the earlier Syria-only expansion). The public editor has no sign-in, saves to browser
  storage and makes no Neon Auth or protected API requests.
- The map is clipped to the union of the two OCHA COD-AB governorates: outside is plain
  background and the camera stays in the region. Saves, edits, imports and GPS positions
  must lie inside the union. Boundaries are humanitarian, not legal or cadastral.
- The basemap is self-hosted: a committed PMTiles archive is unpacked into static z/x/y
  tiles before `dev`/`build` and read through MapLibre's `basemap://` protocol, with the
  Liberty style and Arabic/English names. The app requests nothing outside its origin.
- The deployed preview https://damascus-gis-preview.double-h-design.workers.dev now
  serves the merged Damascus/Rif workspace from `ef853e5`, Worker version
  `4db5e695-e948-4c79-93da-44891b260538`, tagged `git-ef853e5`.
  Live static files were verified against the production build; see the latest record.
- The protected Worker API and prepared migration remain inactive. No live SQL, grants,
  remote account changes happened in this task. Deployment was explicitly authorized
  by the owner. Shared saving, sign-in,
  sync and parcels are deferred, at zero cost.
- Previous records are immutable. Use pnpm in the platform; the historical prototype
  remains unchanged under `prototypes/damascus-gis`.

## Verification and limitations

See the latest record. Unit tests, types, production build, handoff tests and formatting
passed. All 12 local desktop/mobile Chromium E2E cases passed with the installed
Playwright browser. Cloudflare serving of tiles, glyphs, boundaries and entry assets
was verified against this build. Real Safari/iPhone, Firefox and WebKit are unverified.
Browser storage is local and unencrypted. Imagery, offline use, team sync and
parcel workflows remain future work.

## Next agent

Read the brief, AGENTS and the latest linked record. The owner explicitly authorized
this main publication and live deployment. Future main pushes, deployments and live
SQL need separate owner approval. After any change, validate the map, drawing
tools and both languages, and record actual results in a new handoff.
