# Handoff: 2026-11-05, smaller map pins and no duplicate map reads

Branch: `obada/map-pins`, from `obada/admin-simple` at record 77 (`4c117d5`). Author/agent:
Claude Code (Claude Opus 5.5).

The owner asked how many users the platform can take. The capacity study found two problems:

- `/listings/map` sends every pin in the region straight from Neon, 1.2 MB at 5,000 pins. With
  real listings, Neon Free's 5 GB a month of transfer would run out first.
- A client landing costs 10 Worker requests, two of them duplicates.

The owner said "Yes, start the fix".

## Changes

- **Pins as rows** (`packages/shared/src/realestate/search.ts`):
  - `listingPinRowSchema` is
    `[id, lon, lat, category, dealType, offerMethod, ownerKind, priceAmount, priceCurrency, parcelId]`.
  - `pinFromRow` turns a row back into a `ListingPin`.
  - `listingMapSchema` reads rows, and still reads objects (an answer cached before the change),
    and parses both into `ListingPin` objects. The portal code after parsing is unchanged.
  - `ListingMap` is now the parsed (output) type.
- **API** (`apps/api/src/v1/search.ts`, `listings.ts`):
  - `pinsSql(query, access, { rows: true })` builds the rows with `json_build_array`.
  - Positions are rounded to 5 decimals (about 1 m).
  - When prices are hidden from the client, the amount and currency are `null`, as before.
  - Only `/listings/map` uses rows. `/listings/pins` keeps objects until V4-9 removes it.
- **No duplicate reads** (`apps/portal/src/map/live-read.ts`):
  - The page refreshed the named areas and team layers whenever the window took focus or the
    tab became visible, which also fired right after the first load.
  - A refresh now reads again only once the answer is `REFRESH_AFTER_MS` (30 s) old.
  - This removes the second `/named-areas` and `/map-layers` call on landing, and the two calls
    on every quick return to the tab.
- `docs/api/realestate.md`: the `/listings/map` row and request budget item 2 mention the rows.

## Verification

- `pnpm typecheck`: pass.
- `pnpm test`: all pass. Shared 72, UI 4, portal 52, API 111, web 163.
  - The portal test `named-areas-loading.test.ts` now checks that an immediate refresh makes no
    request and that a refresh after 30 s does.
- `pnpm build`: pass.
- DB tests on PGlite + PostGIS (migrations 001–011): `public.db`, `access.db` and
  `client-access.db` pass (64). One test is new: `/listings/map` sends 10-value rows that read
  back equal to `/listings/pins` objects, with positions within 5 decimals.
  - The other DB files were not run in this session.
- Size at 5,000 synthetic active listings (temporary local test, deleted afterwards):
  - `/listings/map`: 1,207 KB → 580 KB raw, 199 KB → 143 KB gzip.
- Prettier: the changed files pass. `prettier --check apps packages/shared/src` reports 15 other
  files that this change did not touch.
- Browser: the portal in sample mode (no API) renders the map, the pins and 6 results with no
  console errors.
- Not checked: signed in against a deployed Worker, so the 10 → 8 landing count is not yet
  measured live. No real iPhone.

## Risks and next steps

- A tab left open across a deploy runs the old portal code, which cannot read rows. Its map
  shows the load error until the page is reloaded.
- The landing still makes 8 requests. Getting to about 5 means merging `/me`, `/me/access` and
  `/catalog`, and `/named-areas` with `/map-layers`. That touches sign-in and access, which
  another session is planning.
- From the capacity study, still open:
  - Above about 1,000 listings, load pins for the visible area only.
  - Edge cache needs a custom domain (DNS needs the owner's OK).
  - Search counts facets over every match.
  - Worker CPU p99 is 29–44 ms against the 10 ms free limit.
- Not pushed, not deployed, no migration. The draft test listing on the pilot still waits for
  the owner's yes to delete it.
