# Damascus land and real-estate platform: full plan

Version 2, 2026-10-27. Base: `main` at `27ec65a`. Converted from the owner's plan v2 (HTML)
into the repository; the decisions in section 6 are settled.

We don't build the concept from zero. We take the patterns that work on Booking.com,
sahibinden, Zillow and Bayut, map each to a layer or feature we already have or can add, and
build every phase on free tiers only. The budget is $0.

Booking.com was examined live. sahibinden blocked automated access with a human check, so its
features come from its own published material and coverage. Zillow and Bayut come from public
sources (listed at the end).

## 1. What the leading sites do (the patterns we take)

### Booking.com map view

- Three panes side by side: filters, result list, map.
- A pin for each result; with dates chosen, the pins show prices. A clicked pin opens a mini
  card (name, stars, rating, location score, favourite heart) and changes colour.
- "Search on map" box, a satellite toggle, landmark icons, zoom and scale.
- Filters with a count next to every option: score, property type, facilities, distance from
  centre, landmarks, brands, accessibility.
- "Smart filters": a free-text box ("what are you looking for?") that turns words into filters.
- Sorting, list/grid switch, favourites.

Examined live on booking.com (Dammam results, map opened).

### sahibinden (real estate)

- Map view with filters on the left; pick a street or area and zoom in to the exact listings.
- Each listing shows its location on a map, with distances to nearby areas.
- Sahibindex price index: price per m² for sale and rent over 3 years, by area, building age
  and room count, plus residents' demographics and nearby schools, hospitals and transport.
- Land plots are checked against the official parcel query (TKGM). TKGM itself labels
  positions as approximate and "not for official or commercial use", the same honesty we need.

From sahibinden's help pages and app listing, emlakkulisi.com, TKGM Parsel Sorgu.

### Zillow

- Draw your own search area on the map.
- Commute filter (properties within X minutes of a place).
- School boundary overlay.
- Street, satellite and hybrid map types.

From public Zillow feature guides.

### Bayut (UAE, Arabic)

- Map view filtered by purpose (buy/rent), price, type and bedrooms.
- Built around location: distance to schools, workplaces, metro, parks.
- Arabic and English, phone-first.

From Bayut's map-view announcement and blog.

## 2. Layers and features: theirs, ours, and the free source for each

