# Handoff: 2026-11-23 Zoning plan over the basemap's buildings, and preview deploys

Branch: `Sheikh`, then fast-forwarded into `main` on the owner's "Yes, push and deploy".
Author/agent: Claude Code (Claude Opus 5.5), with the owner (Abd) in chat.

## Changes

- **Deploy of record 81.** On the owner's "Yes, deploy" (2026-11-23), `main` `4124b78` was built
  with `pnpm build:preview` (`MEDIA_BASE_URL` from `apps/api/wrangler.jsonc`) and deployed with
  `wrangler deploy --env preview --keep-vars --tag git-4124b78` after a dry run with the same
  bindings: version `1576b9cf-06f4-4138-ade3-6c9bb56fdf6c` of `damascus-gis-preview`.
- **Fix: old basemap shapes over the plan.** Signed in, the owner saw an old basemap building
  drawn over plot SA182. The zoning layer was inserted under the basemap's first symbol layer,
  which put it under the basemap's roads and buildings. `apps/web/src/map/zoning.ts` now inserts
  it just above the last `building*` layer (under the boundaries and names), over a new
  `zoning-mask` layer: each pavement's outer ring (island out to the kerb) filled with the map's
  `background` colour, so old roads and buildings inside a redeveloped island are hidden. The
  mask features are added to the source with `key: -1` (not clickable). With the satellite on,
  `map-layers.ts` calls `setZoningSatellite`, and the mask hides so the photo shows.
- **Deploy of the fix.** Commit `3752ec5`, same steps, tag `git-3752ec5`: version
  `0c945b72-419b-4740-b4ab-1de188d38296`, 3 changed assets.

## Verification

- `pnpm test`: shared 80, ui 4, api 113, portal 52, web 171 (2 new: the drawing order above
  the basemap's buildings with the mask first, and the mask hiding with the satellite), all
  passed. `pnpm typecheck`: passed. Prettier: passed on the changed files.
- `E2E_SATELLITE=1 npx playwright test e2e/zoning.spec.ts --project=chromium`: 3 passed; on the
  street map the islands show no old roads, and on the satellite the photo shows under the plan
  (screenshots checked by eye). SA182 was not in the screenshots' frame.
- Live, signed out, after each deploy: `/` 200 with no Esri in its CSP; `/admin/map` 200 with
  one CSP that allows `https://server.arcgisonline.com`; `GET /api/v1/manage/zoning` 403; the
  served back office bundle contains the new code. Signed-in use was checked by the owner for
  record 81 (the zoning layer shows); the fix itself is not yet checked signed in.

## Risks and next steps

- With "3D buildings" on, basemap buildings inside an island can still rise as extrusions
  above the plan; not handled yet.
- The mask takes the background colour when the layer is added; after switching to the dark
  theme it keeps the light colour until the map reloads.
- Esri licence still open (brief section 6); the islands are still a draft for the architect.
- Next (owner): the green spaces (parks «sabara», gardens «حدائق», central park
  «حديقة مركزية», private gardens in plots, trees) as their own level, and the next island.
