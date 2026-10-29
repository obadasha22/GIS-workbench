# Market study, part 2: Aqar, Property Finder, Rightmove, Dubai Land Department

Track A (research), 2026-10-28. Extends section 1 of `docs/PLATFORM_PLAN.md` (Booking,
sahibinden, Zillow, Bayut). None of these sites was examined live or scraped: everything comes
from their own help pages, app-store listings and press coverage (sources at the end). Claims
that only one outlet reports are marked.

The question for each site: what does it do that a land and real-estate map for Damascus and Rif
Dimashq should copy, and what does it need that we don't have? The owner's rule applies
throughout: **keep data entry light** (see `standards-mapping.md`).

## 1. Aqar (Saudi Arabia, Arabic first)

- **Map first.** An interactive map covers every Saudi city; the user frames a search area and
  sees listings with nearby landmarks such as Riyadh Metro.
- **Short filter set:** neighbourhood, price, area, rooms, property type, posting date.
- **Every listing is licensed** by the General Authority for Real Estate (REGA), and every
  advertiser is identified through the national sign-in (Nafath).
- **The state supplies the listing data.** Saudi rules require each ad to show its REGA ad
  licence number and expiry date, the advertiser's name and the broker's licence number, and
  let platforms pull the ad's details from REGA's systems through a technical link. The
  advertiser types little; the registry fills the facts.
- **Rent contracts** connect to the official Ejar platform; daily and monthly booking for rest
  houses, chalets and farms.

Lesson: Aqar shows that an Arabic, map-first portal works with a small filter set, and that
trust comes from identity checks plus an official licence on every listing.

## 2. Property Finder (UAE, also Saudi Arabia, Qatar, Bahrain, Egypt)

- **Map search** with nearby schools, metro stations and clinics (map data by 2GIS, announced
  2019).
- **Area insights:** price maps, community pages, historical transactions, upcoming projects and
  calculators for every UAE community.
- **Data from the land department.** Property Finder builds Dubai's official indexes with the
  Dubai Land Department: Mo'asher (sales) and the Residential Rental Performance Index (from
  Ejari rent registrations, 2022).
- **Permit check on every listing.** The agent enters the Trakheesi permit number; the portal
  checks it, and the permit must be current and match the listing's location, bedrooms, price
  and category (off-plan listings: location only).
- **SuperAgent:** a monthly, automatic badge and ranking boost for agents who answer leads
  quickly, keep listings accurate and report their closed deals.

Lesson: an index is only as good as its transactions. Property Finder gets real prices from the
state; we will only have asking prices from our own listings (Phase 5 must label them so).

## 3. Rightmove (United Kingdom)

- **Draw a search area** on the map and save it by name; add schools, parks and transport to
  the map. Needs a free account.
- **Property alerts:** a saved search sends an email as soon as a matching listing appears.
- **Sold prices** from HM Land Registry, shown by street and area (the registry publishes them
  2–3 months after completion).
- **Listing page:** photos, floorplan, "key features" bullets, map, and a fixed block of
  material facts: tenure (freehold or leasehold, years left), service charge, ground rent,
  council tax band.
- **Missing facts are shown as missing.** Under the national trading-standards guidance on
  material information, Rightmove marks a fact the agent left blank and points the buyer to the
  agent, instead of hiding the gap (reported by The Negotiator; later phases add restrictive
  covenants and flood risk).

Lesson: a few legal facts, always in the same place, are worth more than many optional fields.
For us those facts are the legal class, the title document and the share of the parcel for sale.

## 4. Dubai Land Department (government, Dubai)

The land registry of Dubai. It is not a portal, but it sets the rules every Dubai portal
follows.

- **Registry:** title deeds, sales, mortgages, gifts and inheritance; Ejari registers every
  rent contract; Oqood registers off-plan sales.
- **Licensed brokers only.** Anyone can check a broker's licence by number in the Dubai REST
  app or on the DLD website.
- **Trakheesi ad permit.** Every ad needs a permit. Since April 2023 each permit carries a
  **Madmoun QR code** that must appear on the ad; scanning it shows the authorised details and
  whether the unit is already sold or rented.
- **Automatic ad control.** DLD reports an AI check that reviewed 279,000 ads and corrected
  29% automatically (reported by Gulf News only).
- **Open data.** Transactions (sales, mortgages, gifts), rent registrations, valuations, land,
  buildings, units, brokers, developers and projects are published on Dubai Pulse, with the
  sales and rent indexes built with Property Finder.

Lesson: the state links the listing to the registered unit, so a sold or rented unit cannot keep
being advertised. We cannot link to the Syrian registry, but we can link each listing to **our**
parcel record and close the listing when the parcel's status changes.

## 5. Side by side

| Pattern                      | Aqar             | Property Finder         | Rightmove          | DLD                | Ours (plan)                                       |
| ---------------------------- | ---------------- | ----------------------- | ------------------ | ------------------ | ------------------------------------------------- |
| Map-first search             | Yes              | Yes                     | Yes                | n/a                | Track D                                           |
| Draw a search area           | Frame the map    | No                      | Yes, saved by name | n/a                | Track D (Terra Draw)                              |
| Saved search and alerts      | Yes              | Yes                     | Email alerts       | n/a                | Phase 4 (Web Push)                                |
| Verified advertiser          | National sign-in | Licensed agent          | Agent on contract  | Broker licence     | Team plus verified agents (decided)               |
| Per-listing official check   | REGA licence     | Trakheesi permit        | No                 | Madmoun QR         | Review workflow; link to our parcel               |
| Legal facts in a fixed block | Partial          | Partial                 | Tenure, tax, rent  | Registry           | Legal class, title document, share (Track D page) |
| Sold or transaction prices   | No               | From DLD                | From Land Registry | Open data          | None available; asking prices only (Phase 5)      |
| Price index                  | No               | Mo'asher, rent index    | Market reports     | Official indexes   | Phase 5, labelled "asking prices"                 |
| Nearby places on the listing | Landmarks        | Schools, metro, clinics | Schools, transport | n/a                | Track B (PostGIS) + D                             |
| Agent quality badge          | No               | SuperAgent              | No                 | n/a                | Later (Phase 4 trust)                             |
| Arabic first                 | Yes              | Arabic and English      | No                 | Arabic and English | Yes                                               |

