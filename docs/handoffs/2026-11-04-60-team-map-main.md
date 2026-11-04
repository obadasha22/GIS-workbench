# Handoff: 2026-11-04, the team map fixes in main

Branch: `main`, fast-forwarded from `6654408` through `obada/admin-ux`. Author/agent: Claude
Code (Anthropic), at the owner's request in chat ("push everything to main from this chat and
the other"), on the owner's Windows clone.

## Changes

- `e76cc34` and record 59 (`a4080b3`): the named areas on the team map `/admin/map`, as
  read-only dashed outlines.
- `ed5dc4c`: the layout fix made in a second session in the same clone, for the owner's
  screenshot of `/admin/map`:
  - the map filled the window and covered the admin menu, so Back was the only way out. It now
    fills the column beside the menu (`gis-map-frame` in `workspace.css`, `AdminLayout.tsx`);
  - packages/ui styles `.gis-sheet` for the members app and makes it static from 1024 px. That
    left the tools panel unpositioned and under the map. The panel now has its own class
    `gis-tools-sheet` and is positioned within the workspace (`WorkspacePanel.tsx`,
    `MapWorkspace.tsx`);
  - the tools panel and the feature card use an opaque `solid-panel` (`index.css`) instead of a
    blur redrawn over the moving map;
  - pages open at their top, the current entry is centred in the phone menu bar, and the side
    menu scrolls on short screens;
  - new E2E test `e2e/admin-map.spec.ts`.
- This tip commit adds only this record and the `HANDOFF.md` update. `main` moves by
  fast-forward, so its tip adds exactly one record. The push used the one-time local
  `handoff.approvedMainCommit`, removed right after.

## Verification

- On the combined tree (`ed5dc4c`):
  - `pnpm test`: ui 4, shared 58, api 117, portal 49, web 150, all pass;
  - `pnpm typecheck` and `pnpm build` pass; Prettier is clean on the changed files;
  - `e2e/admin-map.spec.ts` passes on desktop and on the iPhone 13 profile;
  - local back office in sample mode, Arabic and English at 1280 px and on an iPhone 13
    profile: the menu stays beside the map, the tools panel is over the map, and a named area
    shows as a dashed outline with its name. No console errors.
- Reported by the second session, not repeated here: 30 back office E2E runs pass on desktop
  and phone, and the new test fails without the fix.
- `pnpm run test:handoff` and `pnpm run format:handoff` pass on this commit.
- Not checked: a real browser signed in, a real iPhone, and tablet widths (768–1023 px), where
  the map is narrow with the menu and panel both open.

## Risks and next steps

- Pushing `main` deploys nothing. The preview Worker `c3cadfcd` has the named areas on the team
  map (record 59) but not the layout fix. Deploying it needs the owner's yes.
- After a deploy, the owner should check `/admin/map` signed in, on a desktop and an iPhone.
- No database or API changes.
