# Real-estate API contract (v1)

The routes the API track (B) implements and the back office (C) and portal (D) call. Schema
names refer to exports of `@damascus/shared` (`packages/shared/src/realestate/`); the tables
are in `apps/api/migrations/002_realestate.sql`. Until the API exists, C and D build against
the sample data in `packages/shared/fixtures/`. The contract changes only through a small
contract pull request to `main`.

## Plan v4 changes (packet V4-1, migration `004_v4_model.sql`)

Plan v4 (`docs/plans/v4-plan.md`) narrows the platform to curated, mostly public land shown to
invited clients. V4-1 changes the data model; the screens follow in V4-2 to V4-8.

- Listings gain the offer (`offerMethod` direct, auction or tender, with `offerDeadline` and
  `announcementRef` only when not direct; the deadline day falls within validity), `terms`,
  `investmentForm` (catalog list `investment_form`) and `investmentYears` for `investment` and
  `partnership` deals only, `availability` (`AVAILABILITY`), and the owner as clients see it:
  `ownerKind` (`OWNER_KINDS`, required) and `ownerPartyId`. A public owner's party must be of
  the kind in `OWNER_PARTY_KINDS` (`owner_mismatch`, 422); a private owner has no party. A
  draft may leave a public owner unlinked (agents cannot read parties), but publishing it, or
  a supervisor's edit of a published one, needs the party (`owner_required`, 422).
- The deal type `partnership` (تشاركية) joins, and the category no longer decides the deal
  type.
- `listingPublicSchema` adds `owner: { kind, name }`; `name` is the party's name for a public
  owner and always `null` for a private one. `ownerPartyId` is never public.
- Search adds the facets and filters `offerMethod`, `ownerKind` and `availability`, and
  `deadlineBefore` (open offers closing by that day). Cards carry the offer fields; pins add
  `offerMethod`, `ownerKind` and `parcelId` (the outline the map may draw, `null` when the
  location is approximate).
- Parcels may come from `agent_trace` (drawn by a licensed agent).
- `realestate.settings` holds the team's phone and WhatsApp numbers, with history entries of
  type `setting`.
- Removed (they answer 404; the code goes in V4-9): favourites, saved searches,
  notifications, inquiries, ID checks, owner names and their log. Their rows below are kept
  for reference until then.

## Conventions

- Base path `/api/v1`. JSON in and out, UTF-8. Bodies are limited to 128 KB, uploads to the
  limits in `MEDIA_MAX_BYTES` and `ID_IMAGE_MAX_BYTES` (see "Uploads").
- Sign-in: Neon Auth. Signed-in requests send `Authorization: Bearer <JWT>`, verified as the map
  API does (`apps/api/src/auth.ts`). The user's role and status come from `realestate.users`.
  The first signed-in request creates the row as `pending`, with no role and the token's email;
  only an accepted invitation or an approved access request makes it `active` (step 4).
- Status (`USER_STATUSES`): `pending`, `active`, `suspended`, `closed`. A caller who is not
  `active` gets `403 not_approved` on every level except `public` and `account`. The user row is
  read on each request, so a suspension takes effect at once. Suspended and closed users keep
  their records.
- Access levels (`AccessLevel`, checked with `hasAccess`). Every level from `member` up needs
  status `active`. The observer breaks a single ranking, so each level lists its roles
  (`LEVEL_ROLES`):

  | Level              | Passes                                                             |
  | ------------------ | ------------------------------------------------------------------ |
  | `public`           | everyone, signed in or not                                         |
  | `account`          | any signed-in caller with a user row, any status                   |
  | `member`           | every role                                                         |
  | `verified`         | `member` with an approved ID check, `supervisor`, `admin`          |
  | `back_office_read` | `agent` (own records), `observer`, `editor`, `supervisor`, `admin` |
  | `agent`            | `agent` (own records), `editor`, `supervisor`, `admin`             |
  | `staff_read`       | `observer`, `editor`, `supervisor`, `admin`                        |
  | `editor`           | `editor`, `supervisor`, `admin`                                    |
  | `supervisor`       | `supervisor`, `admin`                                              |
  | `admin`            | `admin`                                                            |

  Agents reach only their authorized records. Private owners' identities (parties, rights
  and their restricted history) need `editor` in the back office; they are never exposed to
  members, agents or observers. Public owner-body names may appear in published projections.
  The legacy verified owner-name endpoints below are disabled in v4.

- Ids are UUIDs made on the device. Writes are `PUT /<things>/:id` with the full input and the
  `version` last read: `0` creates, a stale version returns `409 conflict`. `DELETE` is a soft
  delete (`deleted_at`).
- Inputs are strict: unknown fields are rejected. Optional fields may be left out and come back
  as `null`.
- Timestamps are UTC ISO strings ending in `Z`; dates are `YYYY-MM-DD`. Money is
  `{ amount, currency }` in whole units of `SYP` or `USD`.
- Errors are `{ "error": code }` with a code from `API_ERRORS`. Database errors are never
  returned or logged (as in the map API). The triggers raise `outside_region`,
  `parcel_overlap` and `shares_exceeded`; the API maps them to those codes. `not_approved`,
  `self_review` and `invitation_invalid` are explained where they apply.
- Catalog codes (subtype, land use, zoning, amenities, title document, state body) are
  checked against the database catalog; `catalogSeed` bootstraps it and supplies sample data.
  A subtype must belong to its category (`unknown_code`).
