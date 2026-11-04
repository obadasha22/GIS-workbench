# Map and place search plan (UX-19 to UX-25)

Version 1, 2026-11-04. Base: `obada/ux-production` at `bcf1bd2` (record 55; the UX production
plan is live on the pilot preview). Written by Claude Code after the owner tried the live map;
an implementing AI does every packet and Claude Code reviews the result.

## 0. How to work

- Everything in `docs/plans/ux-production-plan.md` sections 0, 1, 5 and 6 applies unchanged
  (rules, environment, checks, review). Read it first, then this file.
- Work on `obada/ux-production` (continue the branch). One packet = one commit. Commit this
  plan file in the first commit. Next handoff record number: 56.
- Write migration 007; never apply it. No push, deploy or live SQL without the owner's yes.
- Never invent places or outlines: no Marota City or other development is seeded. The team
  draws them (UX-20).

## 1. What the owner saw (2026-11-04, live preview, signed in as admin)

1. Typing a city or area in the client map's search box does nothing and the map does not
   move. **Cause:** the box only runs the listing search (`/listings/search` with `q`).
   The back office already has a place search over 15,501 names (OCHA areas, OSM, GeoNames,
   Overture) in `apps/web/src/map/place-search.ts` + `components/PlaceSearch.tsx`, served
   as `/data/search-index.json`. The client map never uses it.
2. "Marota City" (ماروتا سيتي) does not exist on the map. No OCHA, OSM or GeoNames area
   has it; the index only has an Overture point named "Marota city", typed as an
   organisation.
3. The opportunities should look obvious on the map, like sahibinden but our own way:
   strong price tags, and a hover card with a photo.

## 2. Owner decisions (fixed, don't reopen)

| Topic                  | Decision (2026-11-04)                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Developments and zones | The team draws them in the back office ("named areas"); they show as labelled outlines and in search. Nothing seeded. |
| Zoomed out             | Keep clustered pins (no area-count shading).                                                                          |
| Map tools              | Draw to search, a hover card with photo (desktop), a full-screen map. **No** layers button.                           |
| Colours                | Owner-type colours stay (plan v4 section 3).                                                                          |

## 3. Packets

### UX-19. Place search in the client search box (the bug)

- Move `apps/web/src/map/place-search.ts` and its test into `packages/shared` (for example
  `packages/shared/src/places/`). Both apps import it from there; the back office must
  behave exactly as before. `REGION_BBOX` comes along or is passed in.
- The client index: measure `search-index.json` gzipped. If it is over 300 KB, have
  `scripts/basemap/build-search.mjs` also write a places-only file without shops, banks and
  other businesses: settlements, areas, neighbourhoods, landmarks and named land. Load the
  index only on the first focus of the box, never on page load.
- Search box (`SearchPage.tsx`), from 2 characters:
  - A dropdown with up to 6 places: name, a kind label and the parent area. Named areas
    (UX-20) come first.
  - The first row is always "ابحث عن فرص: «…»" / "Search opportunities: «…»", which runs
    today's listing search.
  - Arrow keys, Enter and Escape work, as do the ARIA combobox roles; RTL and LTR.
- Choosing a place:
  - An OCHA area (it has a pcode): set the `adminArea` filter and fly the map to that
    area's bounds.
  - Any other place: fly to it with `placeZoom(kind)`, then apply the visible map as
    `bbox`, exactly like "Search this area", with its chip.
  - Briefly mark the chosen place on the map (a ring or label that fades).
- Enter with no row chosen keeps today's listing search.
- New locale keys in ar and en (kind labels: city, town, village, neighbourhood, area…).

Done when: typing "جرمانا", "المزة" or "Jaramana" shows them; choosing one moves the map
and filters the list; nothing loads until the box is focused.

### UX-20. Named areas drawn by the team