| Layer / feature                     | Booking                 | sahibinden    | Zillow / Bayut              | Ours today                                    | Plan (where)                                                | $0 source                                                                    |
| ----------------------------------- | ----------------------- | ------------- | --------------------------- | --------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Street basemap                      | Google                  | Yes           | Yes                         | Done, self-hosted OSM                         | Done                                                        | OSM (ODbL), our static files                                                 |
| Satellite / hybrid                  | Toggle                  | Yes           | Street / satellite / hybrid | Done: EOX 2025, 10 m                          | Track E: hybrid road style, picker in C and D               | EOX (free while non-commercial)                                              |
| Sharp aerial (cm-level)             | No                      | No            | No                          | No                                            | Track E: drone overlays where available                     | OpenAerialMap (CC BY): a Douma council drone pilot exists (Dec 2025, 2.9 cm) |
| Buildings (2D / 3D)                 | No                      | No            | Partial                     | Done: 595k footprints, 3D toggle              | Track C: pick a building as the listing's unit              | OSM + Microsoft/Overture (ODbL)                                              |
| Terrain, contours, land cover       | No                      | No            | No                          | Done                                          | Track C: slope on land plots                                | Tilezen terrain, ESA WorldCover                                              |
| Admin areas, neighbourhoods         | No                      | Area pick     | Yes                         | Done: 2 / 10 / 37 / 100 areas                 | Track D: area filter; Phase 5: price units                  | OCHA COD-AB                                                                  |
| Landmarks and places                | Landmark icons + filter | Nearby places | Schools, metro, parks       | Done: OSM POIs, 5,477 names, 1,399 businesses | Track B: landmark filter, nearby list                       | OSM, GeoNames, Overture                                                      |
| Place search                        | Search on map           | Yes           | Yes                         | Done: 15,501 places, AR/EN                    | Done                                                        | Our index                                                                    |
| Listing pins, clusters, price pills | Yes                     | Yes           | Yes                         | No                                            | Track D (portal) + B (API)                                  | Our data, MapLibre clustering                                                |
| List ↔ map sync, opened-pin colour  | Yes                     | Yes           | Yes                         | No                                            | Track D                                                     | Code only                                                                    |
| Filters with counts                 | Yes                     | Yes           | Yes                         | No                                            | Track B (counts) + D                                        | Neon queries, cached at the edge                                             |
| Draw a search area                  | No                      | Area pick     | Zillow                      | Drawing tools exist                           | Track D: reuse Terra Draw                                   | Code only                                                                    |
| Distance from centre / landmark     | Filter                  | Distances     | Proximity                   | Measuring exists                              | Track B + D                                                 | PostGIS on Neon                                                              |
| Smart free-text search              | Smart filters           | No            | No                          | No                                            | Track B: Arabic text → filters                              | Workers AI free allowance (10,000 neurons/day)                               |
| Parcels (land plots)                | No                      | Via TKGM      | County data                 | No official data                              | Track C: team traces; GPS corners on phone                  | Our team, EOX + drone imagery                                                |
| Zoning plan overlay                 | No                      | No            | Zoning (some US)            | No                                            | Track E: georeferenced plan scans, if obtained              | Municipal plans (if shared)                                                  |
| Price per m² index                  | No                      | Sahibindex    | Zestimate-style             | No                                            | Phase 5: by neighbourhood, monthly                          | Our listings, aggregated in Neon                                             |
| Population density                  | No                      | Demographics  | No                          | No                                            | Track E: optional layer                                     | WorldPop 100 m (CC BY 4.0)                                                   |
| Commute time                        | No                      | No            | Zillow, Bayut               | No                                            | Later: no free routing service allowed (we can't self-host) | Not $0 yet                                                                   |
| Favourites, saved searches, alerts  | Hearts                  | Yes           | Yes                         | No                                            | Phase 4                                                     | Neon Auth (60k users free), Web Push                                         |
| Your own layers, measure, print     | No                      | No            | No                          | Done                                          | Back office keeps them                                      | Done                                                                         |

Our edge: none of the big sites offers buildings, terrain, land cover, sharp drone imagery or
a user's own layers. Those are exactly what land deals need.

## 3. The $0 stack: what's free, the limits, how we stay inside them

| Need                 | Free service                                  | Free limit (checked 2026-10-27)                                                                        | How we fit                                                                                                                                                                                                                       |
| -------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosting both apps    | Cloudflare Workers Free                       | 100,000 dynamic requests/day; static files free and unlimited; 20,000 files per version (we use 9,948) | One Worker serves the portal at `/` and the back office at `/admin`, sharing one copy of the basemap files. API answers are cached (see [the API contract](api/realestate.md#request-budget-workers-free-100000-requests-a-day)) |
| Database             | Neon Free + PostGIS                           | 1 GB per project (from 2026-10-02), 100 compute-hours/month, scales to zero, 10 branches, 100 projects | Enough for tens of thousands of parcels and listings. Dev and preview work on branches                                                                                                                                           |
| Sign-in              | Neon Auth                                     | 60,000 monthly users; email, Google, magic link, one-time code                                         | Staff, agents and clients. To check: whether its sign-in emails stay free                                                                                                                                                        |
| Photos and documents | Cloudflare R2 + Neon object storage           | R2: 10 GB, 1M writes and 10M reads/month, no transfer fees. Neon: 5 GB per project                     | Photos shrunk in the browser to about 200 KB WebP, so about 50,000 photos in R2. ID images go to a private bucket, encrypted                                                                                                     |
| Smart search         | Workers AI                                    | 10,000 neurons/day                                                                                     | Arabic text to filters; falls back to normal search when the day's allowance runs out                                                                                                                                            |
| Alerts               | Web Push + in-app                             | Free                                                                                                   | Sending email isn't available on Workers Free, so alerts use browser push and an in-app inbox                                                                                                                                    |
| Imagery              | EOX, OpenAerialMap                            | EOX non-commercial; OAM CC BY                                                                          | Free while the platform is free; drone pilots with local councils                                                                                                                                                                |
| Visitor stats        | Cloudflare Web Analytics                      | Free                                                                                                   | No cookies                                                                                                                                                                                                                       |
| Checks (CI)          | GitHub Actions                                | GitHub's free minutes                                                                                  | Already running                                                                                                                                                                                                                  |
| Address              | workers.dev subdomain                         | Free                                                                                                   | Preview already there; a custom domain isn't $0                                                                                                                                                                                  |
| Writing code         | DeepSeek chat (briefs and zips) + Claude Code | $0 as long as no paid API is used                                                                      | As today                                                                                                                                                                                                                         |

Not free, so postponed or replaced: SMS/WhatsApp codes and alerts (replaced by Google/email
sign-in and Web Push), sending email on Workers Free (replaced by push), sub-metre commercial
imagery (replaced by team tracing, GPS corners and drone pilots), commute-time routing, a
custom domain, a lawyer's review, and Workers Paid ($5/month) once traffic passes 100,000
dynamic requests a day. All of these move to Phase 6, when money exists.

## 4. Phases, status and where each is done

| #   | Phase                                 | Status               | Where                          |
| --- | ------------------------------------- | -------------------- | ------------------------------ |
| 0   | GIS base                              | Done                 | `main` `27ec65a`               |
| 1   | Shared contract                       | In review            | `track/contract` → `main`      |
| 2A  | Research, categories, wireframes      | Started (this study) | `track/research`               |
| 2B  | API, sign-in, storage, smart search   | After 1              | `track/api`                    |
| 2C  | Back office                           | After 1              | `track/backoffice`             |
| 2D  | Public portal                         | After 1              | `track/portal`                 |
| 2E  | Basemap, imagery, extra layers        | After 1              | `track/basemap`                |
| 3   | Merge stage, v1 release               | After 2              | `release/platform-v1` → `main` |
| 4   | Accounts, alerts, trust               | After 3              | Tracks B, C, D, round 2        |
| 5   | Price index, projects, insight        | After 4              | Tracks B, D, E, round 3        |
| 6   | Going commercial (the non-free items) | When money exists    | All tracks, round 4            |

### Phase 0: GIS base (done)

Where: `main` at `27ec65a`; pull requests #5 and #6 merged 2026-10-27; handoff records 17–23.
Deployed: not yet (the preview still serves `eb4cf94`).

Self-hosted basemap with buildings, terrain, land cover, satellite, admin areas, place names
and businesses; place search; drawing, measuring, import, print and identify tools; phone
layout; dark theme. Checks: tests, build, E2E 28/28, CI green.

### Phase 1: Shared contract

Branch `track/contract` from `main`, then a pull request into `main` (owner's yes).
Folders: `packages/shared/src/realestate/`, `packages/shared/src/catalog/`,
`packages/shared/fixtures/`, `apps/api/migrations/002_realestate.sql`,
`docs/api/realestate.md`, `docs/PLATFORM_PLAN.md`.

- Data shapes for parcel, right and party (shares out of 2400), building unit, listing,
  project, media, inquiry, favourite, saved search, notification and role.
- Search contract taken from Booking: filters with counts, sort, map bounds, a drawn area,
  distance from a point.
- Tables (PostGIS) as a migration file only; the API route list; sample data for C and D.
- This plan in the repository; `HANDOFF.md` corrected.

Done when the owner approves it and it's merged to `main`.

### Phase 2: Independent tracks (after phase 1)

Each track branches from `main` and edits only its own folders. Nothing reaches `main` until
Phase 3.

**A. Research and categories** (started). `track/research`: `docs/research/`,
`packages/shared/src/catalog/`.

- This study, extended: Aqar, Property Finder, Rightmove, Dubai Land Department.
- Category list in Arabic and English (with ملك، أميرية، متروكة مرفقة، متروكة محمية، خالية
  مباحة، وقف), mapped to LADM, LBCS and RESO.
- Wireframes copying Booking's three panes and sahibinden's listing page; project brief update.
- Talk to local councils about drone pilots (the Douma one already exists) and zoning plans.

**B. API, sign-in, storage, smart search.** `track/api`: `apps/api/`.

- Contract routes with role checks; Neon Auth.
- Search with filter counts, map-bounds and drawn-area queries, distance from landmarks,
  nearby places.
- Smart search: Arabic text → filters through Workers AI, with a plain-search fallback.
- Uploads to R2 (photos shrunk in the browser); review workflow; audit log; inquiry log.
- Edge caching to stay under 100k requests/day.

**C. Back office.** `track/backoffice`: `apps/web/`, served at `/admin`.

- Parcel editor over satellite and drone imagery: snapping, overlap check, area, slope, legal
  class, owners and shares, source and confidence.
- Pick an existing building footprint as the unit for apartments and shops (no tracing).
- Phone mode for field teams: capture a plot's corners with GPS.
- Listing editor (SYP/USD, photos), review queue with history, bulk import, basemap picker.

**D. Public portal.** `track/portal`: `apps/portal/` (new), served at `/`.

- Booking-style three panes (filters with counts | list | map); one column with a map toggle
  on phones.
- Price pills, clusters, list ↔ map hover sync, opened-pin colour, mini card with photo and
  favourite.
- Draw-an-area search, distance-from filter, landmark filter, smart search box,
  satellite/hybrid switch.
- sahibinden-style listing page: photos, location map, nearby places with distances, parcel
  facts, price per m² against the area average, an instalment calculator, share link.
- Arabic RTL first, English; pages indexed by Google.

**E. Basemap, imagery, extra layers.** `track/basemap`: `scripts/basemap/`,
`apps/web/basemap/`, `apps/web/public/basemap/`, `public/data/`.

- Hybrid style: light roads and labels over the satellite view.
- OpenAerialMap drone overlays where they exist; a way to add new council drone sets.
- WorldPop population layer (optional); zoning plan overlays if plans are obtained.
- Keep the file count under 20,000 for one shared Worker.

### Phase 3: Merge stage, v1 release (after phase 2)

Branch `release/platform-v1` from `main`, then a pull request into `main`.

- Merge order: A → E → B → C → D, each through a pull request with tests, typecheck, build
  and E2E.
- Switch C and D from sample data to the real API; one Worker serving `/` and `/admin`.
- Pilot area live on the preview, entered by the team; checked on a real iPhone in Arabic and
  English.

Done when the owner says yes to `main`. Deploying and applying migrations to the live
database are separate yeses.

### Phase 4: Accounts, alerts, trust (after phase 3)

- Client accounts (Neon Auth), favourites, saved searches with Web Push alerts and an in-app
  inbox.
- ID verification by the team; owner names shown only after it, with every view logged and
  rate-limited.
- Verified-agent badges, report-a-listing, moderation queue, duplicate and fraud checks.

### Phase 5: Price index, projects, insight (after phase 4)

- A Sahibindex-style monthly price per m², for sale and rent, by neighbourhood and
  sub-district, with a map layer and trend charts (once there are enough listings).
- Project module: phases, units, availability, progress photos, instalment plans.
- Team dashboard and exports.

### Phase 6: Going commercial (when money exists)

- A commercial imagery licence (EOX or sub-metre), Workers Paid when traffic needs it, a
  custom domain.
- Email and SMS/WhatsApp alerts, commute-time search, lawyer review, paid listing packages
  (check payment options from Syria).

## 5. Rules that keep the tracks apart

- Each track edits only its own folders; it asks instead of editing another track's files.
- Tracks branch from `main` after Phase 1 and may pull `main` in, but never another track.
- The contract changes only through a small contract pull request to `main`.
- Dependencies go in your own app's `package.json`; lockfile and `HANDOFF.md` conflicts are
  settled once, at the merge stage.
- Every push adds its own handoff record named with the track.
- No paid service, no self-hosting: anything outside the $0 stack waits for Phase 6.
- A practice merge into a throwaway `rehearsal/YYYY-MM-DD` branch every week or so catches
  conflicts early.

## 6. Decisions

| Topic          | Decision                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------ |
| Budget         | $0 for every development phase; free tiers only (Cloudflare, Neon, open data).                   |
| Parcel data    | The team traces parcels, marked approximate; official data replaces it if a partner provides it. |
| Model          | Free now, paid later.                                                                            |
| Who publishes  | The data team plus verified agents; the team reviews first.                                      |
| Area           | Damascus and Rif Dimashq.                                                                        |
| Ownership      | The public sees the class; names only for ID-checked clients, every view logged.                 |
| Categories     | Land and agricultural, residential, commercial, projects and investment.                         |
| Contact        | A logged inquiry plus phone/WhatsApp revealed on tap.                                            |
| Apps           | Two front ends, one API; one Worker serves both.                                                 |
| Prices         | SYP and USD.                                                                                     |
| Work structure | Independent tracks, merged once at the end.                                                      |

## Sources

- Booking.com search results with the map open (examined live, 2026-10-27).
- sahibinden: [Harita Özelliği](https://yardim.sahibinden.com/hc/tr/articles/115004686553-Harita-%C3%96zelli%C4%9Fi)
  · [sahibinden.com Emlak app](https://apps.apple.com/us/app/-/id530478406)
  · [Sahibindex price index (emlakkulisi)](https://emlakkulisi.com/guncel/sahibindencom-emlak-endeksi/1193832)
  · [Regional listings on sahibinden](https://www.emrebudak.com.tr/emlak-ve-gayrimenkul-blog/sahibinden-uzerinden-bolgesel-ilanlara-bakmak/)
- [TKGM Parsel Sorgu](https://apps.apple.com/app/1039822649)
  · [Parsel Sorgu guide](https://parselsorgu.tkgm.gov.tr/app/documents/parsel-sorgu-kullanim-kilavuzu-v.1.2.pdf)
- [Bayut map view](https://www.bayut.com/mybayut/map-view-bayut-features-steps/)
  · [Bayut map view launch](https://www.onlinemarketplaces.com/articles/bayut-develops-a-new-map-view-feature-for-its-property-platform)
  · [Zillow map guide](https://digitalocean.wpcompress.com/blog/zillow-map-find-homes-for)
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits)
  · [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
  · [Email Service pricing](https://developers.cloudflare.com/email-service/platform/pricing/)
  · [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Neon Free plan, 1 GB per project](https://neon.com/blog/neon-free-plan-1-gb-per-project)
  · [Neon pricing](https://neon.com/pricing) · [Neon Auth](https://neon.com/docs/auth/overview)
- [OpenAerialMap catalogue for Damascus](https://api.openaerialmap.org/meta?bbox=36.0,33.3,36.7,33.8)
  · [WorldPop Syria 100 m](https://www.worldpop.org/doi/10.5258/SOTON/WP00261)
