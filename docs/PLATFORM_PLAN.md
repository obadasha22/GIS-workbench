# Damascus Property Atlas: full plan

Version 3, 2026-10-29. Base: `main` at `15bb5a6`. Revises version 2 (2026-10-27) after Phases
1 and 2 were merged; the decisions in section 7 are settled.

We don't build the concept from zero. We take the patterns that work on Booking.com,
sahibinden, Zillow and Bayut, map each to a layer or feature we already have or can add, and
build every phase on free tiers only. The budget is $0.

Booking.com was examined live. sahibinden blocked automated access with a human check, so its
features come from its own published material and coverage. Zillow and Bayut come from public
sources (listed at the end).

## What changed from version 2

The owner revised the plan on 2026-10-29, after running v1 from `main`:

- **A closed platform, not a public portal.** Only staff and invited or approved agents and
  members have accounts, and there is no open sign-up. Outside visitors see only a landing page
  with sign-in and an access request (section 4). Search engines don't index it.
- **New names.** The platform is **أطلس دمشق العقاري / Damascus Property Atlas** (short: أطلس /
  Atlas). The members' app (`apps/portal`) carries that name; the back office (`apps/web`) is
  **أطلس — لوحة الإدارة / Atlas Console** (section 4).
- **New roles.** Six roles with clear separation of duties: system administrator, data
  supervisor, data editor, observer, approved agent and member (section 4).
- **No satellite.** The EOX satellite layer and the hybrid view are removed. The Douma drone
  imagery stays where it exists. The team traces parcels on the street map with buildings, the
  drone imagery where available and GPS corners captured on a phone.
- **No population layer.** The WorldPop density layer is removed.

This also settles three of the five open points in the brief draft
(`docs/research/project-brief-update.md`, section 4): the platform is for members (1), Esri
World Imagery is dropped (4), and the EOX non-commercial licence no longer applies (5). R2 (2)
stays as planned, and offline editing (3) moves to Phase 4.

## 1. What the leading sites do (the patterns we take)

### Booking.com map view

- Three panes side by side: filters, result list, map.
- A pin for each result; with dates chosen, the pins show prices. A clicked pin opens a mini
  card (name, stars, rating, location score, favourite heart) and changes colour.
- "Search on map" box, landmark icons, zoom and scale.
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

From public Zillow feature guides.

### Bayut (UAE, Arabic)

- Map view filtered by purpose (buy/rent), price, type and bedrooms.
- Built around location: distance to schools, workplaces, metro, parks.
- Arabic and English, phone-first.

From Bayut's map-view announcement and blog.

## 2. Layers and features: what v1 has and where the rest is done