## 6. What we take

1. **The listing inherits the parcel.** Location, area, legal class, land use and zoning come
   from the parcel the team already traced; the listing form asks only for what changes per
   deal: deal type, price, photos and a short text. This is our version of Aqar and DLD filling
   the facts from the registry, and it keeps data entry light. (Track C; the contract already
   links a listing to its parcel through `parcelId`.)
2. **A fixed block of legal facts** on every listing page, Rightmove style: legal class, title
   document, and the parcel's source and confidence. A blank fact shows as "not given", never
   hidden. (Track D)
3. **One mark of trust per listing:** "reviewed by the team" with the review date, instead of a
   permit number we cannot issue. Listings by verified agents show the agent's verified badge.
   (Tracks B and D; the review workflow is in the contract.)
4. **No stale listings on a sold plot.** When a listing closes as sold, the other open
   listings on the same parcel (or unit) go back to review, so a sold plot is not advertised
   by someone else (the Madmoun idea, inside our own data). Back to review, not closed: another
   listing may offer a different unit or share. (Track B; uses the existing listing statuses.)
5. **Short filters:** area, deal type, category, price, area in m², legal class. Rooms and
   amenities stay secondary. (Track D)
6. **Saved drawn areas with alerts**, Rightmove style, when accounts arrive. (Phase 4)
7. **Honest prices.** Without transaction data, every average or index says "based on asking
   prices of listings on this platform". (Phase 5)

**Question for the owner (contract):** land in Syria is often sold in shares (أسهم) of a parcel.
The listing has no field for the share offered (for example 600 of 2400). Adding one is a small
contract change; it is not needed if such sales are rare.

## 7. What we skip, and why

- **Permit numbers and QR codes from a state body:** Syria has no such service we can call.
- **Transaction-based prices and official indexes:** no open transaction data exists.
- **Rent-contract registration** (Ejar, Ejari): a state function, not a portal one.
- **Daily booking** of chalets and farms (Aqar): outside our scope.
- **Agent ranking badges** (SuperAgent): needs lead and deal tracking; revisit after Phase 4.
- **Automatic ad correction by AI** (DLD): the team reviews by hand for now; the smart search
  (Track B) is the only AI use planned.

## Sources

- Aqar: [Google Play listing](https://play.google.com/store/apps/details?id=fm.aqar),
  [App Store listing](https://apps.apple.com/app/id879992882); REGA licensed-platform news
  ([28 platforms](https://rega.gov.sa/media-center/الأخبار-والإعلانات/الهيئة-العامة-للعقار-ت-رخص-28-منصة-عقارية-إلكترونية/),
  [71 platforms](https://rega.gov.sa/media-center/الأخبار-والإعلانات/هيئة-العقار-ت-رخص-71-منصة-عقارية-إلكترونية/));
  [REGA marketing and advertising regulation](https://rega.gov.sa/الأنظمة-والقرارات/الأنظمة-واللوائح-والأدلة/اللوائح/اللائحة-التنظيمية-للتسويق-والإعلانات-العقارية/);
  [guide to the ad licence](https://raghdan.sa/ar/news/complete-guide-to-obtaining-a-real-estate-advertisement-license-electronically-2026-steps-requirements-fees-and-violation-penalties/).
- Property Finder: [Area Insights](https://www.propertyfinder.ae/partnerhub/area-insights/),
  [SuperAgent](https://www.propertyfinder.ae/partnerhub/super-agent/),
  [Trakheesi on Property Finder](https://www.propertyfinder.ae/blog/2017-uae-real-estate-trends-increasing-transparency-trakheesi-permits-quality-listings/),
  [permit rules (help centre)](https://support.propertyfinder.ae/hc/en-us/articles/12169607409682),
  [2GIS map search](https://www.onlinemarketplaces.com/articles/property-and-2dis-uae-launch-location-based-search-engine).
- Rightmove: [Draw a search](https://faq.rightmove.co.uk/support/solutions/articles/7000048757-draw-a-search),
  [Make the most of Rightmove](https://www.rightmove.co.uk/news/?p=29987),
  [material information rules](https://thenegotiator.co.uk/?p=122900).
- Dubai Land Department: [Madmoun launch](https://gulfnews.com/business/property/dubai-land-department-launches-madmoun-service-for-real-estate-ad-verification-1.95202094),
  [AI ad control](https://gulfnews.com/amp/story/business%2Fproperty%2Fdubai-property-ads-land-department-gets-ai-to-correct-listings-1.500104134),
  [DLD transactions on Dubai Pulse](https://www.dubaipulse.gov.ae/organisation/dld/service/dld-transactions),
  [Rental performance index](https://dubailand.gov.ae/en/news-media/dld-first-ever-residential-rental-performance-index-rrpi-for-dubai-released),
  [all data made public](https://www.arabianbusiness.com/money/wealth/money-wealth-real-estate/dubai-land-department-makes-all-real-estate-data-publicly-available-as-emirate-strengthens-transparency),
  [Bayut guide to Madmoun](https://www.bayut.com/agentportal/agents-guide-to-dld-madmoun-service/).