- Public responses never include private owner identities, party records, staff notes, the contact phone
  or staff-only media.
- Public media are served from `MEDIA_BASE_URL` + `key` (see "Request budget"), not through
  the Worker.

## Plan v4 changes (packet V4-2, migration `005_catalog.sql`)

- The code lists live in `realestate.catalog_items` (list, code, Arabic and English labels,
  parent, standards, colour, icon, in filters, position, hidden, version), seeded from
  `catalogSeed` (version 4). `catalog-sql.test.ts` checks the migration's rows equal the seed.
- The listing category is any catalog code (`listingCategorySchema` is the code pattern). The
  API checks every code a write names against the table: `unknown_code` for a missing one,
  `hidden_code` for a hidden one the record did not already hold. The API keeps the catalog
  per isolate for `CATALOG_TTL_SECONDS` (60) and drops it after its own catalog writes.
- New categories `industrial`, `tourism` and `mixed_use` with two subtypes each (labels to be
  confirmed by the team); `projects_investment` is hidden. Owner kinds carry their map
  colours.
- `FIXED_CATALOG_LISTS` (deal type, offer method, availability, owner kind, legal class,
  party kind, right type): labels only, no new codes (`403 fixed_list`) and never hidden.
- Both apps start from the compiled seed (`catalogStore`) and replace it with `GET /catalog`
  once signed in; sample mode keeps the seed.
- The smart search still reads the compiled seed for its code lists (V4-4 revisits it).

| Method | Path                          | Access     | Request                                                               | Response                                                                                   |
| ------ | ----------------------------- | ---------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| GET    | `/catalog`                    | member     | none                                                                  | `catalogSchema`, hidden entries `deprecated`; `ETag`, 304 on `If-None-Match`               |
| GET    | `/manage/catalog/:list`       | staff_read | none                                                                  | `catalogListPageSchema` (entries with `usage`)                                             |
| POST   | `/manage/catalog/:list`       | supervisor | `catalogItemCreateSchema`                                             | 201 `catalogItemSchema`; `fixed_list`, `code_taken`, `bad_parent`                          |
| PUT    | `/manage/catalog/:list/:code` | supervisor | `catalogItemUpdateSchema`                                             | `catalogItemSchema`; `conflict`, `fixed_list`, `bad_parent`, `code_in_use` without confirm |
| POST   | `/manage/catalog/:list/order` | supervisor | `catalogOrderSchema` (complete `{ items: [{ code, version }] }` list) | 204; `conflict` if any entry/version is missing or stale; duplicate codes are invalid      |

## Named areas (map plan UX-20, migration `007_named_areas.sql`)

- `realestate.named_areas`: developments (such as Marota City), zones and landmarks the team
  draws in the back office, with Arabic and English names, a kind, a MultiPolygon outline, a
  hidden flag and a version. A trigger refuses an outline outside the Damascus + Rif Dimashq
  union (`422 outside_region`, as for parcels) and keeps a label point inside the outline.
  Every version goes to `realestate.history` as `named_area`. None are seeded.
- The members map draws the visible ones as dashed outlines with a label from about zoom 12,
  under the listing outlines, and lists them first in its place search. Choosing one searches
  its bounding box.
- `GET /named-areas` requires membership and returns `Cache-Control: private, no-store`.
  Area styles and visibility bypass edge/browser caches. The portal shares concurrent reads,
  keeps data in memory for up to five minutes, and refreshes when the map regains focus or
  becomes visible after a dashboard edit. It does not poll in the background.

| Method | Path                      | Access     | Request                                    | Response                                                                                                |
| ------ | ------------------------- | ---------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| GET    | `/named-areas`            | member     | none                                       | `namedAreasSchema`: visible areas, outlines simplified to about 2 m, label point and bounding box       |
| GET    | `/manage/named-areas`     | staff_read | none                                       | `namedAreaListSchema`: every area, hidden ones included, newest edit first                              |
| POST   | `/manage/named-areas`     | editor     | `namedAreaCreateSchema` (client-made `id`) | 201 `namedAreaSchema`; `conflict` for a taken id, `outside_region`                                      |
| PUT    | `/manage/named-areas/:id` | editor     | `namedAreaUpdateSchema` (with `version`)   | `namedAreaSchema`; `conflict` for a stale version, `access_denied` if `hidden` changes below supervisor |

## Client access packages (migration `011_access_packages.sql`)

Plan: `docs/plans/client-access-plan.md`. Contract: `packages/shared/src/realestate/access-package.ts`.

- `realestate.access_packages` holds named packages of `accessRulesSchema` rules: categories,
  types added by name, types removed, deal types, shown team layers, contact and prices. One
  package is the default (a partial unique index); the migration seeds "Everything" as the
  default, so clients keep seeing what they saw. Every version goes to `realestate.history` as
  `access_package`; a deleted package's last version is kept with `deleted: true`.
- `realestate.users` gains `package_id` (null: the default), `access_overrides` (each field
  replaces the package's) and `access_until` (after that day in Damascus, the default applies
  without overrides). `realestate.user_events.access` keeps each change.