| Layer / feature                     | v1 on `main` (2026-10-29)                     | Plan (where)                                          | $0 source                                           |
| ----------------------------------- | --------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------- |
| Street basemap                      | Done, self-hosted OSM                         | Done                                                  | OSM (ODbL), our static files                        |
| Satellite / hybrid                  | EOX 2025 and a hybrid view                    | **Removed** (Phase 3)                                 | None                                                |
| Sharp aerial (cm-level)             | Douma drone set (Dec 2025, 2.9 cm)            | Keep; add council sets when they are uploaded to OAM  | OpenAerialMap (CC BY)                               |
| Buildings (2D / 3D)                 | Done: 595k footprints, 3D toggle              | Phase 3: pick a building as the listing's unit        | OSM + Microsoft/Overture (ODbL)                     |
| Terrain, contours, land cover       | Done                                          | Phase 4: slope on land plots                          | Tilezen terrain, ESA WorldCover                     |
| Admin areas, neighbourhoods         | Done: 2 / 10 / 37 / 100 areas; area filter    | Phase 5: price units                                  | OCHA COD-AB                                         |
| Landmarks and places                | Done: OSM POIs, 5,477 names, 1,399 businesses | Phase 4: landmark filter, nearby list (API and app)   | OSM, GeoNames, Overture                             |
| Place search                        | Done: 15,501 places, AR/EN                    | Done                                                  | Our index                                           |
| Listing pins, clusters, price pills | Done (members' app, sample data)              | Phase 3: on the API                                   | Our data, MapLibre clustering                       |
| List ↔ map sync, opened-pin colour  | Done                                          | Done                                                  | Code only                                           |
| Filters with counts                 | Done (API and app)                            | Phase 3: app on the API                               | Neon queries, cached at the edge                    |
| Draw a search area                  | API only                                      | Phase 4: in the app (Terra Draw)                      | Code only                                           |
| Distance from a point               | API only                                      | Phase 4: in the app                                   | PostGIS on Neon                                     |
| Smart free-text search              | API only (Workers AI)                         | Phase 3: the app's search box uses it                 | Workers AI free allowance (10,000 neurons/day)      |
| Parcels (land plots)                | Editor, owners, shares of 2400 (sample data)  | Phase 3: on the API, GPS corners on a phone           | Our team, street map, buildings, drone where it has |
| Zoning plan overlay                 | No (no plans obtained)                        | When a municipality shares georeferenced plans        | Municipal plans (if shared)                         |
| Price per m² index                  | No                                            | Phase 5: by neighbourhood, monthly                    | Our listings, aggregated in Neon                    |
| Population density                  | WorldPop 100 m layer                          | **Removed** (Phase 3)                                 | None                                                |
| Commute time                        | No                                            | Phase 6: no free routing service (we can't self-host) | Not $0 yet                                          |
| Favourites, saved searches, alerts  | API only                                      | Phase 4                                               | Neon Auth, Web Push                                 |
| Your own layers, measure, print     | Done                                          | The back office keeps them                            | Done                                                |

Our edge: none of the big sites offers buildings, terrain, land cover, sharp drone imagery or
a user's own layers. Those are exactly what land deals need.

## 3. The $0 stack: what's free, the limits, how we stay inside them

| Need                 | Free service                        | Free limit (checked 2026-10-27)                                                                            | How we fit                                                                                                                                                                                                                             |
| -------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosting both apps    | Cloudflare Workers Free             | 100,000 dynamic requests/day; static files free and unlimited; 20,000 files per version (v1 build: 11,489) | One Worker serves the members' app at `/` and the back office at `/admin`, sharing one copy of the basemap files. API answers are cached (see [the API contract](api/realestate.md#request-budget-workers-free-100000-requests-a-day)) |
| Database             | Neon Free + PostGIS                 | 1 GB per project (from 2026-10-02), 100 compute-hours/month, scales to zero, 10 branches, 100 projects     | Enough for tens of thousands of parcels and listings. Dev and preview work on branches                                                                                                                                                 |
| Sign-in              | Neon Auth                           | 60,000 monthly users; email, Google, magic link, one-time code                                             | Only invited or approved people get access (section 4). To check: whether open sign-up can be switched off in Neon Auth, whether staff can have a second factor, and whether its sign-in emails stay free                              |
| Photos and documents | Cloudflare R2 + Neon object storage | R2: 10 GB, 1M writes and 10M reads/month, no transfer fees. Neon: 5 GB per project                         | Photos shrunk in the browser to about 200 KB WebP, so about 50,000 photos in R2. ID images go to a private bucket, encrypted. To check: whether enabling R2 needs a payment method on file                                             |
| Smart search         | Workers AI                          | 10,000 neurons/day                                                                                         | Arabic text to filters; falls back to normal search when the day's allowance runs out                                                                                                                                                  |
| Alerts               | Web Push + in-app                   | Free                                                                                                       | Sending email isn't available on Workers Free, so alerts use browser push and an in-app inbox                                                                                                                                          |
| Imagery              | OpenAerialMap                       | CC BY                                                                                                      | Drone sets from local councils only; no satellite layer                                                                                                                                                                                |
| Visitor stats        | Cloudflare Web Analytics            | Free                                                                                                       | No cookies                                                                                                                                                                                                                             |
| Checks (CI)          | GitHub Actions                      | GitHub's free minutes                                                                                      | Already running                                                                                                                                                                                                                        |
| Address              | workers.dev subdomain               | Free                                                                                                       | Preview already there; a custom domain isn't $0                                                                                                                                                                                        |
| Writing code         | DeepSeek chat + Claude Code         | $0 as long as no paid API is used                                                                          | As today                                                                                                                                                                                                                               |

Not free, so postponed or replaced: SMS/WhatsApp codes and alerts (replaced by Google/email
sign-in and Web Push), sending email on Workers Free (replaced by push), commute-time routing,
a custom domain, a lawyer's review, and Workers Paid ($5/month) once traffic passes 100,000
dynamic requests a day. All of these move to Phase 6, when money exists.

## 4. Names, access and roles

### Names

| Part                           | Arabic              | English                 |
| ------------------------------ | ------------------- | ----------------------- |
| The platform                   | أطلس دمشق العقاري   | Damascus Property Atlas |
| Short name (icons, page title) | أطلس                | Atlas                   |
| Members' app (`apps/portal`)   | أطلس دمشق العقاري   | Damascus Property Atlas |
| Back office (`apps/web`)       | أطلس — لوحة الإدارة | Atlas Console           |

"Atlas" says what the platform is (a curated set of maps and records) without claiming to be
an official land registry. Every parcel stays marked as approximate unless registry data
replaces it.

### Who gets an account

There is no open sign-up. A person gets access in one of two ways:

1. **Invitation.** The system administrator invites staff (any role). A data supervisor
   invites agents and members. An invitation is for one email address and one role, works
   once and expires after 7 days.
2. **Access request.** The landing page has a short form: name, phone, email, agent or member,
   and the reason; an agent adds the agency and licence. A data supervisor approves it (the
   role is set then) or rejects it with a reason.

Signing in with Neon Auth only proves who someone is. Access comes from the platform's own
user record: an account without an approved, active record gets no data (`not_approved`).
The administrator can suspend or close any account, and every change of role or status is
written to the history.

The only public page is the landing page: the name, one paragraph on what the platform is,
**Sign in** and **Request access**. Everything else, listings and the map included, needs an
approved account. Pages carry `noindex`, and API answers are cached per role, never shared
with outside visitors.

### Roles

| Code         | Arabic        | English              | Who                                          | Can                                                                                                                                                          |
| ------------ | ------------- | -------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `admin`      | مدير النظام   | System administrator | One or two people who run the platform       | Everything: users, invitations, roles and suspensions, settings, the code lists, the exchange rate, every record and every log                               |
| `supervisor` | مشرف البيانات | Data supervisor      | Senior staff who check the data              | Review queue: publish, return with a note, retire; approve access requests and ID checks; invite agents and members; see owner names (with a reason, logged) |
| `editor`     | محرر بيانات   | Data editor          | The data and field team                      | Create and change parcels, rights, units, listings and projects as drafts; GPS corners in the field; send to review. Cannot publish or see owner names       |
| `observer`   | مُطّلع        | Observer             | Management or a partner who follows the work | Read everything staff can read, and the dashboards. Cannot change anything or see owner names                                                                |
| `agent`      | وكيل معتمد    | Approved agent       | A broker checked by a supervisor             | Own listings and projects (always reviewed before they appear), own inquiries, the agency profile; browse like a member                                      |
| `member`     | عضو           | Member               | An approved client                           | Browse listings and the map, reveal a contact, send inquiries, favourites and saved searches; owner names only after an ID check (20 parcels a day, logged)  |

Rules that keep the roles apart: nobody publishes their own work (a supervisor's own record
needs another supervisor or the administrator), the observer role never writes, and owner
names are never shown to editors, observers or agents.

The codes replace v1's `admin`, `reviewer`, `data_entry`, `agent` and `client` (`reviewer` →
`supervisor`, `data_entry` → `editor`, `client` → `member`, `observer` is new). Nothing is live
yet, so the rename is a contract change, not a data migration.

## 5. Phases, status and where each is done

| #   | Phase                                 | Status            | Where                              |
| --- | ------------------------------------- | ----------------- | ---------------------------------- |
| 0   | GIS base                              | Done              | `main` `27ec65a`                   |
| 1   | Shared contract                       | Done              | Pull requests #7, #9, #8           |
| 2   | Five tracks (A–E), first versions     | Done, merged      | Pull request #10, `main` `12cec95` |
| 3   | v3 changes, wiring, closed pilot      | Next              | One branch per step, small PRs     |
| 4   | Members' features, trust, field work  | After 3           | Tracks B, C, D                     |
| 5   | Price index, projects, insight        | After 4           | Tracks B, D                        |
| 6   | Going commercial (the non-free items) | When money exists | All tracks                         |

### Phase 0: GIS base (done)

Self-hosted basemap with buildings, terrain, land cover, admin areas, place names and
businesses; place search; drawing, measuring, import, print and identify tools; phone layout;
dark theme. `main` `27ec65a`, handoff records 17–23.

### Phase 1: Shared contract (done)

Zod schemas, code lists, migration 002 (file only), the API route list and sample data, in
`main` through pull requests #7, #9 (uploads, media routes) and #8 (a listing may offer
shares of a parcel). Handoff records 24, 29 and 31.

