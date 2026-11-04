# Handoff: 2026-11-04, shared team-map layers with buildings and areas

Branch: `obada/shared-layers`, from `main` `63a0f59`. Author/agent: Claude Code (Claude Opus 5.5).
The owner asked for layers the team can draw buildings and areas in, and approved the plan with
"Build it". Not pushed, not deployed; migration 009 is not applied anywhere live.

## Changes

- **Shared team map.** `/admin/map` layers and shapes now live on the server for the whole team
  (`apps/api/src/v1/team-map.ts`), replacing the per-browser store in API mode. Staff read;
  editors draw; observers view only. Every write needs the current version (409 otherwise) and
  writes a `gis.history` row. Deletes are soft, so undo (version 0) brings a row back.
  The old unused `/api/map` route (`apps/api/src/map.ts`) is removed.
- **Migration 009** (`apps/api/migrations/009_team_layers.sql`): `gis.layers.kind`
  (`general`/`buildings`/`areas`), `published`, `deleted_at`; `gis.features.deleted_at` and a
  live-layer index. Schema only, no data changes.
- **Layer types.** A layer is General, Buildings or Areas. A building has floors (1–100) and a
  use, and shows as a 3D block, floors × 3 m (turn on "3D buildings" in the map layers menu to
  tilt). Areas show flat and filled.
- **Show on the clients' map.** A per-layer switch, off by default. Only a supervisor or admin
  can turn it on or off, or delete a shown layer. Members get `GET /api/v1/map-layers`: each
  shape's name, area, and a building's floors and use. Notes and other properties stay with the
  team. The portal draws them (`ResultsMap.tsx`, team source) with a text-only card.
- **Browser drawings.** Shapes drawn in a browser before the map was shared get a one-time offer
  to move them to the team map, or dismiss.
- Back office: `lib/map-store.ts` (shared store, diff-based undo/redo), layer type and switch in
  the layer form, delete-layer button, building fields in the draw form, floors/use in the
  inspector, a "Saved to the team map." toast in shared mode.
- Portal: `map/live-read.ts` shares the named-areas refresh logic with the team layers.
- Fixed a stale assertion in `named-areas.db.test.ts` (expected `max-age=300`; record 65 made it
  `private, no-store`).
- Main now holds records 62–66 (fast-forwarded to `63a0f59` on the owner's "push and merge");
  record 66 still says "not pushed", which was true when written.

## Verification

- `pnpm test`: 385 unit tests passed (shared 64, ui 4, api 111, portal 52, web 154).
  `pnpm typecheck` and `pnpm build` passed.
- DB tests on local PGlite + PostGIS with migrations 001–009 (Docker does not start on this
  laptop): the 4 new `team-map.db.test.ts` tests passed (roles, publish needs a supervisor,
  members see only name/floors/use/area, conflicts, delete and revive, layer cascade, history).
  The 8 known catalog-lock failures are unchanged.
- Playwright on local dev servers, Arabic and English at 1280 px:
  - sample mode: layer type, building form (12 floors, residential) saved, 3D block on the map,
    delete layer then undo;
  - API mode against a fake API: the move offer moves the shapes and disappears; a supervisor's
    published Areas layer sends `published: true` and shows the badge; the save toast says the
    team map;
  - portal at 1280 px and iPhone 13 width: sample buildings render as 3D blocks.
  - Console: only the fake API's expected 401/404 responses.
- Not run: the API against Neon (migration 009 not applied), signed-in use on the preview, a real
  iPhone, `pnpm e2e`.

## Risks and next steps

- Apply migration 009 to `pilot-v1`, then build and deploy the preview: each needs the owner's
  yes. Until 009 is applied, a deployed build would fail on `/admin/map` and `/map-layers`.
- An editor can add shapes to a layer that is already shown to clients; they appear on the
  clients' map at once. This follows the plan (the switch is per layer).
- `/map-layers` has no size limit; the team map read caps at 100 layers / 1000 shapes.
- `authenticate` and `memberRole` in `apps/api/src/auth.ts` are now used only by their tests.
- After deploying, open `/admin/map` once in each browser that had local drawings to see the
  move offer.