- Only role `member` is limited. The rules load with the caller's user row (no extra query) and
  apply in SQL to `/listings/search` (items and facet counts), `/listings/pins`, `/listings/map`,
  `/listings/shapes`, `/listings/:id`, `/projects/:id` (404 when hidden) and
  `/listings/:id/contact` (404 when hidden, 403 `access_denied` without contact access).
  Without price access, prices are `null` everywhere, the price facet is empty, and price filters
  and sorts (also those read from `q`) are dropped. `/map-layers` returns only the allowed layers.
- Edge cache: a limited client's entries are keyed with a hash of their rules, so clients with
  equal rules share entries and no client gets another's. Browsers keep member answers for up to
  five minutes, so a change can take that long to show for a client already browsing.

| Method | Path                                   | Access     | Request                                     | Response                                                                        |
| ------ | -------------------------------------- | ---------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| GET    | `/me/access`                           | member     | none                                        | `myAccessSchema`: `restricted`, the rules (full for staff and agents), `until`  |
| GET    | `/manage/access-packages`              | supervisor | none                                        | `{ packages: accessPackageSchema[] }`, the default first, with assigned clients |
| POST   | `/manage/access-packages`              | supervisor | `accessPackageInputSchema` (`version` 0)    | 201 `accessPackageSchema`; `isDefault` moves the default mark here              |
| PUT    | `/manage/access-packages/:id`          | supervisor | `accessPackageInputSchema` (with `version`) | `accessPackageSchema`; `default_required` when unmarking the default            |
| DELETE | `/manage/access-packages/:id?version=` | supervisor | none                                        | 204; `default_required`, `package_in_use`, `conflict`                           |
| GET    | `/manage/users/:id/client-access`      | supervisor | none                                        | `userAccessSchema` and the user's `version`; `not_a_client` for other roles     |
| PUT    | `/manage/users/:id/client-access`      | supervisor | `userAccessInputSchema` (user `version`)    | the same; `self_review`, `not_a_client`, `not_found` for an unknown package     |

`POST /manage/access-requests/:id/decision` also takes `access` (`packageId`, `overrides`,
`until`) when approving a client; left out, the client follows the default.

## Listing and parcel routes (`member`)

Answers are personalized per member by Client Access Packages; every member read route bypasses
Cloudflare's shared edge cache (`caches.default`) and answers `Cache-Control: private, no-store`
(never `X-Client-Cache-Control` or `Cache-Control: public`).
The only `public` route left is `GET /invitations/:token`, beside the landing page itself.

## Sign-in (`/api/auth/*`, outside `/api/v1`)

The Worker forwards `/api/auth/*` to `NEON_AUTH_URL`, so the session cookie is first-party: Safari
blocks it on Neon's own domain. It forwards only the headers Neon Auth needs and only its
`__Secure-neon-auth*` cookies, strips `Domain` from the cookies it returns, and answers
`Cache-Control: no-store`. Auth request bodies are bounded to 128 KiB (`413 payload_too_large`). Upstream fetches
have a 10-second abort signal; a connection failure or timeout before the upstream response
returns `503 storage_unavailable`, with a constant structured event and no upstream details
or credentials in logs. Auth mutations are never retried automatically. All local errors use
`Cache-Control: no-store`. Without `NEON_AUTH_URL` the answer is `503 setup_required`. The browser
exchanges the session for a 15-minute JWT, kept in memory, and sends it as `Authorization: Bearer`.

| Method | Path                    | Request                                         | Response                                                          |
| ------ | ----------------------- | ----------------------------------------------- | ----------------------------------------------------------------- |
| GET    | `/listings/search`      | `listingSearchQuerySchema` in URL form          | `listingSearchResultSchema`                                       |
| GET    | `/listings/pins`        | `listingSearchQuerySchema` (sort, page ignored) | `listingPinsSchema` (up to `PINS_LIMIT`)                          |
| GET    | `/listings/shapes`      | `listingSearchQuerySchema`, `bbox` required     | `listingShapesSchema` (up to `SHAPES_LIMIT`, simplified outlines) |
| GET    | `/listings/map`         | `listingSearchQuerySchema`                      | `listingMapSchema` (pins as rows, shapes; the limits above)       |
| GET    | `/settings/contact`     | none                                            | `teamContactSchema` (`private, no-store`)                         |
| GET    | `/listings/:id`         | none                                            | `listingPublicSchema`; 404 unless active or under offer           |
| GET    | `/projects/:id`         | none                                            | `projectPublicSchema`; 404 without an active project listing      |
| GET    | `/parcels?bbox=w,s,e,n` | `bboxSchema`                                    | `{ parcels: parcelPublicSchema[] (≤ 500), truncated }`, published |
| GET    | `/parcels/:id`          | none                                            | `parcelPublicSchema`; 404 unless published                        |

Search rules:

- The URL form is written by `listingQueryToParams` and read by `listingQueryFromParams`
  (canonical order, so equal searches share cache entries). An invalid query is `400`.
- Only `active` and `under_offer` listings are searched.
- `q` is free text. The API may turn it into filters with Workers AI (Arabic first) and returns
  them in `interpreted`; when the daily allowance runs out it falls back to text matching on
  `search_folded` (title and description folded with `foldName`). `interpreted` holds only the
  filters read from `q` and used (not `q`, `sort` or the page), or `null`.
- A cadastral reference at the end of `q` (`المزة 9101`, `الزبداني 9105/2`) is read before the
  model: its zone words and number become `cadastralZone` and `parcelNumber` in `interpreted`,
  matched against published parcels only. A match skips the model; no match falls through to
  it. Draft parcels never answer.
