# GIS: full plan

Version 4, 2026-11-01. Base: branch `p3/g1-fixes-qg85x2` (Phase 3 to Gate G1, pull request
#12). Replaces version 3 (2026-10-29). Version 3 stays in git history; its roles, closed access
and $0 rule carry over, and section 9 lists what v4 changes.

The design mock-ups this plan builds on are on the design canvas
"GIS redesign: map, filters, categories" (six boards: client map, opportunity page, phone map,
phone filters, agent selects land, category manager). The owner approved them on 2026-11-01.

## 1. What the platform is

**A map of land and real estate that is open for investment, sale or rent, mostly owned by the
state.** The map is the main object, the way listings are on sahibinden. Clients and investors
open the map, filter it and see each opportunity's outline, owner, terms and photos. Then they
call.

- **What it shows:** mainly land and real estate owned by the state: ministries, state bodies,
  municipalities and waqf. It also shows property published by **licensed agents**, who select
  the land on the map themselves.
- **Who fills it:** a **data-entry team** enters and checks every record in the back office.
  Clients see only what the team has reviewed and published (curated, not open posting).
- **Who sees it:** invitation only for now (staff, licensed agents, approved clients). The
  model must allow opening to the public later without a rewrite (section 8).
- **How contact works:** a client calls the team's number, or the agent's number embedded in
  the listing, by phone or WhatsApp. There are no messages, favourites or notifications.
- **Name:** **GIS** for now. The real name comes later, and changing it must be a single
  string in each locale file (`app.name`).

## 2. Categories (international standards, editable by the team)

Every record carries codes from the catalog, and every code maps to an international standard
where one exists: LADM (ISO 19152) for owners and rights, LBCS for land use, RESO for property
types. The team can **add, rename, re-order, colour and hide** entries from the back office
(section 5.3) without a code change.

### 2.1 The axes a client filters by

| Axis                 | Codes (first set)                                                                                       | Who may add codes   |
| -------------------- | ------------------------------------------------------------------------------------------------------- | ------------------- |
| Offer type (`deal`)  | `sale` بيع, `rent` إيجار, `investment` استثمار طويل الأجل, `partnership` تشاركية, `project` مشروع       | Labels only (fixed) |
| Investment form      | e.g. usufruct lease, BOT, PPP contract under Law 5/2016: **to be confirmed by a lawyer** (section 10)   | Team                |
| Offer method         | `direct` عرض مباشر, `auction` مزايدة علنية, `tender` مناقصة                                             | Labels only (fixed) |
| Owner type           | `state` جهة حكومية, `municipality` بلدية, `waqf` وقف, `cooperative` جمعية تعاونية, `private` ملكية خاصة | Labels only (fixed) |
| Owner (state bodies) | ministries and state bodies, e.g. وزارة الزراعة                                                         | Team                |
| Property category    | land, agricultural, residential, commercial, industrial, tourism, mixed                                 | Team                |
| Property subtype     | under each category (plot, farm, apartment, shop, warehouse, hotel…)                                    | Team                |
| Land use and zoning  | LBCS-mapped codes                                                                                       | Team                |
| Legal class          | `mulk`, `amiri`, `matruka_murfaqa`, `matruka_mahmiya`, `khaliya_mubaha`, `waqf`                         | Labels only (fixed) |
| Availability         | `available` متاحة, `under_contract` عقد سارٍ, `legal_review` قيد المراجعة القانونية                     | Labels only (fixed) |
| Area                 | governorate → district → sub-district → neighbourhood (OCHA COD-AB)                                     | Data, not catalog   |
| Size and price       | ranges; price may be "by bid" for auctions and tenders                                                  | —                   |

"Labels only" lists drive behaviour in code (a tender needs a deadline, a private owner's
name is never shown), so the team can rename them but cannot add codes. Every other list is
fully editable.

### 2.2 Rules for codes

- Records store the code; the label comes from the catalog in the interface language.
- A code is never renamed or deleted. It can be **hidden** (no longer offered in forms and
  filters); old records keep showing its label.
- Each entry has: Arabic and English labels, a parent (a subtype names its category), the
  standard mappings, a map colour and an icon where useful, a "show in filters" switch and a
  position.

## 3. Who sees what about the owner

| Owner type                  | What a client sees                   | Map colour       |
| --------------------------- | ------------------------------------ | ---------------- |
| State body or ministry      | The body's name (e.g. وزارة الزراعة) | Green `#1C6B4C`  |
| Municipality                | The municipality's name              | Blue `#2F7FA3`   |
| Waqf                        | The waqf administration              | Purple `#8A5AA8` |
| Cooperative                 | The cooperative's name               | Orange `#C26B2D` |
| Private (person or company) | "ملكية خاصة" only, **never a name**  | Grey `#78827D`   |

Public owners are part of the offer and always shown. Private owners' names stay with the team.
v3's ID check and owner-name views are not needed and are removed (section 9).

## 4. What a client does (the client map)

The mock-ups follow Booking.com's map view, simplified, in green and gold, with rounded corners.

1. **Map first.** The map fills the screen. Opportunities are outlines coloured by owner type,
   with a pin for those without an outline. A small legend explains the colours.
2. **Filters with counts.** Offer type, offer method, owner type, property category, land use,
   area, size, price. Every option shows how many results it would give. On a phone, filters
   open as a full-screen sheet with "show N opportunities on the map".
3. **Result list beside the map** (a bottom sheet on a phone). Hovering a card highlights its
   outline; clicking an outline opens a small card.
4. **Opportunity page:** a photo gallery first (one large photo, four small, "show all
   photos"), then "on the map", land facts, offer terms, nearby places, and a box with the
   deadline (gold) and the contact buttons (call the team, WhatsApp).
5. **Contact:** phone and WhatsApp from the listing (the agent's number) or the team's number
   from settings. Each tap is logged for the team (`contact_reveals`), with no message thread.

## 5. What the team and agents do (the back office)

### 5.1 Data-entry team

Trace or import parcels, link owners (parties and shares of 2400 stay as built), create
listings with photos, drone images and plans, and send them to review. Supervisors publish.
Nobody publishes their own work (unchanged from v3).

### 5.2 Licensed agents: select land on the map

Four steps, as on the "agent selects land" board:

1. **Choose the land:** click a published parcel outline, or draw a new outline if it is not
   there. A new outline is a draft parcel with source `agent_trace`, marked approximate.
2. **Classify and offer:** category, subtype, offer type, method, price or "by bid", deadline.
3. **Photos and contact:** photos (shrunk in the browser to about 200 KB WebP), the agent's
   phone and WhatsApp, and a staff-only document showing the agent's authority to offer it.
4. **Send to review:** a supervisor checks the outline, the authority and the listing, then
   publishes or returns it with a note.

Agents never see owner names or other agents' drafts.

### 5.3 Category manager

One screen (the "manage categories" board): pick a list, see its entries in a table (label,
code, parent, colour, standard mapping, in filters, records using it), and edit one in a side
panel. Admins and supervisors edit; every change is in the history. New codes are checked
for uniqueness; hiding asks for confirmation when records use the code.

## 6. Design system

| Token                        | Value                                                            |
| ---------------------------- | ---------------------------------------------------------------- |
| Header (Damascus green)      | `#12402F`                                                        |
| Action                       | `#1C6B4C`; selected background `#E6F2EC`                         |
| Gold (highlight, deadlines)  | `#E8B53A`; gold text `#7A5B0C` on `#FBEFCB`                      |
| Ink, muted text, lines, page | `#1C2421`, `#5B6661`, `#D8E0DB`, `#F4F6F4`                       |
| Owner colours                | section 3                                                        |
| Radius                       | 8–12 px for cards, inputs and buttons; pills fully rounded       |
| Font                         | Cairo (400–800), self-hosted from the app (no Google Fonts call) |
| Touch targets                | at least 44 px; primary buttons 48 px                            |
| Dark theme                   | the same tokens, darker, defined once in `packages/ui`           |

Both apps take their tokens and base components (button, pill/chip, card, sheet, filter group,
tag, table, side panel) from a shared `packages/ui`. Arabic first and RTL; every string from
the ar/en locale files. The basemap's own style is not part of the redesign.

## 7. The $0 stack (unchanged from v3)

Cloudflare Workers Free (one Worker for `/` and `/admin`), Neon Free with PostGIS, Neon Auth,
Cloudflare R2 for photos (10 GB, about 50,000 photos at 200 KB), Workers AI for the smart
search box, OpenAerialMap drone sets, GitHub Actions. No paid service and no self-hosting.
Version 3's limits table still applies; Web Push is no longer needed.

## 8. Ready for the public later

Nothing in v4 assumes a closed audience except the access gate. To open later: a `public`
access level on the read routes, an edge cache for anonymous answers, `noindex` removed, a
sign-up form, and the Workers Paid plan if traffic passes 100,000 requests a day. That is a
later decision and is not built now.

## 9. What v4 changes from v3

| Area                        | v3                                                | v4                                                                   |
| --------------------------- | ------------------------------------------------- | -------------------------------------------------------------------- |
| Purpose                     | General property portal for Damascus              | State-owned land and real estate for investors, plus licensed agents |
| Name                        | أطلس دمشق العقاري / Damascus Property Atlas       | **GIS** until a name is chosen                                       |
| Offer types                 | sale, rent, investment, project                   | adds `partnership`; adds offer method, deadline, announcement number |
| Availability                | listing status only                               | adds `available`, `under_contract`, `legal_review`                   |
| Owner on the listing        | from the parcel's rights, names after an ID check | owner type on every listing; public names shown, private never       |
| Catalog                     | a code file compiled into the apps                | a database table edited from the back office, served by the API      |
| Agents                      | approved agent creates listings                   | licensed agent selects or draws the land on the map                  |
| Contact                     | inquiry thread plus phone reveal                  | phone and WhatsApp only, logged                                      |
| Favourites, saved searches  | Phase 4                                           | **Removed**                                                          |
| Notifications, Web Push     | Phase 4                                           | **Removed**                                                          |
| ID checks, owner-name views | Phase 4                                           | **Removed**                                                          |
| Report a listing, badges    | Phase 4                                           | **Removed** (the team curates)                                       |
| Price per m² index          | Phase 5                                           | **Removed** (too few listings to mean anything)                      |
| Design                      | per-app CSS                                       | shared `packages/ui`, green and gold, Cairo, rounded                 |
| Role labels                 | approved agent, member                            | licensed agent (وكيل مرخّص), client (عميل); codes unchanged          |

Removed features are **hidden first** (their routes and screens are switched off and their
code stays) and deleted in a later step. Their tables (`favourites`, `saved_searches`,
`notifications`, `id_verifications`, `owner_name_views`, `inquiries`) are dropped only with the
owner's separate approval, after the pilot.

## 10. Phases

| #   | Phase                                       | Status        | Where                                   |
| --- | ------------------------------------------- | ------------- | --------------------------------------- |
| 0–2 | GIS base, contract, five tracks             | Done          | `main`                                  |
| 3   | Wiring and access, to Gate G1               | Close out     | Pull request #12, `p3/g1-fixes-qg85x2`  |
| 4   | v4 data model and catalog in the database   | Next          | `v4/1-model`, `v4/2-catalog`            |
| 5   | Design foundation (`packages/ui`)           | After 4.1     | `v4/3-ui`                               |
| 6   | Client map redesign                         | After 4 and 5 | `v4/4-client-map`, `v4/5-opportunity`   |
| 7   | Back office: agents, categories, photos     | After 6       | `v4/6-agent-land`, `v4/7-categories-ui` |
| 8   | Closed pilot                                | After 7       | `v4/8-pilot`                            |
| 9   | Clean-up, then public access and paid items | After 8       | `v4/9-cleanup`                          |

The step-by-step packets, rules and checks for the implementing AI are in
[plans/v4-plan.md](plans/v4-plan.md).

## 11. Decisions

| Topic        | Decision                                                                                      |
| ------------ | --------------------------------------------------------------------------------------------- |
| Budget       | $0 for every phase; free tiers only (Cloudflare, Neon, open data).                            |
| Main object  | The map. Lists and pages serve it.                                                            |
| Content      | Curated by the data-entry team; agents' listings are reviewed before they appear.             |
| Audience     | Invitation only now; ready for the public later (section 8).                                  |
| Name         | GIS until decided; one string per locale file.                                                |
| Owners shown | State, municipality, waqf and cooperative names shown; private owners never named.            |
| Contact      | Phone and WhatsApp (team or agent), logged. No messages, favourites or notifications.         |
| Categories   | Database table with standard mappings, edited by admins and supervisors; codes never deleted. |
| Design       | Booking-style map view, Damascus green and gold, Cairo, rounded corners, `packages/ui`.       |
| Basemap      | Unchanged (self-hosted OSM, buildings, terrain, drone sets). No satellite.                    |
| Area         | Damascus and Rif Dimashq.                                                                     |
| Prices       | SYP and USD; "by bid" for auctions and tenders.                                               |
| Open         | The legal list of investment forms (section 2.1) needs a lawyer or the state property body.   |

## Sources

- Booking.com map view (examined live, 2026-10-27), sahibinden, Bayut and Zillow: see plan v3.
- Public-private partnership: Syrian Law 5/2016 (World Bank PPP Legal Resource Center; UNEP
  LEAP).
- State property inventory of about 60,000 properties: Enab Baladi, August 2026.
- LADM ISO 19152, LBCS (American Planning Association), RESO Data Dictionary.
