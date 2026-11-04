# Handoff: 2026-11-04, show one shape on the clients' map

Branch: `obada/shape-publish`, from `main` `17eec49`. Author/agent: Claude Code (Claude Opus
5.5). The owner, drawing a building on the live preview, asked for a button in the shape form to
show that shape to clients.

## Changes

- **Migration 010** (`apps/api/migrations/010_shape_published.sql`): `gis.features.published`
  (default false) and a partial index. Schema only.
- **API** (`apps/api/src/v1/team-map.ts`):
  - A shape carries `published`.
  - Changing it takes a supervisor or admin (403 otherwise), like a layer. Left out of a save, a
    live shape keeps its state.
  - Deleting a shown shape, or a layer holding one, also takes a supervisor.
  - `GET /map-layers` now returns shown layers with all their shapes, plus any layer holding a
    shown shape, with only those shapes. Members still get name, size, floors and use only.
- **Contract**: `featureInputSchema.published` is optional.
- **Shape form** (`WorkspacePanel.tsx`, `MapWorkspace.tsx`): a "Show on the clients' map"
  checkbox, on the shared map only.
  - Disabled with a note for editors.
  - Ticked and disabled when the whole layer is already shown.
  - Shown shapes get the clients icon in the shapes list.

## Verification

- `pnpm typecheck`, `pnpm test` (385 unit tests) passed.
- DB tests on local PGlite + PostGIS with migrations 001–010: the 5 team-map tests (one new)
  and the 6 named-area tests passed. The new one covers:
  - an editor's 403 and a supervisor's 200;
  - members seeing only the shown shape;
  - an editor's rename keeping the shape shown;
  - an editor's delete of the shape or its layer refused;
  - the supervisor's delete removing it from members.
- Playwright against a fake API, Arabic, 1280 px:
  - an admin sees the checkbox, ticks it, and the save sends `published: true`; the list shows
    the badge;
  - with `canPublish` false the checkbox is disabled and nothing is sent.
  - Console: only the fake API's 401/404.
- Not run: the live API (migration 010 not applied), a real iPhone, `pnpm e2e`.

## Risks and next steps

- Apply migration 010 to `pilot-v1` before deploying; until then the API's shape queries fail.
  Applying, deploying and pushing each need the owner's yes.
- A shape shown on its own also shows its layer's name and colour to members in the card.
- No other new risks identified.
