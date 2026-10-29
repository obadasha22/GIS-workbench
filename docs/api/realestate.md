# Real-estate API contract (v1)

The routes the API track (B) implements and the back office (C) and portal (D) call. Schema
names refer to exports of `@damascus/shared` (`packages/shared/src/realestate/`); the tables
are in `apps/api/migrations/002_realestate.sql`. Until the API exists, C and D build against
the sample data in `packages/shared/fixtures/`. The contract changes only through a small
contract pull request to `main`.

## Conventions

- Base path `/api/v1`. JSON in and out, UTF-8. Bodies are limited to 128 KB, uploads to the
  limits in `MEDIA_MAX_BYTES` and `ID_IMAGE_MAX_BYTES` (see "Uploads").
- Sign-in: Neon Auth. Signed-in requests send `Authorization: Bearer <JWT>`, verified as the map
  API does (`apps/api/src/auth.ts`). The user's role comes from `realestate.users`, created
  with role `client` on the first signed-in request.
- Access levels (`AccessLevel`, checked with `hasAccess`): `public`, `signed_in`, `verified`
  (approved ID check; staff pass too), `agent`, `data_entry`, `reviewer`, `admin`. Roles rank
  client < agent < data_entry < reviewer < admin. Agents reach only records they authored;
  data entry and above reach all.
- Ids are UUIDs made on the device. Writes are `PUT /<things>/:id` with the full input and the
  `version` last read: `0` creates, a stale version returns `409 conflict`. `DELETE` is a soft
  delete (`deleted_at`).
- Inputs are strict: unknown fields are rejected. Optional fields may be left out and come back
  as `null`.
- Timestamps are UTC ISO strings ending in `Z`; dates are `YYYY-MM-DD`. Money is
  `{ amount, currency }` in whole units of `SYP` or `USD`.
- Errors are `{ "error": code }` with a code from `API_ERRORS`. Database errors are never
  returned or logged (as in the map API). The triggers raise `outside_region`,
  `parcel_overlap` and `shares_exceeded`; the API maps them to those codes.
- Catalog codes (subtype, land use, zoning, amenities, title document, state body) are
  checked against `catalogSeed`; a subtype must belong to its category (`unknown_code`).
- Public responses never include owner names, party records, staff notes, the contact phone
  or staff-only media.
- Public media are served from `MEDIA_BASE_URL` + `key` (see "Request budget"), not through
  the Worker.

## Public routes

`Cache-Control: public, max-age=60` (listing and project pages `max-age=300`). No cookies and
no `Authorization` header, so equal URLs give equal answers.

| Method | Path                    | Request                                         | Response                                                          |
| ------ | ----------------------- | ----------------------------------------------- | ----------------------------------------------------------------- |
| GET    | `/listings/search`      | `listingSearchQuerySchema` in URL form          | `listingSearchResultSchema`                                       |
| GET    | `/listings/pins`        | `listingSearchQuerySchema` (sort, page ignored) | `listingPinsSchema` (up to `PINS_LIMIT`)                          |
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

## Signed-in routes (`signed_in`)

`Cache-Control: private, no-store` on these and every route below.

