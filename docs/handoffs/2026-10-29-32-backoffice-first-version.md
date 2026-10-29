# Handoff: 2026-10-29 Track C (back office): first light version

Branch: `track/backoffice` (from `main` `a5e3825`). Author/agent: Claude Opus 5.5 (Claude Code)
for yousef sabbagh.

## Changes

Track C of the platform plan, as the light first version the owner chose (steps C1–C5 of the
Phase 2 plan; the deferred items are listed below). The owner approved each step's design
before it was written. Only `apps/web/` changed: `src/admin/` (new), the `/admin` routes in
`src/App.tsx` and the `admin.*` strings in `src/i18n/locales/{ar,en}.json`. The contract
(`packages/shared`) is untouched.

- `25672a0`: `/admin` with a menu by role, a development-only role switcher (one sample user
  per role from `packages/shared/fixtures/people.json`) and the data layer
  `src/admin/data/store.ts`. `SampleBackOffice` runs the `/manage` routes of
  `docs/api/realestate.md` on the sample data with the API's rules (access levels, versions and
  `conflict`, the status workflow, a history row for every write and a status event for every
  status change) and keeps the changes in this browser's storage. Phase 3 replaces it with
  fetch calls to `/api/v1/manage`. Production builds have no user until Neon Auth is wired.
- `7bd36c2`, `4564f58` (C1): the parcel editor over the satellite view (`ParcelsPage.tsx`,
  reusing `MapCanvas`, `MapControls` and Terra Draw): draw or reshape a parcel, measured area,
  legal class, source and confidence, an approximate flag, send for review. `geometry.ts`
  computes the area, a point on the surface and an overlap check (sampled, more than 1 m²),
  refused as `parcel_overlap` like the database trigger.
- `2bb063f` (C2): owners and shares (`ParcelRights.tsx`): the parcel's rights and parties,
  search or add a party, shares of 2400 with the free remainder; above 2400 is refused as
  `shares_exceeded`.
- `a11e52b` (C3): the listing editor (`ListingEditor.tsx`, `listing-form.ts`,
  `listing-input.ts`): only the required fields, SYP or USD, rent per month or year, a location
  on the map, validity in days. Photos (`ListingPhotos.tsx`, `photos.ts`) are shrunk in the
  browser to WebP at most 1600 px, uploaded, reordered and deleted; in the sample layer they
  stay in memory for the visit. An agent's edit of an active listing sends it back to review.
- `9af9b3e` (C4): `/admin/review` for reviewers (`ReviewPage.tsx`): listings and parcels in
  review, oldest first (`GET /manage/review`); approve (`active` / `published`) or return to
  draft with a note, which is required when the record is someone else's (the API's rule, now
  also in the sample layer); the record's versions and status changes in one list
  (`GET /manage/history/:entityType/:id`). "Open in editor" links to the listing editor or to
  `/admin/parcels?id=`, which now opens that parcel. For reviewers the dashboard's in-review
  card leads to the queue.
- `5dea612` (C5): `RequireAccess` takes a page name and reads its level from `ADMIN_PAGES`, so
  the menu and the page guard share one level (agent: listings; data entry: parcels too;
  reviewer and admin: review too). The data layer checks again on every call, as the API does.

Deferred (Phase 2 plan): GPS mode for phones, bulk import, a building as a unit, slope, the map
picker, the admin screens (users, agencies, exchange rate, owner-name log) and ID review
(Phase 4).

## Verification

- Repository root: `pnpm test` (shared 44, API 11, web 106), `pnpm typecheck`, `pnpm build`
  (9,948 files; the existing warning about chunks over 500 kB), `pnpm run test:handoff` and
  `pnpm run format:handoff` passed.
- Back office tests (`apps/web/src/admin`): the sample data through the contract schemas;
  access by role; parcel writes, overlap and status; rights and the 2400 limit; listing writes,
  review, photos; the review queue, approval, the required note and history order; a role
  matrix over the data layer that must match the menu; and a server render
  (`react-dom/server`) of every page that must refuse roles below its level (the parcel page
  only for refusals, because its map needs a browser). Changing the review page's level made
  the guard test fail, as intended.
- Browser: C1–C3 were checked earlier in the app's built-in Chromium in Arabic at about
  1024 px (parcels list, form, drawing, overlap warning, rights 2400/2400, a listing created as
  an agent with two photos shrunk to WebP 1600×1067 and reordered). For this record, Playwright
  Chromium against the dev server took screenshots of every page (home, listings, new listing,
  parcels, a parcel opened by `?id=`, a refused page) and of the review flow (queue, item,
  return with a note, history after sending again), in Arabic and English at 375 px and
  1280 px: no page errors and no horizontal scroll. The built-in browser pane also ran the
  review flow in Arabic at 1024 px.
- Not run: E2E, a real phone or Safari, the real API (Phase 3).

## Risks and next steps

- Contract gaps: there is no `GET /manage/projects` (the editor lists the sample projects
  directly), and photo reordering uses `PUT /manage/media/:id` from contract pull request #9,
  not yet in `main`.
- Known limits: the overlap check in the browser is approximate (a sampled grid); no snapping
  to neighbours (the contract expects it, Terra Draw does not give it simply); multipart parcels
  cannot be reshaped; photos last only for the visit in the sample layer; sample records have no
  history until written in this browser; the editor at `/` stays as it is (the portal takes `/`
  at the merge).
- Phase 3: swap `SampleBackOffice` for the API (same method per route), wire Neon Auth and drop
  the role switcher, serve photos from R2 (`MEDIA_BASE_URL` + key).
- No new data, security or deployment risks: nothing is deployed, no SQL was run, and the role
  switcher exists only in development builds.
