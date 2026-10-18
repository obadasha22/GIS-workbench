# GIS platform handoff

Date: 2026-10-18 (Asia/Damascus).
Repository: https://github.com/obadasha22/GIS.
Branch: `feat/shared-map-editor`. No main push or merge authorized for this work.

Latest record: [Hosted map preview and shared editor preparation](docs/handoffs/2026-10-18-05-hosted-map-preview.md).

## Current project state

- Hosted preview: https://damascus-gis-preview.double-h-design.workers.dev.
  The owner authorized deploying the hosted app, and explicitly rejected Docker
  and locally hosted services. Cloudflare + Neon remain the chosen stack.
- Anonymous visitors see only the public basemap, without waiting on Neon Auth.
  Signed-in users reach the new layer/point/line/polygon editor. Shared saving is
  intentionally inactive: no DATABASE_URL secret, migration or member IDs applied.
- A new private-schema PostGIS migration and authenticated, role-restricted,
  version-checked API are prepared. No remote SQL or real shared saves verified.
- Preview Worker: damascus-gis-preview in account 6516e042620840f22568ec1eaeef80e2.
  Its website and API share one origin; production Worker settings are untouched.
  Current deployment version: f6cf1ba3-4d3e-4fa8-b3fd-828b2c0e7e69.
- Existing Neon Auth stays on GIS dev. Its preview trusted domain was added.
  Production Neon Auth remains unchanged. No remote test accounts created.
- Yousef already has GitHub write access. A Neon Collaborator invitation was sent
  to his supplied email; acceptance and a GIS-only project permission are pending.
  Boundary work is assigned in https://github.com/obadasha22/GIS/issues/1.
- The original prototype remains untouched under prototypes/damascus-gis.
- See docs/DEPLOYMENT.md for architecture, setup, activation requirements and limits.

## Verification and limitations

- 17 shared/API tests, workspace types, frontend production build and Worker
  packaging dry-run passed. Nine repository handoff tests passed.
- Hosted desktop Chromium and mobile Chromium emulation smoke tests passed,
  including map load, RTL/LTR switching, login deep-link reload, no horizontal
  overflow and no console/page errors. Manual in-app browser checks agreed.
- No actual iPhone/Safari check, authenticated live E2E, PostGIS migration or
  multi-user database-save verification. Large map bundle warning remains.
- No Docker or local server was used for this deployment/verification turn.

## Next agent

Keep the editor and boundary work coordinated. Preserve teammate changes and
read AGENTS.md, the project brief, latest handoff and deployment guide before editing.
Obtain explicit approval before live SQL; test the prepared migration on an
isolated Neon branch, then configure only approved dev access and a least-privilege
Worker database secret. Never expose credentials in Vite variables or issues.
Main remains protected by the owner's explicit approval requirement. No repository
push was performed in this work; source changes are committed on the feature branch.
Every future push needs a fresh linked handoff record in its final commit.
