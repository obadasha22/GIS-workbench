# Handoff: 2026-11-05, client access packages

Branch: `obada/client-access`, from `main` `bce2d13`. Author/agent: Claude Code (Claude Opus
5.5). The owner planned it in a Q&A on 2026-11-04 and said "Build it". Plan:
`docs/plans/client-access-plan.md`.

## Changes

- **Contract** (`packages/shared/src/realestate/access-package.ts`): access rules (categories,
  types by name, blocked types, deal types, team layers, contact, prices), per-person
  overrides, packages, a client's access, `/me/access`. Helpers for merging, the end date,
  visibility and chips. Three new API errors: `package_in_use`, `default_required`,
  `not_a_client`. `accessRequestDecisionSchema` takes an optional `access`.
- **Migration 011** (`apps/api/migrations/011_access_packages.sql`):
  - `realestate.access_packages`, with one default (a partial unique index);
  - `users.package_id`, `access_overrides` and `access_until`;
  - `user_events.access`;
  - history type `access_package`;
  - a seeded "Everything" default package, so clients keep seeing everything.
- **API**:
  - Rules load with the user row (`signedInCaller`, no extra query), for members only.
  - `client-access.ts` filters search items and facet counts, pins, map, shapes, the listing
    and project pages (404) and contact reveal (404 when hidden; 403 without contact access).
  - Without price access: prices are null, the price facet is empty, and price filters and
    sorts are dropped (also those read from `q`).
  - `/map-layers` is filtered by the allowed layers.
  - The edge-cache key gains a hash of the rules for limited clients.
  - New routes (`access-packages.ts`): `/me/access`, package list/create/edit/delete, and a
    client's access get/set (supervisor). Approval can set a client's package.
  - Documented in `docs/api/realestate.md`.
- **Back office**:
  - New page `/admin/access` ("Client access", supervisor) with package cards and an editor:
    - a category → type tree of large ticks;
    - deal types, team layers, prices and contact;
    - the default mark.
  - The approval dialog gets the package, an end date and "Customize for this person".
    Changed ticks are ringed and the changes counted.
  - The users page gets a "Client access" dialog for clients.
  - Both data layers, API and sample, implement it.
- **Clients' map**: `useClientAccess` reads `/me/access`. It hides category/type chips, deal
  tabs, the price filter, price chip and price sorts, and the contact buttons that would lead
  nowhere. A short note shows for limited clients, with the end date.

## Verification

- `pnpm test` (shared 71, api 111, portal 52, web 157, ui 4), `pnpm typecheck`, `pnpm build`:
  pass.
- DB tests on PGlite + PostGIS with migrations 001–011: the new `client-access.db.test.ts` (7)
  passes. It covers:
  - the default;
  - hidden list, counts, pins, pages and projects;
  - no prices, and no contact;
  - overrides and the end date;
  - moving and deleting the default, and a package in use;
  - roles, history and approval with a package.

  The full DB suite: 201 pass. The 8 failures are all `catalog.db.test.ts`, which needs
  concurrent connections that PGlite lacks (known since its record).

- Browser, sample mode, back office at 375 px:
  - Arabic: created a package, which showed "26 of 27 types · prices hidden";
  - approval dialog: chose a client, then customized; the price tick was ringed and counted
    as 1 change; approved;
  - English: the users page "Client access" dialog.
  - No console errors.
- Clients' map, sample mode, signed in as a sample client at 375 px: unchanged for full
  access, no console errors.
- Not run:
  - the limited client's view in a browser (sample mode always has full access, and API
    mode needs Neon sign-in);
  - Neon `pilot-v1`;
  - `pnpm e2e`;
  - a real iPhone.

## Risks and next steps

- **Order matters:** apply migration 011 on `pilot-v1` before deploying this Worker. The user
  query reads the new columns, so the new Worker on the old schema fails every signed-in
  request. Each step needs the owner's yes: migration, deploy, push.
- Browsers keep member answers up to five minutes, so a change can take that long to reach a
  client who is already browsing.
- Listing photos stay in the public bucket (plan risk): a hidden listing's photo URL still
  opens for someone who has it.
- A package that ticks every category becomes "all", so categories added later join it.
- Next, after the owner's yes:
  - apply 011;
  - deploy;
  - build a package on `/admin/access` and give it to a test client;
  - check `/` signed in as that client.