| Method | Path                        | Request                     | Response                                                                         |
| ------ | --------------------------- | --------------------------- | -------------------------------------------------------------------------------- |
| GET    | `/me`                       | none                        | `userSchema`                                                                     |
| PUT    | `/me`                       | `profileInputSchema`        | `userSchema`                                                                     |
| GET    | `/me/favourites`            | none                        | `{ favourites: favouriteSchema[] }`                                              |
| PUT    | `/me/favourites/:listingId` | none                        | `favouriteSchema`                                                                |
| DELETE | `/me/favourites/:listingId` | none                        | 204                                                                              |
| GET    | `/me/saved-searches`        | none                        | `{ savedSearches: savedSearchSchema[] }` (≤ 20)                                  |
| PUT    | `/me/saved-searches/:id`    | `savedSearchInputSchema`    | `savedSearchSchema`                                                              |
| DELETE | `/me/saved-searches/:id`    | none                        | 204                                                                              |
| GET    | `/me/notifications`         | none                        | `{ notifications: notificationSchema[] (≤ 50) }`                                 |
| POST   | `/me/notifications/read`    | `notificationsReadSchema`   | 204                                                                              |
| GET    | `/me/inquiries`             | none                        | `{ inquiries: inquirySchema[] }`                                                 |
| POST   | `/inquiries`                | `inquiryInputSchema`        | `inquirySchema`; `RATE_LIMITS.inquiries`                                         |
| POST   | `/listings/:id/contact`     | none                        | `contactRevealSchema`; logged in `contact_reveals`, `RATE_LIMITS.contactReveals` |
| POST   | `/uploads/id`               | part `file` (multipart)     | `uploadResultSchema`, key under `id/` in the private bucket                      |
| POST   | `/me/id-verification`       | `idVerificationInputSchema` | `idVerificationSchema`; one pending check at a time                              |
| GET    | `/me/id-verification`       | none                        | `idVerificationSchema` or `null`                                                 |

Contact: an inquiry is logged and notifies the author (`inquiry_received`). The phone and
WhatsApp flag are revealed on tap, signed in, and every reveal is logged.

## Owner names (`verified`)

| Method | Path                  | Request                   | Response             |
| ------ | --------------------- | ------------------------- | -------------------- |
| POST   | `/parcels/:id/owners` | `ownerNamesRequestSchema` | `parcelOwnersSchema` |

Only for a published parcel. Every call writes an `owner_name_views` row (viewer, parcel,
parties shown, reason) before answering; the log is append-only. At most
`RATE_LIMITS.ownerNameParcels` different parcels per user and day (`rate_limited`). Current
rights only (not deleted, not ended).

## Back office (`/manage`)

