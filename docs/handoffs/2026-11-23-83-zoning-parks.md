# Handoff: 2026-11-23 Parks and gardens of zoning plan 101 on the team map

Branch: `Sheikh`. Author/agent: Claude Code (Claude Opus 5.5), with the owner (Abd) in chat.

## Changes

- **Data.** The plan's green spaces, read from the CAD file's four green layers for the whole
  plan (not island by island), with the same shift as the islands (rulebook §4b, G1–G5):
  central park «حديقة مركزية» 22.4 ha, the linear park along the highway «sabara» 26.0 ha, public
  gardens «حدائق» 1.6 ha, and the shared private gardens inside plots «حدائق خاصة مشتركة»
  27.7 ha; 295 pieces. Each layer's outlines and fill patterns are merged, a higher kind wins
  where two overlap, and pieces under 20 m² or off the sheet are dropped. Added to
  `packages/shared/data/zoning-plan-101.json` (generated outside this repo, now about 300 KB) as
  features on a new level `park` with a `kind` (`PARK_KINDS` in `packages/shared/src/zoning.ts`);
  a polygon may now have up to 49 holes (park paths).
- **Team map.** A "Parks and gardens" / «الحدائق والمساحات الخضراء» switch under the zoning plan's
  switch, shown only where a plan is loaded (`map-layers.ts`, `MapLayersMenu.tsx`). Parks are
  green by kind, over their own clear zone (`zoning-park-mask`, hidden with the satellite); the
  private gardens sit over their plots and under the buildings. A click opens the park's card
  (kind, size in m² and hectares, plan, draft status); a plot's card still comes before the
  private garden inside it.
- **Docs.** `docs/zoning/RULEBOOK.md`: the green layers in the layer map and §4b for green spaces.

## Verification

- `pnpm typecheck`: passed. Unit tests: shared 81, web 174, api 113, all passed (new: park
  areas by kind, the parks switch apart from the zoning switch, draw and click order, the park
  card in Arabic and English).
- `E2E_SATELLITE=1 npx playwright test e2e/zoning.spec.ts --project=chromium`: 5 passed (new:
  the parks switch and card in Arabic, and the parks on the satellite photo). Screenshots
  checked by eye: the parks sit between the real roads and follow the roundabout's curve.
- Not checked: signed in on the pilot, a real phone.

## Risks and next steps

- Draft data like the islands: the architect should confirm the kinds (especially «sabara»,
  read as the linear park) before anything reaches clients.
- The parks' clear zone hides what the basemap shows under them (current buildings and roads
  in areas not yet redeveloped); switch the parks off, or the satellite on, to see the ground.
- Trees (point symbols on «حدائق 76», «شجر 1», «wood», «Tree», «L-tree») are not added.
- Not deployed. Deploying the preview needs the owner's yes.
