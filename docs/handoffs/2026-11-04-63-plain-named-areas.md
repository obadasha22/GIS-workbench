# Handoff: 2026-11-04, named areas drawn plain, as a normal map draws a place

Branch: `p3/g1-fixes-yg2cmy`, on record 62 (from `main` at `cca1187`). Author/agent: Claude Code
(Anthropic), in a cloud session, at the owner's request in chat. Looking at Marota City on the
team map, the owner asked that an added area not show "lined", but "normal as a normal map".

## Changes

- `packages/shared/src/realestate/named-area.ts`: every kind's default style is now plain: no
  fill (`fill: 0`), no outline (`outline: "none"`), the name shown, in `NAMED_AREA_PLAIN_COLOR`
  (`#475569`, close to the basemap's place-name grey). The purple, teal and amber kind defaults
  are gone. An area with its own style at `/admin/areas` keeps it; "Use the kind's style" now
  resets it to plain.
- `apps/web/src/map/MapCanvas.tsx`: a chosen area on `/admin/areas` still shows a solid edge when
  its style draws none, so the team can see what they picked.
- Both maps keep the invisible fill, so a click inside an area still opens its card (name, kind,
  m², dunums).
- New test: the kind defaults draw by name only.

## Verification

- `pnpm typecheck`, `pnpm build`: pass.
- `pnpm test`: ui 4, shared 62 (1 new), portal 49, api 117, web 150, all pass.
- `pnpm run test:handoff`, `pnpm run format:handoff`: pass.
- Local members map in sample mode (Arabic, 1280 px, headless Chromium): the sample area, chosen
  from the search box, shows only its grey name, with no fill or outline. A click inside it opens
  its card (308,000 m², 308 dunums).
- Not run: the team map and `/admin/areas` in a browser, E2E, database tests, real devices. Not
  deployed: the pilot preview still runs `9c11e28b` with the old purple outline.

## Risks and next steps

- If Marota City was saved with its own style on `pilot-v1`, it keeps that style; choose "Use the
  kind's style" for it at `/admin/areas`. Its screenshot showed the old development default, so it
  likely has none.
- Deploying the preview and merging into `main` each need the owner's yes.
- No new risks identified.
