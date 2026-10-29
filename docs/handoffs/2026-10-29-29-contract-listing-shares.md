# Handoff: 2026-10-29 Contract change: a listing may offer shares of a parcel

Branch: `contract/listing-shares` (from `main` `a5e3825`). Author/agent: Claude Opus 5.5
(Claude Code) for yousef sabbagh.

## Changes

One contract commit, `307f8e5`, agreed by the owner in chat on 2026-10-28; this push and its
pull request into `main` were approved on 2026-10-29. Land in Syria is often sold in shares
(أسهم) of 2400, so a listing may now offer part of a property:

- `packages/shared/src/realestate/listing.ts`: `sharesOffered` (1 to 2399; `null` is the
  whole property), allowed for `sale` and `investment` only (`shares_sale_only`). `areaM2`
  stays the whole property's area and the price is for the shares offered.
- `packages/shared/src/realestate/search.ts`: `listingCardSchema` carries `sharesOffered`, so
  the portal shows the shares next to the price and a share is not mistaken for the whole.
- `apps/api/migrations/002_realestate.sql` (file only, never applied to Neon): column
  `shares_offered smallint` with the range check and a check that ties it to sale or
  investment.
- `docs/api/realestate.md`: the rule; the price filter applies to the price as listed.
- `packages/shared/fixtures/listings.json`: the Mezzeh plot sample (`…0505`) offers 1,200 of
  2,400 shares.
- `packages/shared/src/realestate/realestate.test.ts`: the rule and the range.
- `HANDOFF.md` on this branch also states that `track/contract` is merged (pull request #7).

## Verification

Run on Windows on 2026-10-29 at `307f8e5`:

- `pnpm test`: shared 45, API 11, web 71 passed. `pnpm typecheck` and `pnpm build` passed.
- Migrations 001 and 002 of this branch applied without errors to a throwaway database in the
  local Docker PostGIS (`postgis/postgis:17-3.5`), which then held the `shares_offered`
  column and both checks; the database was dropped afterwards.
- `pnpm run test:handoff` and `pnpm run format:handoff` passed with this record.
- Not run: Neon (nothing created or touched), E2E, any deployment. No app code changes.

## Risks and next steps

- `listingSchema` and `listingCardSchema` are strict: once this is in `main`, `track/api`
  must merge `main` and add `shares_offered` to its listing writes, its SQL-built JSON
  (`listingRecord`, the search card, the listing page) and its test seed, or its database
  tests will fail on the unknown or missing field. That is the next Track B step.
- Owner names and the sale of shares are separate: `sharesOffered` is what the listing
  offers, not a check against the parcel's recorded rights.
- Merging the pull request into `main` needs the repository owner (عبادة) or an explicit
  approval in chat.
