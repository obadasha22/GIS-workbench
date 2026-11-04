# Handoff: 2026-11-04, named areas on the team map

Branch: `obada/admin-ux`, from `main` at `6654408`. Author/agent: Claude Code (Anthropic), at the
owner's request in chat ("push and deploy"), on the owner's Windows clone.

## Changes

- The owner drew Marota City at `/admin/areas` and then looked for it on the team map
  (`/admin/map`). It was saved in `pilot-v1` (development, 2026-11-04 14:01 Damascus, one
  history row) and shown on the members map, but not on the team map. The team map is the
  browser-local workspace (`lib/local-map.ts`) and never loaded the named areas.
- Commit `e76cc34`:
  - `apps/web/src/map/MapCanvas.tsx`: an optional `reference` prop, drawn as a dashed slate
    outline (`reference-line`) with its name (`reference-labels`). It sits under your own
    features and is left out of the click query, so it is never selected or edited. Muted
    entries (hidden areas) are drawn fainter.
  - `apps/web/src/admin/TeamMapPage.tsx` (new): loads `namedAreas()` and passes them in the
    interface language. A failed read leaves the map without them.
  - `apps/web/src/App.tsx`: `/admin/map` renders `TeamMapPage`. The index route keeps
    `HomePage` without a session.
  - `MapWorkspace.tsx` and `HomePage.tsx` pass `reference` through.
- No API, database or locale changes.

## Verification

- `pnpm test`: ui 4, shared 58, api 117, portal 49, web 150, all pass.
- `pnpm typecheck` and `pnpm build` pass. Prettier is clean on the changed files.
- Local back office in sample mode (Vite, base `/`): an area drawn at `/admin/areas` shows on
  `/admin/map` as a dashed outline with its name. Checked in Arabic and English at 1280 px and
  on an iPhone 13 profile. A click inside it selects nothing; the feature list stays at 0. No
  console errors.
- `pnpm build:preview`, then `wrangler deploy --env preview`: Worker version `c3cadfcd`
  (2026-11-04 14:20 Damascus), built from `e76cc34`. Live checks:
  - `/`, `/admin`, `/admin/map`, `/admin/areas` and `/healthz/db` return 200;
  - `/api/v1/manage/named-areas` returns 403 when signed out;
  - the served back office bundle contains the new overlay.
- Not checked: the live team map signed in; the agent has no session there. E2E and database
  tests were not run; the change touches only the back office front end.

## Risks and next steps

- No new data or security risks: the overlay reads the same staff endpoint as `/admin/areas`.
- The owner should open `/admin/map` signed in and confirm Marota City shows.
- Its English name is stored as "marota city"; the owner may correct it at `/admin/areas`.
- `obada/admin-ux` is not merged into `main`; that needs the owner's yes.