- Each facet counts listings matching every filter except its own, so choosing an option never
  hides the others. Rooms use `ROOM_BUCKETS`; price buckets are in the query currency.
- Prices filter and sort on `price_usd` (per month for rent), converted to the query currency
  with the latest `fx_rates` row. Listings with the price on request match no price filter and
  sort last.
- A listing may offer only part of a property: `sharesOffered` of 2400 (أسهم), for sale or
  investment only; `null` is the whole property. `areaM2` stays the whole property's area and
  the price is for the shares, so the card and page show the shares next to the price. The
  price filter applies to the price as listed.
- `bbox` and `polygon` (a drawn area) use PostGIS on `location`; `near` + `radiusM` uses
  `ST_DWithin` on geography and fills `distanceM`. Approximate listings are matched and
  shown at a point rounded to about 300 m, never the exact one.
- `adminArea` matches the listing's area or any area inside it (a sub-district code matches
  its neighbourhoods).
- `parcels?bbox` refuses boxes larger than about 3 km × 3 km (`invalid_input`); the portal
  asks for parcels from zoom 15.

## Signed-in routes

`Cache-Control: private, no-store` on these and every route below. `GET` and `PUT /me` are
`account`, so a pending user can read and edit their profile; the others are `member`.

| Method | Path                        | Access  | Request                     | Response                                                                         |
| ------ | --------------------------- | ------- | --------------------------- | -------------------------------------------------------------------------------- |
| GET    | `/me`                       | account | none                        | `userSchema`                                                                     |
| PUT    | `/me`                       | account | `profileInputSchema`        | `userSchema`                                                                     |
| GET    | `/me/favourites`            | member  | none                        | `{ favourites: favouriteSchema[] }`                                              |
| PUT    | `/me/favourites/:listingId` | member  | none                        | `favouriteSchema`                                                                |
| DELETE | `/me/favourites/:listingId` | member  | none                        | 204                                                                              |
| GET    | `/me/saved-searches`        | member  | none                        | `{ savedSearches: savedSearchSchema[] }` (≤ 20)                                  |
| PUT    | `/me/saved-searches/:id`    | member  | `savedSearchInputSchema`    | `savedSearchSchema`                                                              |
| DELETE | `/me/saved-searches/:id`    | member  | none                        | 204                                                                              |
| GET    | `/me/notifications`         | member  | none                        | `{ notifications: notificationSchema[] (≤ 50) }`                                 |
| POST   | `/me/notifications/read`    | member  | `notificationsReadSchema`   | 204                                                                              |
| GET    | `/me/inquiries`             | member  | none                        | `{ inquiries: inquirySchema[] }`                                                 |
| POST   | `/inquiries`                | member  | `inquiryInputSchema`        | `inquirySchema`; `RATE_LIMITS.inquiries`                                         |
| POST   | `/listings/:id/contact`     | member  | none                        | `contactRevealSchema`; logged in `contact_reveals`, `RATE_LIMITS.contactReveals` |
| POST   | `/uploads/id`               | member  | part `file` (multipart)     | `uploadResultSchema`, key under `id/` in the private bucket                      |
| POST   | `/me/id-verification`       | member  | `idVerificationInputSchema` | `idVerificationSchema`; one pending check at a time                              |
| GET    | `/me/id-verification`       | member  | none                        | `idVerificationSchema` or `null`                                                 |

In v4, inquiries and their notifications are disabled. Phone/WhatsApp contact is revealed
through the signed-in contact route and logged; there is no client messaging feature.

## Legacy owner names (disabled in v4)

The following contract is historical reference for V4-9 cleanup, not an enabled v4 endpoint.

| Method | Path                  | Access   | Request                   | Response             |
| ------ | --------------------- | -------- | ------------------------- | -------------------- |
| POST   | `/parcels/:id/owners` | verified | `ownerNamesRequestSchema` | `parcelOwnersSchema` |

Only for a published parcel. Every call writes an `owner_name_views` row (viewer, parcel,
parties shown, reason) before answering; the log is append-only. At most
`RATE_LIMITS.ownerNameParcels` different parcels per user and day (`rate_limited`). Current
rights only (not deleted, not ended).

## Back office (`/manage`)

