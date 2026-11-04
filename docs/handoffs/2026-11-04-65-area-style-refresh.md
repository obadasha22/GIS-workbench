# Handoff: 2026-11-04, refresh saved named-area styles

Branch: `codex/named-area-display`, after record 64 at `2e32796`. Author/agent: Codex.

## Changes

- The owner reported that changing an area's style in the dashboard did not change the client
  map at `https://damascus-gis-preview.saae-syria.workers.dev/`.
- `apps/portal/src/map/named-areas.ts` previously retained a resolved request promise for the
  whole visit. It now shares requests only while in flight, caches results for five minutes,
  and refreshes on visible window focus or document visibility. Failed reads can be retried;
  a failed background refresh leaves the currently drawn areas intact. No polling is added.
- `apps/api/src/v1/named-areas.ts` no longer reads/writes the edge cache and returns
  `private, no-store`. The portal's API call also uses `cache: "no-store"` to bypass responses
  stored before deployment. Membership guards, style schemas and optimistic writes remain.
- Added four regression tests for changed styles, concurrent requests, expiry/retry, API cache
  bypass and retained membership/token checks. Updated Arabic/English dashboard guidance and
  the named-area API cache documentation.
- The live admin bundle `index-DJylcOjY.js` lacked the display selector and plain default from
  earlier work. The live dashboard requires sign-in in the in-app browser; no real area was
  read or modified there.

## Verification

- `pnpm typecheck`: pass.
- `pnpm test`: 386 tests pass (ui 4, shared 62, API 118, portal 52, web 150).
- `pnpm build`: pass, with existing bundle-size warnings.
- `pnpm build:preview`: pass with the configured public media origin. API-mode portal and
  admin assets are assembled in `apps/api/dist`, ready for the preview Worker.
- Local client-map browser check at port 5184 used the real portal renderer and refresh hook,
  with only its named-area data method redirected by a temporary Vite fixture to a local HTTP
  server. The sample polygon initially had a purple outline/fill. After the server's style
  changed to name-only, a test button dispatched a window focus event: one new request occurred
  (3 to 4 reads), the outline/fill disappeared without reloading, and the grey name remained.
  This simulates the focus signal; native tab switching was not verified by automation.
- In-app Chromium: desktop and 390 x 844 layout checked, no horizontal document overflow;
  no captured console warnings/errors in the final client check. Before/after screenshots are
  available in this chat's outputs. The temporary fixtures are outside the repository.
- Handoff tests and handoff formatting run for the completed change.
- Not run: full E2E, live authenticated persistence, real Safari/iPhone or deployment.

## Risks and next steps

- No schema changes, live SQL, paid calls, pushes or deployment performed. Auth boundaries
  are unchanged. Each return to a visible map can cause a database read; overlapping requests
  are shared and there is no periodic polling. Other endpoints retain their existing caches.
- The previous display selector and this refresh fix are local commits, not on remote main.
  Owner approval is required to deploy them to the specified preview. No main push is needed.
- After approval, verify the Cloudflare account/Worker target, deploy the prepared preview,
  and check a real saved style through the authenticated dashboard and client map.
