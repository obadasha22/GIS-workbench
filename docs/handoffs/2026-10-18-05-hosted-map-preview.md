# Handoff: hosted map preview and shared editor preparation

Branch: `feat/shared-map-editor`. Author/agent: Codex.
Date: 2026-10-18 (Asia/Damascus).

## Changes

- Replaced the signed-in placeholder with a translated layer/feature workspace,
  point/line/simple-polygon drawing and geometry editing, search, visibility and
  GeoJSON export. Reused the prototype's MapLibre/Terra Draw approach without
  modifying it or replacing platform authentication and translations.
- Added a public basemap preview at the landing page and `/preview`. It exposes
  no member features and does not wait for the authentication service. Missing
  Auth configuration produces explicit setup instructions instead of a crash.
- Prepared a shared schema, bounded input validation, private PostGIS migration,
  and Worker API. Verified signed Neon JWTs and explicit editor/viewer IDs gate
  every map operation; missing configuration denies access. Parameterized writes
  use expected versions and atomic history records. A stale write returns 409.
- Shared saving is deliberately inactive. No database connection secret, user-ID
  grants, PostGIS migration or SQL execution was performed. UI/API failures retain
  drafts and report connection/setup/conflict states instead of claiming a save.
- Configured an explicitly named Cloudflare preview Worker with static assets,
  SPA fallback and Worker-first API routing. Added build/deployment scripts and
  generated binding types. Frontend uses the hosted API origin; no database
  credentials enter its build. No Docker or locally hosted service is required.
- Owner authorized deployment. Published to the owner's Wrangler account
  6516e042620840f22568ec1eaeef80e2, distinct from the account exposed by the
  Cloudflare connector. No existing production Worker was replaced.
- URL: https://damascus-gis-preview.double-h-design.workers.dev.
  Current version: f6cf1ba3-4d3e-4fa8-b3fd-828b2c0e7e69.
  Added this origin to the existing GIS dev Neon Auth trusted domains.
- Documented hosted operation, activation requirements and the owner's decision
  superseding historical Docker/self-hosting references. No main push or merge.

## Verification

- Shared/API unit tests: 17 passed, covering geometry/attribute boundaries, real
  EdDSA JWT verification against a mocked JWKS endpoint, membership, viewer write
  denial, invalid/oversized requests, stale-save conflicts and CORS behavior.
  These tests do not establish that the SQL has executed against PostGIS.
- Workspace type checks passed. Frontend production builds and preview build
  script passed. Wrangler packaging dry-run passed before deployment.
- Nine handoff tests passed. Source/diff review and whitespace checks performed.
- Live `/`, `/preview`, `/login` and `/healthz` returned 200. `/api/map` returned
  the intended 503 setup_required without connecting to a database.
- Manual in-app browser: basemap loaded with Arabic labels, language switched to
  English/LTR, login page opened and no console errors were observed.
- The first hosted browser run caught a wait for Neon session resolution. Fixed
  it by showing only the public map while session status is pending. Redeployed;
  both desktop Chromium and mobile Chromium emulation tests passed (2 total):
  map loaded, direction switched, login deep-link survived reload, no horizontal
  overflow, no console/page errors. Real iPhone/Safari was not tested.
- Live account-creating authentication E2E is explicitly opt-in and was not run.
  The hosted test configuration does not start a local server.

## Risks and next steps

- The first editor is not the complete GIS. Official governorate boundaries,
  imagery licensing, parcels, offline sync, attachments and deletions remain.
- Static basemap access depends on external OpenFreeMap/OSM availability. The
  map bundle remains large; the existing Vite chunk warning is reported honestly.
- Obtain separate approval before any live SQL. Test the migration and atomic
  save/conflict/history behavior on an isolated Neon branch, then activate only
  the approved dev environment with a least-privilege Worker database role.
- Viewer/editor access defaults to nobody. Yousef's Neon invitation is still
  pending acceptance; grant GIS-only permission after acceptance. The assigned
  boundary task is https://github.com/obadasha22/GIS/issues/1.
- Do not mistake deployment for published source: no repository push occurred.
  Source is preserved on the feature branch; pushing it needs owner authorization
  and the required fresh handoff. Do not push or merge main without explicit yes.