| Method | Path                                          | Access           | Request                                | Response                                                                          |
| ------ | --------------------------------------------- | ---------------- | -------------------------------------- | --------------------------------------------------------------------------------- |
| GET    | `/manage/listings?status=&q=&category=&page=` | back_office_read | none                                   | `pageOf(listingRowSchema)`: each listing with its `cover`; agents see their own   |
| GET    | `/manage/listings/:id`                        | back_office_read | none                                   | `listingSchema` + `{ media: mediaSchema[] }`                                      |
| PUT    | `/manage/listings/:id`                        | agent            | `listingInputSchema`                   | `listingSchema`                                                                   |
| POST   | `/manage/listings/:id/status`                 | agent            | `listingStatusChangeSchema`            | `listingSchema`; `LISTING_TRANSITIONS`                                            |
| GET    | `/manage/listings/:id/inquiries`              | agent            | none                                   | `{ inquiries: inquirySchema[] }`                                                  |
| PUT    | `/manage/inquiries/:id`                       | agent            | `inquiryUpdateSchema`                  | `inquirySchema`                                                                   |
| POST   | `/manage/media`                               | agent            | file + `mediaInputSchema` (multipart)  | `mediaSchema`                                                                     |
| PUT    | `/manage/media/:id`                           | agent            | `mediaUpdateSchema`                    | `mediaSchema`                                                                     |
| DELETE | `/manage/media/:id`                           | agent            | none                                   | 204                                                                               |
| GET    | `/manage/media/:id/file`                      | agent            | none                                   | the file of a staff-only item, from the private bucket                            |
| GET    | `/manage/units?buildingSourceId=`             | back_office_read | none                                   | `{ units: buildingUnitSchema[] }`                                                 |
| PUT    | `/manage/units/:id`                           | agent            | `buildingUnitInputSchema`              | `buildingUnitSchema`                                                              |
| PUT    | `/manage/projects/:id`                        | agent            | `projectInputSchema`                   | `projectSchema`                                                                   |
| PUT    | `/manage/projects/:id/units/:unitId`          | agent            | `projectUnitInputSchema`               | `projectUnitSchema`                                                               |
| DELETE | `/manage/projects/:id/units/:unitId`          | agent            | none                                   | 204                                                                               |
| GET    | `/manage/parcels?bbox=&status=`               | staff_read       | none                                   | `{ parcels: parcelSchema[] (≤ 1000), truncated }`                                 |
| GET    | `/manage/parcels/:id`                         | staff_read       | none                                   | `parcelSchema`                                                                    |
| GET    | `/manage/parcels/:id/media`                   | staff_read       | none                                   | `{ media: mediaSchema[] }` in gallery order, staff-only included                  |
| GET    | `/manage/parcels/selectable?bbox=`            | agent            | none                                   | `{ parcels: selectableParcelSchema[] (≤ 1000), truncated }`; see below            |
| POST   | `/manage/parcels`                             | agent            | `agentParcelInputSchema`               | 201 `parcelSchema` (`agent_trace`, draft); `outside_region`, `parcel_overlap`     |
| PUT    | `/manage/parcels/:id`                         | editor           | `parcelInputSchema`                    | `parcelSchema`; `outside_region`, `parcel_overlap`                                |
| POST   | `/manage/parcels/:id/status`                  | editor           | `parcelStatusChangeSchema`             | `parcelSchema`; `PARCEL_TRANSITIONS`                                              |
| GET    | `/manage/parcels/:id/rights`                  | editor           | none                                   | `{ rights: rightSchema[], parties: partySchema[] }`                               |
| PUT    | `/manage/rights/:id`                          | editor           | `rightInputSchema`                     | `rightSchema`; `shares_exceeded`                                                  |
| DELETE | `/manage/rights/:id`                          | editor           | none                                   | 204                                                                               |
| GET    | `/manage/parties?q=`                          | editor           | none                                   | `{ parties: partySchema[] (≤ 50) }`                                               |
| PUT    | `/manage/parties/:id`                         | editor           | `partyInputSchema`                     | `partySchema`                                                                     |
| GET    | `/manage/history/:entityType/:id`             | staff_read       | none                                   | `historySchema`; a party or a right needs `editor`                                |
| GET    | `/manage/review`                              | supervisor       | none                                   | `{ listings: listingSchema[], parcels: parcelSchema[] }`, in review, oldest first |
| GET    | `/manage/id-verifications?status=`            | supervisor       | none                                   | `pageOf(idVerificationSchema)`                                                    |
| GET    | `/manage/id-verifications/:id/documents/:n`   | supervisor       | none                                   | the image, from the private bucket                                                |
| POST   | `/manage/id-verifications/:id/decision`       | supervisor       | `idVerificationDecisionSchema`         | `idVerificationSchema`; never one's own                                           |
| GET    | `/manage/users?role=&q=`                      | admin            | none                                   | `pageOf(userSchema)`                                                              |
| PUT    | `/manage/users/:id/access`                    | admin            | `userAccessChangeSchema`               | `userSchema`                                                                      |
| PUT    | `/manage/agencies/:id`                        | admin            | `agencyInputSchema`                    | `agencySchema`                                                                    |
| GET    | `/manage/owner-views?parcelId=&viewerId=`     | admin            | none                                   | `pageOf(ownerNameViewSchema)`                                                     |
| PUT    | `/manage/fx-rates/:day`                       | admin            | `fxRateInputSchema`                    | `fxRateSchema`; refreshes `price_usd`                                             |
| GET    | `/manage/settings`                            | admin            | none                                   | `{ settings: settingSchema[] }`                                                   |
| PUT    | `/manage/settings/:key`                       | admin            | `settingInputSchema` (version 0 = new) | `settingSchema`; `conflict` on a stale version                                    |

### The agent's land (V4-6)

- `GET /manage/parcels/selectable?bbox=` lists published parcels plus the caller's own
  `agent_trace` outlines in draft or in review: outline, measured area, admin area, legal
  class, status, source, `approximate` and `mine`. No rights, parties or notes.
- `POST /manage/parcels` saves an outline an agent draws. The server forces `source =
agent_trace`, `approximate = true`, `confidence = low` and status `draft`; a taken id is
  `409 conflict`. Rights, parties and parcel status stay `editor`.
- `PUT /manage/listings/:id` from an `agent`: `parcelId` must be a published parcel, the
  agent's own non-retired `agent_trace` outline, or the one the listing already has;
  otherwise `422 parcel_unavailable`.
