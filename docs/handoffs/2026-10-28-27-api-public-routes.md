# Handoff: 2026-10-28 Track B (API): foundation and public search routes

Branch: `track/api` (from `main` `a5e3825`). Author/agent: Claude Opus 5.5 (Claude Code) for
yousef sabbagh.

## Changes

Two commits, B1 and B2 of Track B in the platform plan (B3–B5 follow):

- `a48fe42` (B1): the real-estate API mounted at `/api/v1` ahead of the map routes, so their
  editor-only middleware never runs there (`apps/api/src/v1/app.ts`). `createAccess(level)`
  guards routes with `hasAccess`; public routes never read the token. A signed-in user is
  created as `client` on the first request (`users.ts`), `idVerified` is derived from an
  approved, unexpired ID check, and the triggers' `outside_region`, `parcel_overlap` and
  `shares_exceeded` become `422` (`errors.ts`). `GET /me`. `src/db.ts` is a small `Db`
  interface over Neon's HTTP driver (Worker) and `pg` (tests only, `src/testing/pg-db.ts`).
  `pnpm -C apps/api db:up` starts a throwaway local PostGIS in Docker (`gis-api-db`,
  `postgis/postgis:17-3.5`, port 54329, database `gis_test`), recreates it, applies
  migrations 001 and 002 and loads the region and the 149 admin areas from
  `apps/web/public/data` (`scripts/load-geography.mjs`); `db:down` removes it. Database tests
  are `*.db.test.ts`, run by `pnpm -C apps/api test:db`; `pnpm test` needs no Docker.
- `cc73e6c` (B2): the public routes of `docs/api/realestate.md`:
  - `GET /listings/search`: one SQL statement (`src/v1/search.ts`) with facet counts where
    each facet ignores its own filter; `adminArea` matches the area and every area inside it
    (and counts toward each); prices filter and sort on `price_usd`, converted to SYP at the
    latest `fx_rates` row, price on request last; `bbox`, drawn `polygon`, `near` + `radiusM`
    (`ST_DWithin` on geography); `q` matches folded words as substrings of `search_folded`
    (so "مزة" finds "المزة"). `interpreted` is `null` and relevance is newest first until the
    smart search (B5).
  - Price facet buckets are fixed in the API (`PRICE_EDGES_USD`): sale 0, 10k, 25k, 50k, 100k,
    250k, 500k, 1M+ USD; monthly rent 0, 100, 250, 500, 1k, 2.5k, 5k+ USD when rent alone is
    chosen; SYP buckets are those times the rate, rounded to two significant figures. The
    contract does not fix them; no contract change was made.
  - `GET /listings/pins` (up to `PINS_LIMIT`, `truncated`), `GET /listings/:id`,
    `GET /projects/:id` (only with a public project listing), `GET /parcels?bbox=` (published,
    ≤ 500, boxes over 3 km a side refused) and `GET /parcels/:id` (published only).
    `Cache-Control: public, max-age=60`, pages 300; errors stay `private, no-store`.
  - The public JSON is built in SQL (`src/v1/sql.ts`) so the Worker spends little CPU; the
    routes do not re-parse it, the database tests check every shape against the contract
    schemas.
  - Approximate listings are matched on the stored point but shown snapped to a 0.003° grid
    (about 330 × 280 m); `distanceM` is measured from the shown point, and their page leaves
    out the parcel, `parcelId` and `unitId`.
  - `src/v1/derived.ts` (`priceUsd`, `searchFolded`) for the back-office writes in B4;
    `src/testing/seed.ts` loads `packages/shared/fixtures` into the local test database.

## Verification

Run on Windows on 2026-10-28 at `cc73e6c`:

- `pnpm test`: shared 44, API 31 (5 files), web 71 passed.
- `pnpm typecheck` and `pnpm build` passed.
- `pnpm -C apps/api test:db` against the local Docker PostGIS: 24/24 (B1's users, geography
  and trigger tests plus 20 B2 route tests on the sample data). Migration 002 ran on a real
  PostgreSQL for the first time without errors.
- Not run: Neon (no database was created or touched), `wrangler dev` against Neon, E2E, any
  deployment. The Neon HTTP driver path of `Db` is not exercised by tests; only `pg` is.

## Risks and next steps

- `/parcels?bbox` refuses boxes over 3 km a side as the contract says, but at zoom 15 a wide
  desktop map shows about 6 km; the portal (Track D) should split the box or ask from zoom 16.
- The `listings_text_idx` tsvector index is unused (text search is a substring scan, fine at
  sample scale). A `pg_trgm` index could replace it later through a contract pull request.
- Hiding the parcel on approximate listings is this track's reading of "never the exact one";
  confirm with the team.
- Nothing on this branch is applied to Neon or deployed; that needs separate owner approval.
- Next: B3 (signed-in routes: profile, favourites, saved searches, notifications, inquiries,
  logged contact reveal with rate limits, ID verification), then B4 (`/manage`), B5 (R2,
  smart search, Cron, caching). The side contract change `sharesOffered` on
  `contract/listing-shares` (`307f8e5`) is still local and needs its own handoff and pull
  request.
