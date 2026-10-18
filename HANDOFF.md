# GIS platform handoff

Date: 2026-10-18 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `feat/damascus-rif-basemap`, delivered by pull request to `main` (no direct main push).

Latest record: [Damascus + Rif Dimashq self-hosted basemap, phase 1](docs/handoffs/2026-10-18-08-damascus-rif-basemap.md).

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
- The deployed preview https://damascus-gis-preview.double-h-design.workers.dev (Worker
  version `ce2bf81d-ac7d-47d4-bda5-c7821296b1ee`) still serves the earlier Syria workspace.
  Obada deploys merged `main`; see `docs/DEPLOYMENT.md` for the steps and checks.
- The protected Worker API and prepared migration remain inactive. No live SQL, grants,
  remote account changes or deployments happened in this task. Shared saving, sign-in,
  sync and parcels are deferred, at zero cost.
- Previous records are immutable. Use pnpm in the platform; the historical prototype
  remains unchanged under `prototypes/damascus-gis`.

## Verification and limitations

See the latest record. Unit tests, types, production build, handoff tests and formatting
passed; desktop and mobile Chromium E2E passed on a locally installed older Chromium
build. Cloudflare serving of the new basemap, real Safari/iPhone, Firefox and WebKit are
unverified. Browser storage is local and unencrypted. Imagery, offline use, team sync and
parcel workflows remain future work.

## Next agent

Read the brief, AGENTS and the latest linked record. Push the branch and open the pull
request only with the owner's approval; never push or merge `main`, deploy, run live SQL
or install tools without separate approval. After any change, validate the map, drawing
tools and both languages, and record actual results in a new handoff.