- `POST /manage/listings/:id/status` to `in_review` from an `agent` needs a `document` media
  item on the listing (the authority to offer it); otherwise `400 authority_missing`.

### Access routes

| Method | Path                                       | Access           | Request                       | Response                                                                                        |
| ------ | ------------------------------------------ | ---------------- | ----------------------------- | ----------------------------------------------------------------------------------------------- |
| GET    | `/invitations/:token`                      | public           | none                          | `invitationPreviewSchema`; `invitation_invalid`                                                 |
| POST   | `/invitations/:token/accept`               | account          | none                          | `userSchema`; any email; `already_member` for an active account                                 |
| POST   | `/access-requests`                         | account          | `accessRequestInputSchema`    | `accessRequestSchema`; pending users only; `RATE_LIMITS.accessRequests`                         |
| GET    | `/me/access-request`                       | account          | none                          | `accessRequestSchema` or `null`                                                                 |
| DELETE | `/me/access-request`                       | account          | none                          | 204 (withdraws a pending request)                                                               |
| GET    | `/manage/invitations?status=&page=`        | supervisor       | none                          | `pageOf(invitationSchema)`; a supervisor sees their own                                         |
| POST   | `/manage/invitations`                      | supervisor       | `invitationInputSchema`       | `invitationCreatedSchema`; `INVITER_ROLES`; `RATE_LIMITS.invitations`                           |
| POST   | `/manage/invitations/:id/renew`            | supervisor       | none                          | `invitationCreatedSchema`; a new token and lifetime; the inviter or the admin                   |
| POST   | `/manage/invitations/:id/revoke`           | supervisor       | none                          | `invitationSchema`; the inviter or the admin                                                    |
| POST   | `/invitations/:id/approve`                 | admin            | `invitationDecisionSchema`    | `invitationSchema`; a second admin opens an admin invitation; never the inviter (`self_review`) |
| POST   | `/invitations/:id/reject`                  | admin            | `invitationDecisionSchema`    | `invitationSchema`; the waiting admin invitation is revoked                                     |
| GET    | `/manage/access-requests?status=&page=`    | supervisor       | none                          | `pageOf(accessRequestSchema)`                                                                   |
| POST   | `/manage/access-requests/:id/decision`     | supervisor       | `accessRequestDecisionSchema` | `accessRequestSchema`; never one's own (`self_review`)                                          |
| GET    | `/contact-reveals?listingId=&state=&page=` | staff_read       | none                          | `contactRevealsPageSchema`; one row per listing and client                                      |
| POST   | `/contact-reveals/follow-up`               | editor           | `contactFollowUpInputSchema`  | 204; marks every tap of the pair, repeating it is harmless                                      |
| GET    | `/dashboard`                               | back_office_read | none                          | `dashboardSchema`; an agent's counts cover only their own listings                              |
| GET    | `/manage/users/:id/events`                 | admin            | none                          | `{ events: userEventSchema[] }`                                                                 |
| GET    | `/manage/agencies`                         | supervisor       | none                          | `{ agencies: agencySchema[] }`                                                                  |
| GET    | `/manage/projects?page=`                   | back_office_read | none                          | `pageOf(projectSchema)`; agents see their own                                                   |
| GET    | `/manage/projects/:id`                     | back_office_read | none                          | `projectSchema` + `{ units: projectUnitSchema[] }`                                              |

Back-office rules:

- Every write stores a `history` row (full snapshot, version, actor); every status change
  stores a `status_events` row with its note. Both are append-only.
- When an agent edits the content of an `active` or `under_offer` listing, it goes back to
  `in_review`. Supervisors and admins edit without that.
- Nobody approves their own record. A listing `in_review` → `active` or a parcel `in_review` →
  `published` by its author is refused with `403 self_review` (`APPROVALS`, `transitionError`);
  other refused changes stay `409 invalid_transition`.
- Whoever sends someone else's record back from `in_review` to `draft` writes a note
  (`invalid_input` without one); an author takes their own back without one.
- `PUT /manage/users/:id/access` changes the role and status (a reason is needed to suspend or
  close) and writes one `access_changed` row in `user_events` with the old and new values. Only
  an agent has an agency or the agent check (`invalid_input`). No admin changes their own
  access (`self_review`), so one admin always remains. It never makes someone an admin
  (`second_admin_required`): only an admin invitation does.
- Accepting an invitation or approving a request sets the role and `active` and writes
  `user_events`; so does every other access decision. Nobody decides their own case: their own
  access, ID check or access request (`self_review`).
- Invitations (migration 012): the admin invites any role, a supervisor only `agent` and
  `member` (`INVITER_ROLES`). The link is the key: whoever opens it and accepts gets the role,
  whatever their email, since emails are not verified on this platform; the email is the
  team's label. Each works once and expires after `INVITATION_DAYS` (7); one live invitation
  per email, none for an email whose account is already active (`already_member`). The token
  is 32 random bytes (base64url), returned once; only its SHA-256 is stored, so a lost link is
  replaced with `renew`, which also revives a lapsed one. No email is sent: the inviter copies
  the link or opens WhatsApp with it. A client invitation may carry the client's access
  package. An admin invitation is `awaiting_approval` until a second, different admin approves
  it (none needed when no other admin is active); an active account accepts only an admin
  invitation, which is how anyone becomes an admin. Other roles work at once.
