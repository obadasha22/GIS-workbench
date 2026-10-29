# Handoff: 2026-10-29 Track B (API): signed-in and back-office routes

Branch: `track/api` (from `main` `a5e3825`, on top of `7cd9322`). Author/agent: Claude Opus 5.5
(Claude Code) for yousef sabbagh.

## Changes

Four commits, B3 and B4 of Track B in the platform plan (B5 follows). Every write is one SQL
statement (CTEs) whose answer is the written row's JSON, built in the database; back-office
writes store that JSON as the version's `history` snapshot in the same statement
(`withHistory` in `apps/api/src/v1/records.ts`), and status changes add a `status_events` row.
Database refusals map by SQLSTATE only (`stateError`: 23503 → 400, 23505 → 409, 23514 → 400),
never by message.

- `c8b9e9e` (B3): signed-in routes. `src/v1/me.ts`: `PUT /me`, favourites, saved searches
  (at most 20; the 21st is 400), notifications (latest 50, mark read), the caller's ID check
  (`GET`/`POST /me/id-verification`). `src/v1/contact.ts`: `POST /inquiries` (notifies the
  listing's author, `inquiry_received`), `GET /me/inquiries`, the logged contact reveal.
  `src/v1/input.ts`: `readBody`, `caller`, `RATE_WINDOW`. Rate limits (`RATE_LIMITS`) count the
  last 24 hours in the same statement; revealing the same listing again is not counted twice.
  Deleting a favourite or a saved search is a real delete. Something that is not the caller's
  answers 404. ID image keys must sit under `id/<userId>/`. An approval past `expires_at` reads
  as `expired` before the daily job stores it. A new ID check is refused (409) while one is
  pending or an approval is valid. `POST /uploads/id` waits for R2 (B5).
- `01bb46e` (B4a): agent side of `/manage`. `src/v1/manage-listings.ts` (pages of 50, reading
  with every media item, save, status changes by `LISTING_TRANSITIONS`, a listing's inquiries
  and their status) and `src/v1/manage-projects.ts` (building units, projects with their
  parcels, project units with soft delete). Agents reach only what they authored (`ownOnly`)
  and may name only their own agency. Owner decisions: re-approval keeps the first
  `publishedAt`; returning someone else's listing to draft needs a note, sent in
  `listing_returned` (first 200 characters); `closed` is not editable (409
  `invalid_transition`); an agent sees every building unit and edits the ones they created;
  `answered` notifies `inquiry_answered` once. An agent's edit of an `active` or `under_offer`
  listing sends it back to `in_review`. `priceUsdSql` in `derived.ts`.
- `09fbe13` (B4b): data entry. `src/v1/manage-parcels.ts` (list by optional `bbox` and
  `status`, at most 1000 with `truncated`; read; save; status by `PARCEL_TRANSITIONS`, the
  author being `created_by`), `src/v1/manage-rights.ts` (a parcel's rights with their parties,
  save and soft-delete a right, party search and save) and `src/v1/manage-history.ts` (latest
  500 versions and 500 events, oldest first). `POST /parcels/:id/owners` in `parcels.ts`: all
  current rights of a published parcel, logged in the same statement, the same parcel on the
  same day counted once. Party search folds text with `foldSql`, `foldName` in SQL, checked
  against `foldName` in the database tests. Owner decisions: an edit below reviewer sends a
  published parcel back to review; a retired parcel is not editable; returning someone else's
  parcel needs a note (no notification kind exists for parcels); `bbox` has no size limit
  here.
- `3af8184` (B4c): reviewer and admin. `src/v1/manage-review.ts`: `GET /manage/review` (in
  review, oldest first by `updated_at`, at most 500 of each kind), `GET
/manage/id-verifications` (pages of 50, `status` filter on the status as read, pending oldest
  first and the rest newest first) and the decision (approval for a year, the user notified
  with `id_verification_result` and `{ status, reason? }`; one's own check, or one already
  decided, is 409 `invalid_transition`; a stale version is 409 `conflict`).
  `src/v1/manage-admin.ts`: `GET /manage/users` (`role`, `q` on the words of name, id or phone,
  newest first), `PUT /manage/users/:id/role` (never one's own, so an admin always remains;
  agency and agent check only for agents), `PUT /manage/agencies/:id` (with history,
  `agencyRecord`), `GET /manage/owner-views` (`parcelId`, `viewerId`, newest first) and `PUT
/manage/fx-rates/:day` (no future day in Damascus time; correcting a day updates `set_by`
  and `created_at`; every SYP listing's `price_usd` is refreshed from the latest day in the
  same transaction, without a new version or history, as it is derived). The owner approved
  these defaults on 2026-10-29.
- The test seed (`src/testing/seed.ts`) also loads parties and rights and clears the audit
  logs. Database tests: `signed-in.db.test.ts`, `manage-listings.db.test.ts`,
  `manage-projects.db.test.ts`, `manage-parcels.db.test.ts`, `manage-review.db.test.ts`,
  `manage-admin.db.test.ts`; access and input checks without a database in
  `signed-in.test.ts` and `manage.test.ts`.

## Verification

Run on Windows on 2026-10-29 at `3af8184` (the code; this record adds documentation only):

- `pnpm test`: shared 44, API 46 (7 files), web 71 passed.
- `pnpm typecheck` and `pnpm build` passed.
- `pnpm -C apps/api test:db` against a freshly recreated local Docker PostGIS: 105/105.
- `pnpm run test:handoff` (9/9) and `pnpm run format:handoff` passed with this record.
- Not run: Neon (nothing created or touched), `wrangler dev` against Neon, E2E, any
  deployment. The Neon HTTP driver path of `Db`, including `transaction` used by the exchange
  rate route, is not exercised by tests; only `pg` is.

## Risks and next steps

- Role changes store no `history` row: `realestate.history` has no `user` entity, while the
  contract says every write keeps one. Needs a contract decision.
- The contract has no `GET /manage/agencies`, no `GET /manage/projects/:id` and no `GET` for one
  unit; the back office (Track C) will need them (contract pull request).
- `parcelOwnersSchema` has no `unitId`, so a unit's ownership shows beside the parcel's shares
  and the total can read above 2400. Owner names include rights whose `startDate` is still
  ahead, because the contract only says "not ended".
- An agent's edit of a project or its units does not send the project's listing back to
  review, unlike listings (team decision). Deprecated catalog codes are refused on write even
  when already stored. Parties have `deleted_at` but no `DELETE` route. `PARCEL_TRANSITIONS`
  does not let a reviewer who is not the author send a draft to review.
- `/manage/review` stops at 500 of each kind without saying so (the contract has no
  `truncated`). SYP prices of project units have no `price_usd`, so the rate does not touch them.
- Nothing on this branch is applied to Neon or deployed; that needs separate owner approval.
- Next: B5 (R2 uploads including `/uploads/id`, `/manage/media` and ID documents; the smart
  search; the daily Cron job; caching). The side contract change `sharesOffered` on
  `contract/listing-shares` (`307f8e5`) is still local and needs its own handoff and pull
  request.
