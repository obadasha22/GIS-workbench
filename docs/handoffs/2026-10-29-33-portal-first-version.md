# Handoff: 2026-10-29 Track D (portal): first light version

Branch: `track/portal` (from `main` `a5e3825`). Author/agent: Claude Opus 5.5 (Claude Code) for
yousef sabbagh.

## Changes

Track D of the platform plan, as the light first version the owner chose on 2026-10-29 (steps
D1–D4 of the Phase 2 plan; the deferred items are listed below). The owner approved the step
split and the decisions in this record. Only `apps/portal/` (new) and the lockfile changed;
`packages/shared` (the contract) and `apps/web` are untouched.

- `c0db78a` (D1): `apps/portal`, a Vite + React + Tailwind app like `apps/web`, served at `/`
  with the routes `/` (search) and `/listings/:id`. Arabic RTL first, English from
  `src/i18n/locales/{ar,en}.json` (the same `locale` storage key as the back office). In
  development it serves the back office's static files (`apps/web/public`: the unpacked basemap
  and the COD-AB data) on port 5174; the build does not copy them (`copyPublicDir: false`),
  because one Worker serves both apps from one copy in Phase 3.
- `a90292a`: the data layer (`src/data/`). `PortalData` has one method per public route
  (`search`, `pins`, `listing`); `fixtureData()` answers them from
  `packages/shared/fixtures/` with the API's rules: facet counts without their own filter,
  prices compared in the query currency (rent per month), price buckets with SYP edges rounded
  to two significant figures, the API's sorts, approximate points on the 0.003° grid, no
  contact phone, no parcel for an approximate listing. `portalData` in `src/data/index.ts` is the
  one place Phase 3 swaps for the API. The page URL uses the contract's canonical search form
  (`listingQueryToParams`), so a search is a share link.
- `28c58cc` (D2): the search page. Deal-type tabs and filters with a count beside every option
  (property type, area, price in USD or SYP with buckets and min/max, rooms, area in m²), a
  free-text box (`q`), sort and pages. Three panes from 1024 px (filters | list | map, mirrored
  for RTL); below that one column with a map/list button and a full-screen filter sheet. Area
  names come from the static `damascus-rif-admin-labels.geojson` (32 KB).
- `8baaa51` (D3): the results map (`src/map/`). `basemap.ts` is a trimmed copy of the back
  office's loader (same static files, same `basemap://` protocol, no satellite switch). Pins are
  clustered by MapLibre and drawn as price pills; hovering a card or a pin darkens the other,
  and an opened pin (dark) shows a mini card linking to the listing.
- `5fcde78` (D4): the listing page: photo stand-in, property facts, a legal facts block that is
  always in the same place ("not given" when missing), description and amenities, a location
  map (the parcel outline, dashed while approximate, or a circle of about 300 m for an
  approximate location), the contact box and a share button (share sheet or copied link).
  "Back to results" keeps the search.
- `e7bb4a8`: phone polish (number spacing in Arabic, folded map credits on phones).

Request budget (`docs/api/realestate.md`): the list is asked for once per user action after
400 ms, and the text box joins the search only when typing pauses; the pins are asked for once
per filter change (sort and page do not count), clustered and fitted locally, and panning makes
no request; the mini card reads the listing route the listing page reads.

Decisions (owner, 2026-10-29): the sample data has no media, so a stand-in picture per
category shows; the contact box names the advertiser, agency, verified marks and WhatsApp,
and the phone waits for sign-in (Phase 3), with no fake number; SYP prices use the sample rate
13,000 SYP per USD (the API's test seed uses the same); `sharesOffered` is not shown until pull
request #8 is merged; no dark theme and no satellite switch in this version.

Deferred (Phase 2 plan): drawing a search area, the distance and landmark filters, nearby
places, price per m² against the area (Phase 5), the instalment calculator, favourites
(Phase 4), the satellite switch, indexing by Google (Phase 3).

## Verification

- Repository root: `pnpm test` (shared 44, API 11, portal 16, web 71), `pnpm typecheck`,
  `pnpm build` (the portal builds to 9 files), `pnpm run test:handoff` (9/9) and
  `pnpm run format:handoff` passed.
- Portal tests: the sample search, facets, prices, sorts, pages, pins and the public listing are
  parsed with the contract's schemas; the URL form round-trips; every interface key exists in
  both languages, including keys built from code lists.
- Checked in the app's built-in Chromium against the dev server: the search page in Arabic at
  1400 px (three panes, counts, map with clusters and price pills, a pin opening its mini card),
  in Arabic at 375 px (list, map view), in English at 375 px (filter sheet in SYP), and the
  listing page in Arabic at 1400 px (exact location with a dashed parcel outline) and English
  at 375 px (approximate circle).
- Not run: E2E, a real phone or Safari, the production build served by a Worker (the build does
  not include the basemap files), and the real API (Phase 3).

## Risks and next steps

- Contract notes for a small contract pull request: the sample data has no media, so the
  gallery and `coverKey` are untested; the portal also needs the public `MEDIA_BASE_URL` at
  build time. A listing card carries `legalClass` while the listing page hides the parcel of an
  approximate listing, so the page shows the legal class as "not given" where the card showed
  it; a `legalClass` on `listingPublicSchema` would close that.
- Sample-only differences, gone once Phase 3 calls the API: the area facet knows only the pcode
  prefixes (OCHA neighbourhoods count only for themselves), `q` is a plain substring match (no
  smart search, `interpreted` is always null), and the exchange rate is fixed.
- `src/map/basemap.ts` copies part of `apps/web/src/map/basemap.ts`; at the merge both apps can
  share one module, and the Worker must serve the back office's static files to the portal.
- In development the map takes several seconds to show its first tiles while the dev server
  transforms them; the first `dev` run also unpacks the basemap.
- Next: Phase 3 swaps `portalData` for the API and wires sign-in for the phone reveal; the
  deferred items above come back after it. No new security risks identified: the portal reads
  public data only and stores nothing but the language choice.