- Access requests: `/request-access` creates the account and sends the request in one screen,
  so the request carries the account's email (not verified by Neon Auth on this platform: the
  team's approval is the check). After a rejection the person may ask again. One
  request (`agent` needs `agencyName`). One pending request per user. A supervisor
  approves it as `agent` or `member`, or rejects it with a reason.
- Approval sets `published_at` and notifies the author (`listing_approved`); sending back sets
  `draft` with a note (`listing_returned`).
- A parcel may be published only while it does not overlap another parcel that is not retired.
  Shared edges are expected: the back office snaps to neighbours.
- ID approvals last a year (`expires_at`); approving sets the user's `idVerified`.

## Uploads

Both upload routes take `multipart/form-data`. The server makes the object key and reads the
file type from its first bytes, never from the declared type.

- `POST /uploads/id`: one part, `file`, a WebP, JPEG or PNG image of at most
  `ID_IMAGE_MAX_BYTES` (`payload_too_large`). At most `RATE_LIMITS.idUploads` a day
  (`rate_limited`). The returned keys go into `idVerificationInputSchema.documentKeys`.
- `POST /manage/media`: two parts, `file` and `input` (JSON, `mediaInputSchema`). The type
  must suit the kind and the size `MEDIA_MAX_BYTES[kind]`; width and height are read from
  image headers (`null` for PDF and video). At most 100 media per owner. Public media go to
  the public bucket, staff media to the private one.
- A public `photo` may carry a third part, `thumb`: its small copy, of the same type, at most
  `THUMB_LONGEST_SIDE` (480) px across and `THUMB_MAX_BYTES`. It is stored beside the photo at
  `thumbKey(key)` (`…/id-480.webp`) and deleted with it. Lists, cards and the map show it and fall back
  to the photo when it is missing. Public files are stored with `MEDIA_CACHE_CONTROL` (a
  year, immutable), since a key never changes hands.
- Media reach: a listing's media belong to its author and editor and up, a project's to
  its creator and editor and up, a parcel's to editor and up. When an agent adds or
  deletes a public item of an `active` or `under_offer` listing, the listing goes back to
  `in_review`, as with a content edit; a closed listing's media cannot change
  (`invalid_transition`).
- `PUT /manage/media/:id` changes only the caption and the gallery position (`0` is the cover)
  of a stored item, with the `version` last read; it never creates one. Changing a public
  item follows the same rules as adding one.
- `GET /manage/listings`: `q` (up to 100 characters) matches the folded title and description
  (`search_folded`), `category` one listing category. `cover` is the listing's first public
  photo (`mediaSchema`, lowest `position`) or `null`, for the list's thumbnail.
- `GET /manage/media/:id/file` streams a staff-only item to whoever may reach its owner, with
  `private, no-store`. A public item answers `404` there: it is read from `MEDIA_BASE_URL` +
  `key`, which costs no Worker request.
- `GET /manage/id-verifications/:id/documents/:n`: `n` counts from 1, in the order of the
  check's `documentKeys`.

## Scheduled job

One Cron Trigger a day (free plan): expires listings past `validUntil` (actor `system`, which
leaves `updated_by` unchanged), notifies authors seven days before (`listing_expiring`), sends
daily saved-search alerts (`saved_search_match`, in the in-app inbox) and expires ID
approvals.

Web Push is deferred to a later contract change, which would add a subscription table,
`PUT`/`DELETE /me/push-subscriptions` and the VAPID key settings. Until then there is no push
and `instant` alerts go out with the daily run.

## Request budget (Workers Free, 100,000 requests a day)

Every request that reaches the Worker counts, including one answered from the Workers Cache
API: the Cache API saves Neon compute time, not requests. Cloudflare documents the Cache API
for Workers on custom domains, so it may do nothing on the `workers.dev` preview. Static assets
(the apps, the basemap, the catalog compiled into the apps) are free and do not run the Worker.
So the budget is kept by sending fewer requests:

1. **Browser cache.** Public GETs send `Cache-Control: public, max-age=60` (pages 300 s), and
   the canonical URL form means a repeated search is served by the browser. On a custom domain
   the API also keeps a Cache API copy (`s-maxage=300`) to spare Neon.
2. **Pins once per filter change.** The portal asks for `/listings/map` (pins and outlines in
   one answer; V4-9 removes the two old routes) without `bbox`, clusters and fits the map
   locally; it asks again only when the filters change, or with `bbox` after "Search this
   area". Panning makes no request. Its pins are compact rows (`listingPinRowSchema`), about
   half the bytes of objects, as the whole-region answer reaches 1.2 MB at 5,000 pins.
3. **Debounced list.** At most one `/listings/search` per user action, after 400 ms; moving the
   map inside the area already fetched makes no request.