- Migration `apps/api/migrations/007_named_areas.sql`: `realestate.named_areas` with:
  - `id uuid`, `name_ar`, `name_en`;
  - `kind` (`development`, `zone`, `landmark`);
  - `geometry geometry(MultiPolygon, 4326)`, checked valid and inside the Damascus and Rif
    Dimashq union the way parcel outlines are;
  - `hidden boolean`, `version`, `created_by`, timestamps;
  - a history like the catalog's.
- API:
  - `GET /named-areas` (`member`, edge-cached): visible ones only, simplified for the map.
  - `POST /manage/named-areas` and `PUT /manage/named-areas/:id` (`editor`), with `version`.
  - Hiding needs `supervisor`. Follow the catalog and parcel routes for validation, errors
    and history.
  - Contract in `packages/shared`, `docs/api/realestate.md`, unit and DB tests.
- Back office page "المناطق المسماة" / "Named areas": a list, then draw or edit the outline on
  the map, reusing the parcel outline tools (`outline-map.ts`, `parcel-map.ts`).
- Client map:
  - Draw named areas as a thin dashed outline with the name at the centre, from about zoom 12. They sit under the listing outlines and do not take clicks from them.
  - Include them first in the UX-19 place search.

### UX-21. Price tags you can't miss (our own way)

`apps/portal/src/map/ResultsMap.tsx`:

- **Price tags:** the pill is filled with the listing's owner-type colour, with white bold
  text and a small pointer tail marking the exact spot.
  - Hovered or selected: gold fill (`#E8B53A`), ink text, drawn above the rest.
  - "By bid" and "on request" use the same shape.
  - Check that white text is readable on every owner colour, the grey included.
- **Clusters** stay as they are (owner's choice), slightly larger, with a white ring.
- **Outlines:** a thicker line from zoom 14; dots below zoom 13 get radius 8 and a white
  ring.
- Update the legend if the look changes.

### UX-22. Hover card with a photo (desktop)

- With a fine pointer only, resting 200 ms on a price tag, dot or outline shows a compact card
  next to it:
  - cover photo (the `Photo` component, or the category placeholder);
  - title;
  - area name, size and price;
  - the owner chip.

  Leaving hides it; a click still opens today's mini card.

- Reuse `MiniCard`'s data loading, in a compact mode, with a small in-memory cache. No extra
  request when the list already holds that listing.
- Touch devices are unchanged: a tap opens the mini card.

### UX-23. Draw to search

- A map button "ارسم منطقة" / "Draw an area" (top end, under the zoom buttons).
- Drawing: a click or tap adds a point. A double-click, a tap on the first point, or a
  "Done" button closes the shape (3 or more points). Escape or "Cancel" stops.
- The shape goes into the URL as `polygon` (the API and `searchPolygonSchema` already
  support it; respect its limits). It is drawn dashed, and a chip "منطقة مرسومة ×" removes it.
- Drawing clears `bbox`, and "Search this area" clears `polygon`. Back works.
- No new dependency: draw with MapLibre sources, like the back office outline tool.

### UX-24. Full-screen map

- A button (top end): the header, search rows and list hide and the map fills the viewport.
  Use the Fullscreen API where it exists; iPhone Safari has none, so hiding the page chrome
  must work alone.
- Escape or the button exits; resize the map both ways.

### UX-25. Tests and checks

- Unit tests for the moved place search in both apps.
- DB tests for named areas: create, edit, version clash, outside the union refused, editor
  cannot hide, member reads only visible ones.
- E2E in `e2e/portal-ux.spec.ts`:
  - typing "جرمانا" offers the place and choosing it sets `adminArea`;
  - drawing puts `polygon` in the URL, and its chip clears it;
  - the hover card appears (desktop);
  - full screen hides the header.
- Screenshots at 390 and 1280 px, Arabic and English, kept out of git.
- Full checks from `ux-production-plan.md` 5.2, then record 56 and `HANDOFF.md`.

## 4. Owner items after this plan

- Approve migration 007 on `pilot-v1`, then a preview deploy.
- The team draws Marota City and the other developments in "Named areas".
- Enter real opportunities: an empty pilot hides most of what this plan changes.
