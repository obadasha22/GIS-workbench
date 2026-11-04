# Handoff: 2026-11-04, named-area display deployed to SAAE preview

Branch: `codex/named-area-display`, deployment from `7bef447`. Author/agent: Codex.
The owner answered "yes" to deploying the tested named-area fix to the specified preview.

## Changes

- Deployed the prepared preview build from records 64–65: explicit name-only/boundary-and-name
  control and client-map cache/refresh fix.
- Target: `damascus-gis-preview`, environment `preview`, SAAE account
  `bec0f4a042e5f6ed2cde11b86bf0a105`.
- Used the existing SAAE Wrangler profile via process-local `XDG_CONFIG_HOME`, pointing at
  the owner's `.wrangler-saae` directory. The default profile belongs to a different account;
  its read-only deployment-list request was denied before finding the SAAE profile.
- Wrangler 4.151.1: dry run passed, then `wrangler deploy --env preview --keep-vars
--tag git-7bef447 --message "Named-area display choice and client-map refresh fix"`.
  Existing dashboard variables were preserved; no secrets were added or changed.
- Version: `dcdb64d9-913f-4f07-808a-cfd6cf73b0c6`. URL:
  `https://damascus-gis-preview.saae-syria.workers.dev`.
  Nine changed static assets uploaded; Worker startup reported 54 ms.

## Verification

- Prior code checks in record 65: 386 unit tests, types, production build and unified preview
  build passed; local real client renderer verified the name-only refresh without a reload.
- Deployment dry run and actual deployment succeeded.
- Live `/`, `/admin/areas` and `/healthz`: HTTP 200; health returned `ok: true`.
- Live `GET /api/v1/named-areas` without credentials: HTTP 403 `access_denied`.
- Live admin entry `/admin/assets/index-CtMnzEcW.js` and portal entry
  `/assets/index-C8_OSF8H.js`: HTTP 200 and SHA-256 identical to the prepared local build.
  Neither local entry bundle contained the temporary browser-test fixture.
- In-app browser: `/admin/areas` loads with the correct title and asks to sign in; no captured
  console errors. No signed-in session was available for live area editing.
- Handoff formatting and diff whitespace checked for this deployment record.
- Not run: authenticated live style change, real iPhone/Safari or full E2E. No `/healthz/db`
  or other direct live SQL check was used.

## Risks and next steps

- Deployment is complete. No new risks identified beyond record 65's extra read on returning
  focus to a map. Membership protection remains intact.
- Refresh the already-open dashboard and client-map tabs once to load the new bundles, then
  save the desired area's display choice. Returning to the map now fetches fresh styles.
- Code and deployment records remain on the local feature branch. Nothing was pushed or merged
  to main. Future pushes/merges need separate owner authorization.