4. **Catalog in the bundle.** Labels come from `catalogSeed`; there is no catalog route.
5. **Media outside the Worker.** Photos must not be served through the Worker (a gallery of
   ten photos would cost ten requests). Public media come from `MEDIA_BASE_URL`: an R2 bucket
   with public access. Its `r2.dev` address is rate-limited and meant for development; a
   subdomain of a domain already on Cloudflare avoids that (owner's decision, open). ID images
   and staff documents stay in a private bucket and go through the Worker, which checks the
   role.
6. **Back office.** Few users; no special caching, `no-store`.
7. **Sign-in check (step 4).** Member routes carry a sign-in check before the cache, so each
   answer is cached per member in the browser (`private`) and in the API's Cache API copy after
   the check.

A portal visit costs about five Worker requests (search, pins, one listing, a contact or
favourite), so 100,000 a day is roughly 20,000 visits. When the daily limit is reached the
Worker's routes fail until midnight UTC; the portal shows a "busy, try again later" state.
Workers Paid ($5 a month) moves to Phase 6, when money exists.

## Notes for the API track

- `apps/api/src/map.ts` applies its editor-only middleware to every path under `/api`; mount
  `/api/v1` so that middleware does not run for it.
- Load `realestate.region` (the union) and `realestate.admin_areas` (governorates, districts,
  sub-districts, OCHA neighbourhoods) from `apps/web/public/data` before any write: an empty
  region refuses every located row.
- `CORS`: the portal and back office are served from the same origin by one Worker; keep the
  `WEB_ORIGINS` allow-list for the preview.

### Category ordering (V4-7)

The order request contains every entry in one list, including hidden entries, in its new
order. Maximum 500 unique codes; each names its read version. The server locks that list’s
rows in UUID order, validates all versions and updates their positions, versions and history
in one statement. A rejected order writes no entries. Staff can read the manager; only a
supervisor or admin can create, edit or reorder. An observer/editor has no write controls.

## Team map & basemap overrides (migration 013 — GP-01 / GP-03 / Admin Foundation)

Caps: `MAX_GROUPS = 200`, `MAX_LAYERS = 500`, `MAX_FEATURES = 25000`, `MAX_FEATURES_PAGE = 2000`,
`MAX_OVERRIDES = 5000`, `MAX_IMPORT_BATCH = 500`. Request body limit is `128 KiB` everywhere except
`POST /manage/map/import` (`2 MiB`). Every write records an append-only snapshot in `gis.history`.

| Method | Path                                                  | Access     | Request                                         | Response                                                                                   |
| ------ | ----------------------------------------------------- | ---------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| GET    | `/manage/map?metaOnly=1`                              | staff_read | none                                            | `mapSchema`: `groups`, `layers`, `overrides`, `features` (empty if `metaOnly=1`), counts   |
| GET    | `/manage/map/layers`                                  | staff_read | none                                            | `layerCatalogSchema`: `groups` + `layers` with `featureCount`, `accessPackageIds`, no geom |
| GET    | `/manage/map/features?layerId=&groupId=&bbox=&q=&...` | staff_read | `bboxSchema`, `sort`, `dir`, `limit`, `cursor`  | `featuresPageSchema`: `{ features, total, nextCursor, truncated }`                         |
| PUT    | `/manage/map/groups/:id`                              | editor     | `layerGroupInputSchema`                         | `layerGroupSchema`; changing `published` requires `supervisor`                             |
| DELETE | `/manage/map/groups/:id?version=&cascade=`            | editor     | none                                            | 204; unlinks layers (or cascades with `cascade=1`); published/locked needs `supervisor`    |
| PUT    | `/manage/map/layers/:id`                              | editor     | `layerInputSchema`                              | `layerSchema`; `published`, `locked`, `approved`/`changes_requested`, `showToClients` need `supervisor` |
| POST   | `/manage/map/layers/:id/duplicate`                    | editor     | `duplicateLayerInputSchema`                     | 201 `{ layer, featuresCopied }`; resets `published`, `locked`, `reviewStatus` to draft     |
| DELETE | `/manage/map/layers/:id?version=`                     | editor     | none                                            | 204; soft-deletes layer + features; published/locked requires `supervisor`                 |
| PUT    | `/manage/map/features/:id`                            | editor     | `featureInputSchema`                            | `featureSchema`; enforces `locked` (`supervisor`), `allowedGeometries`, `strictSchema`     |
| DELETE | `/manage/map/features/:id?version=`                   | editor     | none                                            | 204; published or locked layer requires `supervisor`                                       |
| PATCH  | `/manage/map/features/batch`                          | editor     | `batchFeatureMutationSchema` (≤ 500 `ids`)      | `{ updated, ids }`; atomic CTE + history; `set_published`/published/locked need `supervisor` |
| POST   | `/manage/map/import`                                  | editor     | `batchImportInputSchema` (≤ 2 MiB, ≤ 500 feats) | `{ group?, layersCreated, featuresCreated, totalWorkspaceFeatures }`                       |
| PUT    | `/manage/map/overrides/:id`                           | editor     | `basemapOverrideInputSchema`                    | `basemapOverrideSchema`; changing `published` requires `supervisor`                        |
| DELETE | `/manage/map/overrides/:id?version=`                  | editor     | none                                            | 204; published override requires `supervisor`                                              |
| GET    | `/manage/map/history?entityType=&entityId=&limit=`    | staff_read | none                                            | `{ entries: gisHistoryEntrySchema[] }` ordered newest first                                |
| POST   | `/manage/map/history/:id/restore`                     | editor     | none                                            | `{ entityType, record }`; increments version & appends history; published/locked needs `supervisor` |
| GET    | `/map-layers`                                         | member     | none (`private, no-store`)                      | `publishedLayersSchema`: allowed `groups` + `layers`, MultiPolygon area, opted-in `extraProperties` |
| GET    | `/basemap-overrides`                                  | member     | none (`private, no-store`)                      | `{ overrides: publishedBasemapOverrideSchema[] }`; live published only, never `reason`     |