### Phase 2: Independent tracks (done as first versions)

Merged through `release/platform-v1` (pull request #10, records 25–35). Both apps still run
on sample data in the browser.

- **A. Research:** catalog v2 mapped to LADM, LBCS and RESO, market study, wireframes, brief
  draft. Open: a specialist check of the Arabic legal terms; council talks about drone sets.
- **B. API:** every contract route with role checks, search with counts, map box, drawn area
  and distance, smart search, R2 uploads, review workflow, history, edge cache, daily job.
  Open: `shares_offered`, a few missing `GET` routes, no landmark or nearby-places route.
  Never run on Neon.
- **C. Back office:** parcel editor (draw, reshape, area, overlap warning), owners and shares
  of 2400, listing editor (SYP/USD, photos), review queue with history, pages by role.
  Deferred: snapping, slope, a building as the unit, GPS mode, bulk import, admin screens.
- **D. Members' app:** three panes with counts, phone layout with a map toggle, price pills,
  clusters, list ↔ map hover, listing page, Arabic first and English. Deferred: drawn area,
  distance and landmark filters, smart search in the box, nearby places, instalments,
  favourites.
- **E. Basemap:** hybrid view, Douma drone imagery, WorldPop layer (the hybrid view and
  WorldPop are removed in Phase 3).

### Phase 3: v3 changes, wiring, closed pilot

Each step is its own branch from `main` and a small pull request with tests, typecheck, build
and E2E. Steps 1–3 come first because the others build on them.

1. **Contract change** (`packages/shared`, `docs/api/realestate.md`, migration `003`): the six
   roles, user status (invited, pending, active, suspended, closed), invitations and access
   requests (tables, schemas, routes), the access level `member` in place of `public` and
   `signed_in`, history rows for role and status changes, the missing `GET` routes, and the
   parcel source "traced by the team on the map".
2. **Remove satellite and population** (`scripts/basemap`, `apps/web`, `apps/portal`): the
   EOX layer, the hybrid style and its picker, the WorldPop layer and its files, their
   strings, credits and tests. Keep the drone overlay. Check the file count and E2E.
3. **Names** (both apps' translation files, page titles, icons): the names in section 4, and
   `noindex` on every page.
4. **API** (`apps/api`): the approval gate (`not_approved`), invitations and access requests,
   the six roles, `shares_offered`; database tests on a local PostGIS.
5. **Back office** (`apps/web`): users, invitations and access requests; role and suspension
   with history; GPS corners in phone mode (tracing without satellite needs them); switch from
   sample data to the API.
6. **Members' app** (`apps/portal`): the landing page with sign-in and the access request; every
   other route behind an approved account; switch from sample data to the API; smart search in
   the search box.
7. **One Worker** for `/` (landing page and members' app) and `/admin` (back office), Neon Auth,
   R2 for photos. Today's GIS workspace at `/` moves under `/admin` for staff.
8. **Closed pilot**: a Neon branch with migrations 001–003, a pilot area entered by the team,
   a handful of invited agents and members, checked on a real iPhone in Arabic and English.

Done when the owner says yes to each pull request. Applying migrations to Neon, creating the
R2 buckets and deploying are separate yeses.

### Phase 4: Members' features, trust, field work (after phase 3)

- Favourites, saved searches with Web Push alerts and an in-app inbox.
- ID verification by supervisors; owner names after it, logged and rate-limited.
- Agent badges, report-a-listing, moderation, duplicate and fraud checks.
- In the app: drawn-area search, distance and landmark filters, nearby places, instalments.
- In the back office: snapping, slope, a building as the unit, bulk import.
- Offline editing with sync for field teams: decide, then build if needed.

### Phase 5: Price index, projects, insight (after phase 4)

- A Sahibindex-style monthly price per m², for sale and rent, by neighbourhood and
  sub-district, with a map layer and trend charts (once there are enough listings).
- Project module: phases, units, availability, progress photos, instalment plans.
- Team dashboards and exports for the observer and supervisors.

### Phase 6: Going commercial (when money exists)

- Workers Paid when traffic needs it, a custom domain, and a satellite or sub-metre imagery
  licence if the team wants imagery back.
- Email and SMS/WhatsApp alerts, commute-time search, lawyer review, paid packages (check
  payment options from Syria).

## 6. Rules that keep the work apart

- Each step edits only its own folders; it asks instead of editing another step's files.
- Steps branch from `main` and may pull `main` in, but never another open branch.
- The contract changes only through a small contract pull request to `main`.
- Dependencies go in your own app's `package.json`; lockfile and `HANDOFF.md` conflicts are
  settled when merging.
- Every push adds its own handoff record.
- No paid service, no self-hosting: anything outside the $0 stack waits for Phase 6.

## 7. Decisions

| Topic          | Decision                                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------- |
| Budget         | $0 for every development phase; free tiers only (Cloudflare, Neon, open data).                                 |
| Audience       | Closed: staff, plus agents and members by invitation or approved request. No open sign-up, no public listings. |
| Names          | أطلس دمشق العقاري / Damascus Property Atlas; back office أطلس — لوحة الإدارة / Atlas Console.                  |
| Roles          | System administrator, data supervisor, data editor, observer, approved agent, member (section 4).              |
| Imagery        | No satellite or hybrid view; drone sets from OpenAerialMap where they exist.                                   |
| Population     | No population layer.                                                                                           |
| Parcel data    | The team traces parcels, marked approximate; official data replaces it if a partner provides it.               |
| Model          | Free now, paid later.                                                                                          |
| Who publishes  | Editors and approved agents prepare; supervisors review and publish. Nobody publishes their own work.          |
| Area           | Damascus and Rif Dimashq.                                                                                      |
| Ownership      | Members see the legal class; owner names only for ID-checked members, every view logged.                       |
| Categories     | Land and agricultural, residential, commercial, projects and investment.                                       |
| Contact        | A logged inquiry plus phone/WhatsApp revealed on tap, for approved accounts.                                   |
| Apps           | Two front ends, one API; one Worker serves both.                                                               |
| Prices         | SYP and USD.                                                                                                   |
| Work structure | Small steps from `main`, each through its own pull request.                                                    |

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