| Method | Path                                        | Access     | Request                               | Response                                                                          |
| ------ | ------------------------------------------- | ---------- | ------------------------------------- | --------------------------------------------------------------------------------- |
| GET    | `/manage/listings?status=&page=`            | agent      | none                                  | `pageOf(listingSchema)`; agents see their own                                     |
| GET    | `/manage/listings/:id`                      | agent      | none                                  | `listingSchema` + `{ media: mediaSchema[] }`                                      |
| PUT    | `/manage/listings/:id`                      | agent      | `listingInputSchema`                  | `listingSchema`                                                                   |
| POST   | `/manage/listings/:id/status`               | agent      | `listingStatusChangeSchema`           | `listingSchema`; `LISTING_TRANSITIONS`                                            |
| GET    | `/manage/listings/:id/inquiries`            | agent      | none                                  | `{ inquiries: inquirySchema[] }`                                                  |
| PUT    | `/manage/inquiries/:id`                     | agent      | `inquiryUpdateSchema`                 | `inquirySchema`                                                                   |
| POST   | `/manage/media`                             | agent      | file + `mediaInputSchema` (multipart) | `mediaSchema`                                                                     |
| PUT    | `/manage/media/:id`                         | agent      | `mediaUpdateSchema`                   | `mediaSchema`                                                                     |
| DELETE | `/manage/media/:id`                         | agent      | none                                  | 204                                                                               |
| GET    | `/manage/media/:id/file`                    | agent      | none                                  | the file of a staff-only item, from the private bucket                            |
| GET    | `/manage/units?buildingSourceId=`           | agent      | none                                  | `{ units: buildingUnitSchema[] }`                                                 |
| PUT    | `/manage/units/:id`                         | agent      | `buildingUnitInputSchema`             | `buildingUnitSchema`                                                              |
| PUT    | `/manage/projects/:id`                      | agent      | `projectInputSchema`                  | `projectSchema`                                                                   |
| PUT    | `/manage/projects/:id/units/:unitId`        | agent      | `projectUnitInputSchema`              | `projectUnitSchema`                                                               |
| DELETE | `/manage/projects/:id/units/:unitId`        | agent      | none                                  | 204                                                                               |
| GET    | `/manage/parcels?bbox=&status=`             | data_entry | none                                  | `{ parcels: parcelSchema[] (≤ 1000), truncated }`                                 |
| GET    | `/manage/parcels/:id`                       | data_entry | none                                  | `parcelSchema`                                                                    |
| PUT    | `/manage/parcels/:id`                       | data_entry | `parcelInputSchema`                   | `parcelSchema`; `outside_region`, `parcel_overlap`                                |
| POST   | `/manage/parcels/:id/status`                | data_entry | `parcelStatusChangeSchema`            | `parcelSchema`; `PARCEL_TRANSITIONS`                                              |
| GET    | `/manage/parcels/:id/rights`                | data_entry | none                                  | `{ rights: rightSchema[], parties: partySchema[] }`                               |
| PUT    | `/manage/rights/:id`                        | data_entry | `rightInputSchema`                    | `rightSchema`; `shares_exceeded`                                                  |
| DELETE | `/manage/rights/:id`                        | data_entry | none                                  | 204                                                                               |
| GET    | `/manage/parties?q=`                        | data_entry | none                                  | `{ parties: partySchema[] (≤ 50) }`                                               |
| PUT    | `/manage/parties/:id`                       | data_entry | `partyInputSchema`                    | `partySchema`                                                                     |
| GET    | `/manage/history/:entityType/:id`           | data_entry | none                                  | `historySchema`                                                                   |
| GET    | `/manage/review`                            | reviewer   | none                                  | `{ listings: listingSchema[], parcels: parcelSchema[] }`, in review, oldest first |
| GET    | `/manage/id-verifications?status=`          | reviewer   | none                                  | `pageOf(idVerificationSchema)`                                                    |
| GET    | `/manage/id-verifications/:id/documents/:n` | reviewer   | none                                  | the image, from the private bucket                                                |
| POST   | `/manage/id-verifications/:id/decision`     | reviewer   | `idVerificationDecisionSchema`        | `idVerificationSchema`; never one's own                                           |
| GET    | `/manage/users?role=&q=`                    | admin      | none                                  | `pageOf(userSchema)`                                                              |
| PUT    | `/manage/users/:id/role`                    | admin      | `roleChangeSchema`                    | `userSchema`                                                                      |
| PUT    | `/manage/agencies/:id`                      | admin      | `agencyInputSchema`                   | `agencySchema`                                                                    |
| GET    | `/manage/owner-views?parcelId=&viewerId=`   | admin      | none                                  | `pageOf(ownerNameViewSchema)`                                                     |
| PUT    | `/manage/fx-rates/:day`                     | admin      | `fxRateInputSchema`                   | `fxRateSchema`; refreshes `price_usd`                                             |

Back-office rules:

- Every write stores a `history` row (full snapshot, version, actor); every status change
  stores a `status_events` row with its note. Both are append-only.
- When an agent edits the content of an `active` or `under_offer` listing, it goes back to
  `in_review`. Reviewers and admins edit without that.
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
- Media reach: a listing's media belong to its author and data entry and up, a project's to
  its creator and data entry and up, a parcel's to data entry and up. When an agent adds or
  deletes a public item of an `active` or `under_offer` listing, the listing goes back to
  `in_review`, as with a content edit; a closed listing's media cannot change
  (`invalid_transition`).
- `PUT /manage/media/:id` changes only the caption and the gallery position (`0` is the cover)
  of a stored item, with the `version` last read; it never creates one. Changing a public
  item follows the same rules as adding one.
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
2. **Pins once per filter change.** The portal asks for `/listings/pins` without `bbox` and
   filters, clusters and fits the map locally; it asks again only when the filters change, or
   with `bbox` when the answer was `truncated`. Panning makes no request.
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
