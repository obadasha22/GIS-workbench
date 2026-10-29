# Wireframes: the public portal

Track A (research), 2026-10-28. Grey-box layouts for Track D (portal), drawn right to left as
the portal will be (Arabic first). They show where things go, not the final look: colours,
type and spacing are Track D's. Sample content comes from `packages/shared/fixtures/`.

Sources of the patterns: Booking's three panes and sahibinden's listing page (section 1 of
`docs/PLATFORM_PLAN.md`), and the market study (`market-study.md`).

## 1. Search, desktop: filters, list, map

![Portal on desktop](wireframes/portal-desktop.svg)

- **Three panes**, mirrored for RTL: filters on the right, results in the middle, map on the
  left (Booking has them left to right).
- **Header:** one smart search box ("ابحث بكلماتك…"), turned into filters by Track B; sign-in
  and the language switch.
- **Deal type tabs** (بيع، إيجار، استثمار، مشاريع) above everything, then the result count and
  sort.
- **Filters with counts:** area, category, price (USD or SYP), area in m², legal class. Rooms,
  amenities and title document sit under "مزيد من الفلاتر", folded, so the common search stays
  short (owner's rule: keep it light). Counts come from `facets` in
  `listingSearchResultSchema`.
- **Result card** (`listingCardSchema`): photo, title, price, shares when only part is offered,
  area, legal class, place, and one trust mark ("راجعه الفريق" or "وكيل موثّق"), favourite
  heart.
- **Map:** price pills (`listingPinsSchema`), clusters with a count, the opened pin dark and the
  matching card outlined, a mini card on the pin. Controls: satellite or hybrid, draw a search
  area, near a landmark or point, zoom, and "search when the map moves".

## 2. Search, phone: list and map

![Portal on a phone](wireframes/portal-mobile.svg)

- One column. The list and the map are two views of the same search, switched by a floating
  button (الخريطة / القائمة), as in Booking and Bayut.
- Filters open from the "الفلاتر (3)" chip as a full-screen sheet; chosen filters show as chips
  that remove with ✕.
- On the map, a tapped pin shows one card at the bottom; swiping it moves to the next result.

## 3. Listing page (sahibinden style)

![Listing page](wireframes/listing-page.svg)

- **Top:** back to results, breadcrumb (governorate › area › type), title, listing number and
  date; save and share link.
- **Three columns,** mirrored for RTL: photos (with drone images when there are any), the facts
  table, and the contact box, which stays on screen while scrolling.
- **Facts table:** price, shares offered, type, deal, whole area, the area of the share and the
  price per m² (both worked out from the shares, marked "تقريباً"), place, valid until. Rooms
  and floors show only when given.
- **Legal facts block** (from the market study, Rightmove's material information): legal class,
  title document, shares offered, how the parcel was drawn, confidence, land use. Always in the
  same place; a missing fact reads "غير مذكور".
- **Contact:** the phone appears only after sign-in and every reveal is logged; inquiry and
  WhatsApp buttons; report a problem.
- **Location:** the parcel outline (dashed = approximate) over the map, satellite or hybrid.
- **Nearby places** with straight-line distances, from OSM places (who computes them is open
  question 2 below).
- **Price per m² against the area:** labelled as asking prices on the platform, not sale prices
  (Phase 5; hidden until there are enough listings).
- **Instalment calculator:** down payment and months give a monthly amount, without interest,
  as an estimate only.
- **Similar listings nearby** at the end.

## What each part needs

| Part                                 | Contract today                                                              | Who builds it         |
| ------------------------------------ | --------------------------------------------------------------------------- | --------------------- |
| Filters with counts, sort, tabs      | `listingSearchQuerySchema`, `facets`                                        | B (counts), D         |
| Cards, pins, clusters                | `listingCardSchema`, `listingPinsSchema`                                    | B, D                  |
| Drawn area, near a point             | `polygon`, `near` + `radiusM` in the search query                           | B (PostGIS), D        |
| Smart search box                     | `q`, `interpreted`                                                          | B (Workers AI), D     |
| Shares on cards and page             | `sharesOffered`, on `contract/listing-shares` (not yet in `main`)           | contract PR, D        |
| Legal facts block                    | `legalClass`, `titleDocument`, parcel `source`, `confidence`, `approximate` | D                     |
| "Reviewed by the team" mark and date | review workflow; the review date is not in the public schema yet            | open question (below) |
| Phone after sign-in, logged          | `POST /listings/:id/contact`, `contact_reveals`                             | B, D                  |
| Nearby places                        | not in the contract yet                                                     | open question (below) |
| Price per m² against the area        | Phase 5                                                                     | later                 |
| Instalment calculator                | code only, in the page                                                      | D                     |

## Open questions for the contract

1. **Review date on the public page.** `listingPublicSchema` has `publishedAt` but not when the
   team last reviewed the listing. `publishedAt` may be enough ("نُشر بعد مراجعة الفريق"); a
   separate date needs a small contract change.
2. **Nearby places.** The listing page wants schools, hospitals, transport and mosques with
   distances. Either the API adds them to `listingPublicSchema`, or the portal works them out
   from the place files it already has (`search-index.json`, businesses). The second needs no
   contract change and no extra request.
