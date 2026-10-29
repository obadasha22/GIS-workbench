# Handoff: 2026-10-30 Phase 3 step 1: six roles, account status and access contract

Branch: `p3/contract-access` (from `main` `4bc00e6`). Author/agent: another model implemented
the brief; Claude Code (Claude Opus 5.5) reviewed, fixed and verified it, with the owner in
chat.

## Changes

Phase 3 step 1 of `docs/PLATFORM_PLAN.md` (version 3): the access model in the shared contract,
plus the changes that keep the apps green. Claude wrote the brief; another model audited it and
then implemented it; Claude reviewed the result.

- `packages/shared/src/realestate/people.ts`: six roles (`admin`, `supervisor`, `editor`,
  `observer`, `agent`, `member`) replace `reviewer`, `data_entry` and `client`. Users carry a
  status (`pending`, `active`, `suspended`, `closed`) and an email; `role` is `null` exactly when
  the status is `pending`. `userAccessChangeSchema` replaces `roleChangeSchema`. New schemas for
  invitations (`INVITER_ROLES`, `INVITATION_DAYS`), access requests and the append-only user
  events.
- `api.ts`: ten access levels checked through an explicit `LEVEL_ROLES` table (the observer
  breaks a single ranking); new errors `not_approved`, `self_review`, `invitation_invalid`; rate
  limits for access requests and invitations.
- `workflow.ts`: supervisors review; nobody approves their own record (`APPROVALS`); a new
  `transitionError` answers `self_review` only when authorship is the one thing stopping an
  approval, otherwise `invalid_transition`.
- `apps/api/migrations/003_access.sql` (file only, never applied): renames the roles, adds
  status and email to users, and the `invitations`, `access_requests` and `user_events` tables
  with integrity checks. `apps/api/scripts/local-db.mjs` now applies it.
- API: `/me` is `account` (a pending user can read and edit their profile); other signed-in
  routes are `member`; a caller who is not `active` gets `not_approved`. Back-office reads use
  `back_office_read`/`staff_read`, writes `agent`/`editor`, review `supervisor`.
  `PUT /manage/users/:id/role` becomes `/access` and writes one `user_events` row with the old
  and new role and status. Public routes stay `public` until step 4.
- Back office (`apps/web/src/admin`): role names, the observer in the role switcher, the
  sample store's levels and the self-approval rule; Arabic and English labels for the roles and
  the three new errors.
- `docs/api/realestate.md`: the access levels, status rule, new errors, the routes step 4 will
  build, and the access rules.
- Sample data: the user ids follow the new roles (`sample-supervisor-1`, `sample-editor-1`,
  `sample-member-1`), and `people.json` adds an observer, a pending user, one open invitation
  and one pending access request.

Review fixes on top of the delivered files:

- The access route inserted into `user_events` columns that don't exist, and dropped the rule
  that only agents have an agency or the agent check.
- The seed inserted the sample invitation before its agency, which breaks the foreign key.
- The observer could read owner names through `/manage/parcels/:id/rights`, `/manage/parties`
  and party or right history. Those now need `editor`, and the parcel page hides the owners
  panel from the observer. Plan v3 says the observer never sees owner names.
- Two type errors and five failing tests, mostly the sample ids renamed in the tests but not
  in the fixtures.
- An agent author sending a listing to `active` got `self_review`; now `invalid_transition`.
- The contract document had the observer, agency, unit and project levels wrong, invented
  rate-limit numbers and a step 4 route table that didn't match the brief.

## Verification

- `pnpm typecheck`, `pnpm test` (shared 53, API 72, portal 16, web 110), `pnpm build`,
  `pnpm run test:handoff`, `pnpm run format:handoff` and Prettier on the changed files passed.
- New tests: the `hasAccess` matrix (every role and level, pending and suspended users),
  self-approval and `transitionError`, the schema rules, the observer refused every write and
  owner-name read in the API, and the observer and agents refused owner names in the sample
  store.
- In the built-in browser at `/admin`, Arabic, desktop width: the role switcher lists the five
  back-office roles; the observer sees listings and parcels and no owners on a parcel; the
  editor sees the owners; the agent sees listings only.
- Not run: the API's database tests (`pnpm -C apps/api db:up` and `test:db`). Docker Desktop
  would not start on this laptop (it can't delete its own leftover socket files), so the
  migration, the access-change SQL and the seed have not run against PostgreSQL. Also not run:
  E2E, phone widths and English in the browser.

## Risks and next steps

- Run the database tests before merging, once Docker works. They are the only check of
  `003_access.sql`, the access-change SQL and the new seed.
- Open decision for step 5: plan v3 says editors don't see owner names, yet editors enter the
  owners and rights. Editors still see them, as `data_entry` did before.
- For step 4, from the audit: accepting an invitation should need a verified email from Neon
  Auth; suspending a supervisor should revoke their open invitations; the edge cache for member
  routes must check the status before answering.
- Nothing is applied to Neon and nothing is deployed. The pull request into `main` needs the
  owner's yes to merge.
