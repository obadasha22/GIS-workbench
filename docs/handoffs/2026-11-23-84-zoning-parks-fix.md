# Handoff: 2026-11-23 Parks: private gardens only in extracted islands, one green

Branch: `Sheikh`. Author/agent: Claude Code (Claude Opus 5.5), with the owner (Abd) in chat.

## Changes

- **Record 83 shipped.** On the owner's "ship it", commit `ccfbab0` (record 83) went to `Sheikh`
  (CI passed), `main` was fast-forwarded to it with the one-time approval (CI passed), and the
  preview was built with `pnpm build:preview` and deployed with
  `wrangler deploy --env preview --keep-vars --tag git-ccfbab0`: version
  `bfc39fe5-a766-4a89-a9e6-85fe1cf1825f`.
- **Fix after the owner's look** ("a lot of errors here", on the satellite west of Y197). The
  positions were right: the roundabout, the roads and the curved garden match the photo. But the
  private gardens filled whole blocks whose plots and buildings are not extracted yet, so they
  read as parks over building land, and each kind had its own green, so neighbouring pieces
  looked patchy. Now private gardens are kept only inside the extracted islands (2.4 ha of the
  plan's 27.7, rulebook G4b), slivers under 1.5 m wide are dropped, and every public park is one
  green with a clear outline (`apps/web/src/map/zoning.ts`; the card still names its kind).
  `packages/shared/data/zoning-plan-101.json` regenerated: 237 park pieces.

## Verification

- `pnpm typecheck`: passed. Unit tests: shared 81, web 174, all passed (the private-garden area
  test now expects 2.4 ha).
- `E2E_SATELLITE=1 npx playwright test e2e/zoning.spec.ts --project=chromium`: 5 passed.
- The owner's view (33.49289, 36.26540) taken again on the satellite and the street map and
  checked by eye: no private-garden blocks outside the two islands, parks in one green. The
  park outlines were also drawn over Esri tiles with the plan's kerbs, outside the repo: the
  kerbs sit on the real roads.
- Live after record 83's deploy, signed out: `/` 200 without Esri; `/admin/map` 200 with Esri in
  its policy; `GET /api/v1/manage/zoning` 403; the served back office contains the parks code.

## Risks and next steps

- Some parks of the plan are today a car park or bare ground (for example the bus park north of
  the roundabout): the layer shows the plan, not the ground. The satellite switch shows the
  ground.
- More private gardens appear as more islands are extracted.
- Not deployed. Deploying needs the owner's yes.
