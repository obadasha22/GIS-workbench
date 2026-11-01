# Damascus Property Atlas: execution plan for Phase 3 (steps 2–8), Phase 4 and Phase 5

> Done up to Gate G1 (packets P3-2 … P3-8). From Gate G1 on, [completion-plan.md](completion-plan.md)
> replaces it.

Repository: `obadasha22/GIS`. Base for this plan: branch `p3/contract-access` at `242587c`
(Phase 3 step 1, pull request #11, not merged yet). Reference: `docs/PLATFORM_PLAN.md`
version 3, `docs/api/realestate.md`, `AGENTS.md`, `HANDOFF.md`.

Written by Claude Code (the reviewer) for the implementing AI (you). You build; the reviewer
runs every check, fixes what is needed, and gives the owner a verdict. The owner (Obada)
decides everything marked **Owner**.

---

## 0. How to work with this plan

### 0.1 Order and gates

Do the work packets in this order. Each one builds on the previous one's result.

| Order | Packet                                                              | Depends on         |
| ----- | ------------------------------------------------------------------- | ------------------ |
| 1     | P3-2 Remove satellite, hybrid and population                        | step 1 (`242587c`) |
| 2     | P3-3 Names, `noindex`, icon                                         | P3-2               |
| 3     | P3-4 API: access routes, member cache, gaps                         | P3-3               |
| 4     | P3-5 Back office on the API                                         | P3-4               |
| 5     | P3-6 Members' app on the API, landing page                          | P3-5               |
| 6     | P3-7 One Worker for `/` and `/admin`                                | P3-6               |
| 7     | P3-8 Closed pilot: runbook and bootstrap                            | P3-7               |
| —     | **Gate G1: the reviewer checks Phase 3 in full; the owner says go** | —                  |
| 8     | P4-1 … P4-6 (members' features, trust, field work)                  | G1                 |
| 9     | P5-1 … P5-3 (price index, projects, dashboards)                     | Phase 4            |
| —     | **Gate G2: final review by the reviewer**                           | —                  |

Phase 6 (paid items) is **not** in this plan; see section 7.

Why gate G1 exists: Phase 4 changes code that only becomes real in Phase 3 (the API on a
database, sign-in, one Worker). Building Phase 4 on an unchecked Phase 3 multiplies errors.
Keep working through P3-2 … P3-8 without waiting; stop at G1.

### 0.2 Two ways you may be working

- **Mode A (you have the repository and a shell):** work in a clone, one branch per packet
  (names below), run the checks in section 5 and paste their real output summary into
  `CHANGES.md`. Never push to `main`. Push a packet branch only if the owner told you to.
- **Mode B (you only have this zip):** you can't run anything. Write code that typechecks by
  reading the types. Say in `CHANGES.md` which checks you could not run. The zip holds the
  repository at `242587c` under `repo/`, without the large files: `*.pmtiles`,
  `apps/web/public/basemap/fonts`, `apps/web/public/data/search-index.json`,
  `apps/web/public/data/geonames-places.geojson`, `docs/evidence`, `prototypes` and
  `pnpm-lock.yaml`. Deleting a `.pmtiles` file only needs its path in `DELETE.txt`. If you need
  another file that is not in the zip, stop and ask for it by path.

### 0.3 What you return for each packet

A zip named `<packet>-delivery.zip` (for example `P3-2-delivery.zip`) holding:

1. The **full content** of every file you changed or added, at its repository path. No diffs,
   no partial files, no "rest unchanged" comments.
2. `DELETE.txt`: one repository path per line for every file to delete (may be empty).
3. `CHANGES.md` in the format of section 6.

Each packet's delivery is cumulative on top of the previous packet's delivery: write it as if
the previous delivery had been applied.

### 0.4 When to stop and ask (don't guess)

- A task needs a decision not written here or in `docs/PLATFORM_PLAN.md`.
- A task needs a new dependency not named in this plan.
- A task needs a secret, an account, a deployment, a database or a Cloudflare dashboard.
- The code you find contradicts this plan (this plan can be wrong; say where).
- A file you must change is not in the zip.

Ask one clear question, with the option you recommend.

---

## 1. Rules (all packets)

### 1.1 Hard rules (breaking one fails the packet)

- **Never** deploy, run SQL on Neon, apply a migration anywhere but a local test database,
  create R2 buckets, change Cloudflare or Neon settings, or push to `main`. Those are owner
  actions; write them as steps in the runbook instead.
- **No paid services, no self-hosting.** Everything runs on Cloudflare Workers Free, Neon
  Free, R2's free tier, Workers AI's free allowance, OpenAerialMap and open data.
- **No secrets in code or docs.** `.env`, `.dev.vars` and keys stay out of git. Use the
  existing `VITE_*`/`env` names and `wrangler secret` steps for the owner.
- **No invented facts** about real people or organisations: no fake testimonials, figures,
  logos or partner claims. Sample data stays "Sample …" with `example.org` emails.
- **Don't touch** `prototypes/`, `apps/web/public/basemap/fonts`, generated tile archives you
  don't need to change, or another packet's files without saying why.
- **Don't reopen decisions** in `docs/PLATFORM_PLAN.md` section 7 or in section 3 below.

### 1.2 Repository rules (`AGENTS.md`)

- Every interface string comes from the translation files (`ar.json` and `en.json` of the app).
  No literal user-facing text in code. Arabic first, right to left.
- Code and comments in English. Match the surrounding style: naming, comment density (short
  "why" comments, wrapped at 100 characters), Prettier (`.prettierrc.json`).
- Documentation paths are relative. Never machine-specific paths.
- Each pushed branch ends with a commit that updates `HANDOFF.md` and adds exactly one new
  `docs/handoffs/<date>-<n>-<topic>.md` (template `docs/HANDOFF_TEMPLATE.md`). In Mode B,
  include both in your delivery; the reviewer fixes the number and date.
- The contract (`packages/shared/src/realestate/*`, `docs/api/realestate.md`, migrations)
  changes first in a packet, and every contract change is listed in `CHANGES.md`.

### 1.3 Code rules

- TypeScript strict. No `any`, no `as any`, no `@ts-ignore`. Types come from the Zod schemas.
- Validate every input with the shared schemas; authorize every route on the server with
  `access(level)` plus record checks (`ownOnly`, author checks). The browser hides what a role
  can't do, but the server is the guard.
- SQL: parameterized only (`Params` / `$n`). Every column you write must exist in the
  migrations; every `INSERT` follows foreign-key order.
- Each new error code: add it to `API_ERRORS`, document it, and add Arabic and English text in
  **every** app that can show it.
- Mobile first: phone widths 375–430 px, iPhone Safari. Logical CSS properties (`ms-`, `me-`,
  `start`, `end`), never `left`/`right` for layout. Cover loading, empty, error and disabled
  states. Respect `prefers-reduced-motion`.
- Don't log personal data or tokens. Owner names, phone numbers, ID images and emails never
  appear in logs, errors or public answers.
- Tests: every packet adds or updates unit tests for what it changes. API database tests go
  in `*.db.test.ts` (they run on a local PostGIS through `apps/api/scripts/local-db.mjs`).

### 1.4 Mistakes found in step 1's delivery (don't repeat them)

The step 1 delivery looked complete but failed review on these points:

1. An `INSERT` named columns that the migration didn't create. Check every SQL statement
   against the `CREATE TABLE`.
2. The seed inserted a row before the row its foreign key points to.
3. Tests used renamed ids that the fixtures didn't have. Rename both or neither.
4. A route replacement dropped an existing validation (only agents have an agency).
5. The contract document stated rate limits that weren't in the code. Quote constants
   (`RATE_LIMITS.inquiries`), never numbers you didn't read.
6. `CHANGES.md` described behaviour the code didn't have (it said the observer had no
   `staff_read`; the code gave it). Describe the code you wrote.
7. New error codes had no translations; a raw key would show in the interface.
8. Owner names leaked to the observer through read routes. Owner names (parties, rights and
   their history) need `editor` in the back office and `verified` for members.

---

## 2. Where things are (state at `242587c`)

- `packages/shared/src/realestate/`: the contract. `people.ts` (six roles, status, invitations,
  access requests, user events), `api.ts` (`ACCESS_LEVELS`, `LEVEL_ROLES`, `hasAccess`,
  `API_ERRORS`, `RATE_LIMITS`), `workflow.ts` (`LISTING_TRANSITIONS`, `PARCEL_TRANSITIONS`,
  `APPROVALS`, `canTransition`, `transitionError`), `listing.ts`, `parcel.ts`, `search.ts`,
  `common.ts`. Sample data in `packages/shared/fixtures/`.
- `apps/api/`: Hono on a Cloudflare Worker. `src/index.ts` mounts `/api/v1` (`src/v1/app.ts`,
  `v1Routes`) and the older shared-map API at `/api` (`src/map.ts`, migration `001`, roles from
  the `GIS_EDITOR_IDS`/`GIS_VIEWER_IDS` variables). `src/auth.ts` verifies Neon Auth JWTs
  through the JWKS at `NEON_AUTH_URL`. `src/v1/cache.ts` is the edge cache (Cache API).
  `src/v1/daily.ts` is the daily Cron job. Migrations `001`–`003` in `migrations/` (files only;
  never applied to Neon). `wrangler.jsonc` has one environment, `preview`: Worker
  `damascus-gis-preview`, assets from `../web/dist`, R2 bindings `MEDIA` and `PRIVATE_MEDIA`,
  Workers AI `AI`, Cron `0 3 * * *`.
- `apps/web/` (back office, Vite + React Router): the GIS workspace at `/` (`src/pages`,
  `src/map`, `src/components`) and the back office at `/admin` (`src/admin`). The back office
  reads `SampleBackOffice` (`src/admin/data/store.ts`, sample data in the browser) through
  `src/admin/session.tsx`; a development-only role switcher picks the sample user.
  `public/_headers` sets the CSP and caching. `basemap/*.pmtiles` are unpacked into
  `public/basemap` by `scripts/basemap/unpack-tiles.mjs` at `dev`/`build`.
- `apps/portal/` (members' app, Vite + React Router): `/` search, `/listings/:id`. Reads
  `portalData` (`src/data/index.ts`, interface `PortalData` in `src/data/types.ts`) from the
  sample fixtures. Shares `apps/web/public` in development; its build doesn't copy it.
- `scripts/basemap/`: the basemap pipeline and its tests (`pnpm run test:basemap`).
- `e2e/`: Playwright (`pnpm e2e`), against the back office's GIS workspace.
- CI (`.github/workflows/verify.yml`): handoff check, `pnpm test`, `pnpm typecheck`,
  `pnpm build`, `pnpm run test:basemap`, `pnpm run test:handoff`, `pnpm run format:handoff`.
  It does **not** run the database tests or E2E; the reviewer runs those.

Access levels (from `LEVEL_ROLES`), all from `member` up need status `active`:

| Level              | Roles                                                      |
| ------------------ | ---------------------------------------------------------- |
| `public`           | everyone                                                   |
| `account`          | any signed-in user with a row, any status                  |
| `member`           | all six roles                                              |
| `verified`         | `member` with an approved ID check, `supervisor`, `admin`  |
| `back_office_read` | `agent` (own), `observer`, `editor`, `supervisor`, `admin` |
| `agent`            | `agent` (own), `editor`, `supervisor`, `admin`             |
| `staff_read`       | `observer`, `editor`, `supervisor`, `admin`                |
| `editor`           | `editor`, `supervisor`, `admin`                            |
| `supervisor`       | `supervisor`, `admin`                                      |
| `admin`            | `admin`                                                    |

---

## 3. Decisions for this plan (fixed; the reviewer took the defaults marked D)

- Plan v3 section 7 holds: closed platform, six roles, names, no satellite or population, $0.
- **D1. Editors and owner names.** Plan v3 says editors don't see owner names, but editors
  enter owners and rights. Until the owner decides otherwise, editors keep reading and writing
  parties and rights inside the back office's parcel editor (`editor` level), as `data_entry`
  did. The observer and agents never see them. Every other screen (lists, dashboards, exports,
  history views for observers) shows no owner names. If the owner decides "editors never see
  names", P3-5 changes to write-only owner entry; don't build that unless told.
- **D2. Sample mode stays.** Both apps keep their sample-data mode when `VITE_API_URL` is empty
  (development, unit tests, E2E, demos). API mode is used when `VITE_API_URL` is set. One
  interface, two implementations; screens don't know which one they use.
- **D3. Sign-in library.** Use Neon Auth's own browser SDK as documented at
  `https://neon.com/docs/auth` on the day you build it. Read the docs; don't guess package
  names, versions or functions. The API already verifies Neon Auth JWTs (`src/auth.ts`); the
  apps must send `Authorization: Bearer <JWT>`. If the SDK can't give a JWT the API can
  verify, stop and ask.
- **D4. Paths in one Worker.** Members' app at `/`, back office at `/admin`, GIS workspace (the
  current `/` of `apps/web`) at `/admin/map`, API at `/api`. Shared static files at `/basemap`
  and `/data`.
- **D5. First administrator.** Bootstrapped once by the owner with a SQL script after their
  own first sign-in (P3-8). No hidden "make me admin" route, no environment-variable admin.
- **D6. Branch names.** `p3/2-no-satellite`, `p3/3-names`, `p3/4-api-access`,
  `p3/5-backoffice-api`, `p3/6-members-app`, `p3/7-one-worker`, `p3/8-pilot`, then
  `p4/<n>-<topic>` and `p5/<n>-<topic>`.

---

## 4. Work packets

Each packet lists: goal, files you may change, tasks, tests, acceptance criteria (what the
reviewer checks), what is out of scope, and owner actions (never yours).

### P3-2. Remove satellite, hybrid and population

**Goal.** The EOX satellite layer, the hybrid style and the WorldPop population layer are gone
from both apps, the basemap pipeline, the tests and the docs. The Douma drone overlay stays.

**Files you may change.**

- Delete: `apps/web/basemap/imagery.pmtiles`, `imagery.meta.json`, `population.pmtiles`,
  `population.meta.json`; `scripts/basemap/build-imagery.mjs`, `build-population.mjs`.
- `package.json` (remove `build:imagery`, `build:population`).
- `scripts/basemap/`: `tiles.mjs`, `tiles.test.mjs`, `sources.json`, `build-basemap.mjs`,
  `style-quality.mjs`, `apply-style-quality.mjs`, `style.test.mjs`, `raster_tiles.py` (remove
  only the imagery and population branches; drone and land cover use it), `file-budget.test.mjs`,
  `drone.md`, `zoning.md`, `drone-sets.json` (text only).
- `apps/web/public/basemap/style.json` (generated; see task 3).
- `apps/web/src/map/`: `basemap.ts`, `basemap.test.ts`, `map-layers.ts`, `map-layers.test.ts`,
  `map-theme.ts`, `map-theme.test.ts`, and any component that shows the satellite or
  population toggle or credit (search the folder for `imagery`, `hybrid`, `population`,
  `satellite`, `worldpop`, `eox`).
- `apps/web/src/admin/ParcelsPage.tsx` (it switches the satellite layer on; line ~67).
- `apps/portal/src/map/basemap.ts`.
- Both apps' `src/i18n/locales/ar.json` and `en.json`.
- `docs/DEPLOYMENT.md`, `README.md`, `docs/BOUNDARIES.md` only where they mention these layers.

**Tasks.**

1. Remove the `imagery` and `population` families from `scripts/basemap/tiles.mjs` (archive,
   directory, rebuild command) and from `apps/web/src/map/basemap.ts` (`IndexedRaster`,
   `INDEXED_RASTERS`, the raster route regex, the `jpg` branch). Keep `drone`, `landcover`,
   `terrain`.
2. Remove the hybrid view: the `gis:hybrid` metadata, `map-theme.ts`'s hybrid handling, the
   picker entry and its strings. The layers menu keeps street map, dark map, buildings 3D,
   terrain, land cover, drone where present.
3. `style.json` is generated by `scripts/basemap/build-basemap.mjs` and post-processed by
   `apply-style-quality.mjs`. Change the generators so they no longer emit the imagery and
   population sources, layers and attributions. A full basemap build downloads data: **don't
   run it**. Edit `apps/web/public/basemap/style.json` to match what the generators now emit
   (remove those sources, layers and the hybrid metadata, nothing else) and say so in
   `CHANGES.md`. `scripts/basemap/style.test.mjs` must still pass.
4. `ParcelsPage.tsx`: when the parcel editor opens, show buildings and the drone overlay where
   it exists, instead of the satellite layer. Tracing now relies on the street map, buildings,
   drone sets and GPS corners (P3-5).
5. Labels: `team_trace` reads "رسم الفريق على الخريطة" / "Traced by the team on the map" in
   both apps (the portal's English label still says "over satellite imagery").
6. Credits and attributions: remove EOX and WorldPop everywhere they are shown or listed.
7. `scripts/basemap/file-budget.test.mjs`: update the expected counts so the test describes
   the new file set (fewer files; the limit is 20,000 per Worker version).

**Tests.** Update `basemap.test.ts`, `map-layers.test.ts`, `map-theme.test.ts`,
`tiles.test.mjs`, `style.test.mjs` so they assert the layers are gone (no `imagery` or
`population` source in the style, no hybrid entry in the menu), not just delete assertions.

**Acceptance.** No match for `imagery|population|worldpop|hybrid|eox|satellite` in `apps/*/src`
and `scripts/basemap` except the drone set's own words and a history note; all suites in
section 5 pass; the layers menu shows the remaining layers in Arabic and English; the parcel
editor opens with buildings visible; the web build has fewer files than before.

**Out of scope.** Names (P3-3). Any new imagery source.

---

### P3-3. Names, `noindex` and the icon

**Goal.** The names from plan v3 section 4 everywhere a user or a search engine sees a name,
and nothing is indexed.

| Part                   | Arabic              | English                 |
| ---------------------- | ------------------- | ----------------------- |
| Platform, members' app | أطلس دمشق العقاري   | Damascus Property Atlas |
| Short name             | أطلس                | Atlas                   |
| Back office            | أطلس — لوحة الإدارة | Atlas Console           |

**Files you may change.** `apps/web/index.html`, `apps/portal/index.html`, both apps'
`ar.json`/`en.json`, the header/shell components that render the app name
(`apps/web/src/components/Shell.tsx`, `apps/web/src/admin/AdminLayout.tsx`,
`apps/portal/src/components/Shell.tsx`), `apps/web/public/_headers`, new
`apps/web/public/robots.txt`, new icon files under `apps/web/public/` (shared by both apps),
`README.md`'s title line.

**Tasks.**

1. Page titles: members' app `أطلس دمشق العقاري | Damascus Property Atlas`; back office
   `أطلس — لوحة الإدارة | Atlas Console`. Titles that change per page (listing pages, admin
   pages) come from translations, with the short name as suffix (`… — أطلس`).
2. Every page gets `<meta name="robots" content="noindex, nofollow">`. `_headers` adds
   `X-Robots-Tag: noindex, nofollow` for `/*`. `robots.txt`: `User-agent: *` / `Disallow: /`.
3. An icon: a simple SVG monogram of «أ» in the platform's accent colour on a plain square,
   `favicon.svg` plus a 180×180 `apple-touch-icon.png` (Mode B: deliver the SVG and name the PNG
   in `CHANGES.md`; the reviewer renders it). No gradients, no emoji, no stock art.
4. The disclaimer under the name where the app introduces itself: "Parcels are approximate
   unless registry data replaces them" (translations).

**Tests.** A unit test per app that the title keys exist in both languages (extend the
existing locale tests).

**Acceptance.** Titles and headers show the new names in both languages; `noindex` in HTML and
headers; `robots.txt` served. None of today's names is left as a product name: the two
`<title>` tags, the web app's `appName` ("نظام المعلومات الجغرافية — دمشق وريفها" /
"Damascus & Rif Dimashq GIS"), `tagline`, the workspace titles ("مساحة خرائط دمشق وريفها" /
"Damascus and Rif Dimashq GIS workspace") and the portal's `name`/`title` ("عقارات دمشق
وريفها"). The workspace becomes "الخريطة — أطلس" / "Map — Atlas". "Damascus and Rif Dimashq"
may stay where it names the region the data covers.

**Out of scope.** The landing page (P3-6). Moving the workspace (P3-7).

---

### P3-4. API: access routes, member cache, contract gaps

**Goal.** Build every route marked "(built in step 4)" in `docs/api/realestate.md`, move the
listing and parcel routes from `public` to `member` with a per-member edge cache, add
`shares_offered`, and close the known gaps. Database tests prove each route.

**Files you may change.** `apps/api/src/**`, `apps/api/migrations/004_*.sql` (new, only if a
task below needs a column or index), `apps/api/scripts/local-db.mjs` (add `004`),
`packages/shared/src/realestate/*` (contract additions listed below), `packages/shared/
fixtures/*`, `docs/api/realestate.md`, `apps/api/worker-configuration.d.ts` only if a binding
changes.

**Tasks.**

1. **Claims.** `src/auth.ts`: `TokenClaims` gains `emailVerified: boolean` from the JWT's
   `email_verified` claim (false when missing). Check Neon Auth's token format in its docs;
   if the claim has another name, use that and say so.
2. **Access routes** (new file `src/v1/access.ts`, mounted in `v1Routes`), exactly as the table
   "Access routes (built in step 4)" in `docs/api/realestate.md`:
   - `GET /invitations/:token` (`public`): look up by SHA-256 of the token; answer
     `invitationPreviewSchema` (role, inviter's display name, expiry, status). Unknown token →
     `410 invitation_invalid`. Never the email. `Cache-Control: private, no-store`.
   - `POST /invitations/:token/accept` (`account`): the caller's token email must be verified
     and equal (lower case) to the invitation's email; the invitation is `open`, not expired,
     and its inviter is still `active`; the caller is `pending`. In **one statement**: set the
     invitation `accepted` (`accepted_by`, `accepted_at`), set the user's role, agency (agent
     only) and status `active`, write `user_events` (`invitation_accepted`). Otherwise
     `410 invitation_invalid` (unknown, used, revoked, expired, inviter not active) or
     `403 access_denied` (email mismatch or not verified) or `409 conflict` (caller not
     pending). Answer `userSchema`.
   - `POST /access-requests` (`account`): only a `pending` caller with a verified email;
     `accessRequestInputSchema`; one pending request per user (`409 conflict` otherwise);
     `RATE_LIMITS.accessRequests` per user and day (`429 rate_limited`); writes `user_events`
     (`request_submitted`). The email comes from the token, never from the body.
   - `GET /me/access-request`, `DELETE /me/access-request` (`account`): the caller's latest
     request; delete withdraws a pending one (`withdrawn`), 204.
   - `GET /manage/invitations?status=&page=` (`supervisor`): a supervisor sees the ones they
     sent, the admin sees all. `pageOf(invitationSchema)`; status `expired` is derived for open
     invitations past `expires_at`.
   - `POST /manage/invitations` (`supervisor`): `invitationInputSchema`; the inviter's role
     must allow the invited role (`INVITER_ROLES`); `agencyId` only for `agent`; no open
     invitation for the same email (`409 conflict`); `RATE_LIMITS.invitations` per inviter and
     day. Token: 32 random bytes from `crypto.getRandomValues`, base64url; store only its
     SHA-256 hex. Answer `invitationCreatedSchema` with the token once. No `user_events` row
     here: `user_events.user_id` must reference an existing user and the invitee may have
     none yet. The `invitations` table is the log of sending; on acceptance write
     `invitation_accepted` with `actor_id` = the inviter. The `invited` kind stays unused in
     this step (don't remove it). State both in the contract doc.
   - `POST /manage/invitations/:id/revoke` (`supervisor`): the inviter or the admin; only
     `open`; sets `revoked`, `revoked_at`.
   - `GET /manage/access-requests?status=&page=` (`supervisor`), `POST /manage/access-requests/
:id/decision` (`supervisor`): `accessRequestDecisionSchema` with `version`; approve sets
     the user's role (`agent` or `member`), agency for agents, status `active`; reject stores
     the reason; both write `user_events` (`request_approved`/`request_rejected`) with the
     decider as actor; never one's own request (`403 self_review`).
   - `GET /manage/users/:id/events` (`admin`): newest first, up to 200.
   - `GET /manage/agencies` (`supervisor`), `GET /manage/projects?page=` and
     `GET /manage/projects/:id` (`back_office_read`; agents see their own) as in the contract.
3. **Suspension closes doors.** When `PUT /manage/users/:id/access` suspends or closes a
   supervisor or admin, revoke their open invitations in the same statement.
4. **Member routes and cache.** The listing and parcel routes (`/listings/search`,
   `/listings/pins`, `/listings/:id`, `/projects/:id`, `/parcels?bbox`, `/parcels/:id`) move
   from `public` to `member`. Keep one edge-cache entry per canonical URL (the answers are the
   same for every member), but only after the access check passed: check access first, then
   `cache.match`. The stored copy may carry `public, s-maxage=300` so the Cache API keeps it;
   the answer sent to the browser always carries `Cache-Control: private, max-age=60` (pages
   `300`). The cache key must not be reachable without the check (the Worker runs first for
   `/api/*`). Today each route chains `access(...)` before `edgeCache()`/`canonicalSearch`
   (`listings.ts`, `parcels.ts`); keep that order and add a test that fails if it flips.
   `edgeCache` appends `s-maxage` to the route's own `Cache-Control`, so it needs a change to
   store a shared copy and send `private` to the browser. Update `cache.ts` and its tests.
5. **`shares_offered`.** The contract already has `sharesOffered` (`listingFields` in
   `listing.ts`, the search card in `search.ts`) and `002` has the column, but the API ignores
   it: write it in `manage-listings.ts` and read it in `records.ts` and `listings.ts` (back
   office record, public listing, search cards). Database tests for a sale with shares and the
   refusal for rent (the migration's CHECK and the schema's `shares_sale_only`).
6. **Map API roles.** The shared-map API takes its roles from `memberRole` in `src/auth.ts`,
   which reads the `GIS_EDITOR_IDS`/`GIS_VIEWER_IDS` variables. Read the role from
   `realestate.users` instead: `editor`, `supervisor`, `admin` → map `editor`; `observer` →
   map `viewer`; other roles and non-active users → no access. Remove the two variables from
   `auth.ts`, `worker-configuration.d.ts`, `wrangler.jsonc`, the docs and the tests
   (`auth.test.ts`, `map.test.ts`); keep `WEB_ORIGINS`. Keep the map tests passing.
7. **Errors.** Use `not_approved`, `self_review`, `invitation_invalid` as documented; no new
   codes unless the contract changes in this packet.
8. **Fixtures and seed.** Fixtures gain a revoked invitation and a rejected request; the seed
   loads them (foreign-key order).
9. **Contract doc.** Remove "(built in step 4)" from the routes you built; describe the
   invitation event choice (task 2) and the member cache.

**Tests (database tests on local PostGIS).** For each route: success, every refusal listed
above (with the exact status and code), version conflicts, rate limits, and that no answer
contains an email or owner name where the contract says it must not. A test that a pending
user gets `not_approved` on a member route and a suspended user is refused at once. A test
that an accepted invitation can't be accepted again and that the token's hash, not the token,
is stored. Unit tests for the cache order (no cache read before the access check).

**Acceptance.** `pnpm -C apps/api test` and `pnpm -C apps/api test:db` pass on a local
PostGIS (the reviewer runs the database part), types and build pass, every route in the
contract table exists with the documented level.

**Out of scope.** Any screen. Web Push. Email sending (there is none).

**Owner actions.** None in this packet.

---

### P3-5. Back office on the API

**Goal.** The back office signs staff and agents in with Neon Auth, reads and writes through
the API, and gains the user, invitation and access-request screens and GPS corners.

**Files you may change.** `apps/web/src/admin/**`, `apps/web/src/i18n/locales/*`,
`apps/web/src/lib/` (new auth and API client helpers), `apps/web/package.json` (Neon Auth SDK
only, per D3), `apps/web/.env.example`, `apps/web/src/App.tsx` (admin routes only), tests.

**Tasks.**

1. **One interface.** Extract `BackOffice` (every public method of `SampleBackOffice`: `me`,
   `listings`, `parcels`, `parcel`, `putParcel`, `parcelStatus`, `parcelRights`, `putRight`,
   `deleteRight`, `parties`, `putParty`, `listing`, `putListing`, `listingStatus`, `review`,
   `history`, `projects`, `uploadMedia`, `updateMedia`, `deleteMedia`, `mediaUrl`; `reset`
   stays on the sample class only) plus the new ones:
   `users`, `putUserAccess`, `userEvents`, `invitations`, `createInvitation`,
   `revokeInvitation`, `accessRequests`, `decideAccessRequest`, `agencies`. Same names, same
   errors (`BackOfficeError` with an `ApiError` code).
2. **`ApiBackOffice`** implements it with `fetch` to `VITE_API_URL` + `/api/v1/...`, sending the
   Neon Auth JWT; maps error bodies to `BackOfficeError`; parses answers with the shared
   schemas. `SampleBackOffice` implements the new methods on sample data (people.json has
   invitations and requests) with the same rules (`INVITER_ROLES`, `self_review`, etc.).
3. **Session.** `session.tsx` picks the implementation (D2). In API mode: a sign-in page
   (`/admin/sign-in`) with Neon Auth; a signed-in user who is `pending`, `suspended` or
   `closed` sees a clear "not approved" page (no data, a sign-out button); a `member` sees
   "this area is for staff and agents" with a link to the members' app. The development role
   switcher stays sample-mode only and `import.meta.env.DEV` only.
4. **Admin screens** (`pages.ts` levels in brackets):
   - Users (`admin`): list with role and status filters and search; change role, status
     (reason required to suspend or close), agency and agent check; history of events per
     user. Never one's own row (the control is disabled with an explanation).
   - Invitations (`supervisor`): create (email, role limited by `INVITER_ROLES`, agency for
     agents, note) and show the link **once** with a copy button and the expiry; list with
     status; revoke.
   - Access requests (`supervisor`): pending first; approve as agent or member (agency for
     agents) or reject with a reason; one's own request can't be decided.
5. **GPS corners (phone mode).** In the parcel editor, on phones, "Add corner from GPS":
   `navigator.geolocation.watchPosition` with high accuracy; collect readings for up to 15
   seconds; keep readings with accuracy ≤ 10 m; add the mean as the next corner when at least
   3 kept readings exist, otherwise show the best accuracy and let the user retry. Show live
   accuracy. A parcel built mostly from GPS corners gets source `gps_survey`. Handle
   permission denied, unavailable and timeout with clear messages. `Permissions-Policy`
   already allows `geolocation=(self)`.
6. **Errors.** Every `ApiError` code has Arabic and English text under `admin.errors`.

**Tests.** Unit tests for `ApiBackOffice` with a mocked `fetch` (headers, paths, error
mapping), the sample implementation of the new methods (rules above), the GPS averaging
function (pure function: readings in, corner or "not enough" out), guards for the new pages
per role, and the not-approved page.

**Acceptance.** In sample mode everything works as today plus the new screens; in API mode,
with the API running locally against the local database, the reviewer can sign in, invite,
accept, approve, suspend and edit; phone width works in Arabic and English; no owner names
outside the parcel editor for editors (D1), none at all for observers and agents.

**Out of scope.** The members' app. Deployment.

**Owner actions.** Neon Auth settings (allowed origins, sign-in methods), `VITE_NEON_AUTH_URL`
for the build.

---

### P3-6. Members' app on the API, landing page

**Goal.** Outside visitors see only the landing page; approved members and agents use the app
on the API; people can request access or accept an invitation.

**Files you may change.** `apps/portal/src/**`, `apps/portal/index.html`,
`apps/portal/package.json` (Neon Auth SDK, same version as the back office),
`apps/portal/.env.example` (new), tests.

**Tasks.**

1. **Routes.** `/` is the landing page when signed out or not active, and the search when
   active. `/request-access`, `/pending` (status of the caller's request, withdraw button),
   `/invite/:token` (preview from `GET /invitations/:token`, then sign in, then accept),
   `/sign-in`, `/listings/:id`. Anything else for a non-active user → `/`.
2. **Landing page.** The name, one short paragraph (translations) on what the platform is,
   **Sign in** and **Request access**. No listings, no map data, no counts. Design: real
   typography and spacing, restrained colour, one strong visual from the project's own map
   (a static rendering of the street basemap is fine); no stock photos, no gradient blobs.
3. **Access request form** (`accessRequestInputSchema`): name, phone (`+963…`), agent or
   member, reason (10–500), agency and licence for agents. Sign-in comes first (the request
   is tied to the verified email). Show the server's errors in place.
4. **Data.** `ApiPortalData` implements `PortalData` against the API with the JWT; sample mode
   stays (D2). Add `listing`'s `sharesOffered` display if the card lacks it.
5. **Smart search.** The search box sends `q`; show the API's `interpreted` filters as chips
   the user can remove. Read `interpreted` from the raw JSON (record 30: parsing it through
   `listingSearchResultSchema` adds defaults).
6. **Not approved, suspended, closed.** Clear pages; no data requests made for them.
7. Every page `noindex` (P3-3), names from P3-3.

**Tests.** Routing guards per status; `ApiPortalData` with mocked `fetch`; the request form
validation; the invite flow (preview → accept) with mocked calls; chips from `interpreted`.

**Acceptance.** Signed out: only the landing page, sign-in, request access and the invite
preview; no API data calls. Pending: the pending page. Active member: search, map and
listing pages from the API. Arabic and English, phone width, iPhone Safari layout (`100svh`).

**Out of scope.** Favourites, saved searches, ID check, owner names (Phase 4).

---

### P3-7. One Worker for `/` and `/admin`

**Goal.** One build and one Worker serve the members' app at `/`, the back office at
`/admin`, the GIS workspace at `/admin/map`, the API at `/api`, and one copy of the basemap.

**Files you may change.** `apps/web/vite.config.ts` (`base: "/admin/"`),
`apps/web/src/App.tsx` (router `basename="/admin"`, workspace at `map`),
`apps/portal/vite.config.ts`, `apps/api/wrangler.jsonc`, `apps/api/src/index.ts`,
`scripts/build-preview.mjs`, `package.json` scripts, `apps/web/public/_headers`,
`docs/DEPLOYMENT.md`, `e2e/*` and `playwright.config.ts` (new paths), `scripts/basemap/
file-budget.test.mjs`.

**Tasks.**

1. **Build layout.** One output directory (for example `dist/`): the portal build at the root,
   the back office build under `admin/`, and `apps/web/public` (basemap, data, `_headers`,
   `robots.txt`, icons) once at the root. A script assembles it; `wrangler.jsonc` points
   `assets.directory` at it.
2. **Routing.** Static files are served directly. Deep links: `/admin/...` must return the back
   office's `index.html`, everything else the portal's. Workers Assets' single-page fallback
   serves one `index.html`, so route `/admin` and `/admin/*` through the Worker
   (`run_worker_first`) and answer missing admin paths with `ASSETS.fetch` of
   `/admin/index.html`. Check the current Workers Assets docs: if exclusion patterns let
   `/admin/assets/*` skip the Worker, use them (each Worker run counts against 100,000 a day).
3. **Workspace move.** The current `apps/web` index route (the GIS workspace) moves to
   `/admin/map` for staff (`staff_read`), with its links, E2E and docs updated.
4. **Headers.** `_headers` keeps the CSP, adds `noindex`, and allows `connect-src` for the
   Neon Auth URL (read from the build, not hard-coded, if the SDK needs it). With one origin
   the apps call `/api` on the same origin; `WEB_ORIGINS` (CORS) stays for local development.
5. **Budget.** Keep the file count under 20,000 per version; update the file-budget test.
6. **Docs.** `docs/DEPLOYMENT.md`: the new layout, the build command, and the owner's deploy
   steps (section "Owner actions").

**Tests.** E2E paths updated (`/admin/map` for the workspace); a unit test of the Worker's
admin fallback with a fake `ASSETS`; the file-budget test.

**Acceptance.** `pnpm build:preview` produces one directory; `wrangler dev` (reviewer) serves
`/`, `/admin`, `/admin/listings/<id>` on reload, `/admin/map`, `/api/v1/...`; E2E passes.

**Owner actions.** Create the R2 buckets, set `DATABASE_URL` with `wrangler secret put`, set
Neon Auth origins, deploy with their own Wrangler login. Each needs the owner's yes.

---

### P3-8. Closed pilot: runbook and bootstrap

**Goal.** Everything the owner needs to run the closed pilot safely, written and scripted. You
run nothing live.

**Files you may change.** New `docs/PILOT.md`, new `apps/api/scripts/bootstrap-admin.sql`,
`HANDOFF.md`, the handoff record.

**Tasks.**

1. `bootstrap-admin.sql`: takes the owner's email as a `psql` variable (`:'email'`), sets that
   existing user row (created by the owner's first sign-in) to `admin`/`active`, writes a
   `user_events` row (`access_changed`, actor null, reason "bootstrap"), refuses (raises) if
   an active admin already exists or the user doesn't exist. Idempotent and in a transaction.
2. `docs/PILOT.md`, in order, each step marked **Owner** and with a check after it:
   - Create a Neon branch for the pilot; apply `001`–`003` (and `004` if P3-4 added it);
     load the geography (`apps/api/scripts/load-geography.mjs`).
   - Create the R2 buckets; set the Worker secrets; set Neon Auth origins.
   - Build and deploy the preview (`pnpm deploy:preview`).
   - Sign in once, run `bootstrap-admin.sql`, check `/admin`.
   - Invite the pilot team (supervisor, editors, observer), then a handful of agents and
     members; the pilot area (one neighbourhood) entered by the team.
   - Test list on a real iPhone (Safari) and an Android phone, Arabic and English: sign-in,
     request access, invite accept, search, listing page, GPS corner, review, suspension.
   - Rollback: how to suspend everyone but the admin, and how to roll back a deploy.
   - What to watch: Worker requests per day against 100,000, Neon compute hours, R2 usage.

**Acceptance.** The reviewer can follow `PILOT.md` against a local database and `wrangler dev`
without guessing a step.

---

### Gate G1: Phase 3 review

Stop here. Return the deliveries P3-2 … P3-8. The reviewer applies them in order, runs every
check in section 5 including database tests and E2E, fixes problems, and reports to the owner.
Phase 4 starts after the owner's go.

---

### P4-1. Favourites, saved searches, alerts

The API already has favourites, saved searches, notifications (in-app inbox) and the daily
saved-search job. Web Push is deferred in the contract.

- **Contract (first):** migration `005_push.sql`: `push_subscriptions` (user, endpoint unique,
  keys, created, last success); routes `PUT /me/push-subscriptions` and
  `DELETE /me/push-subscriptions` (`member`); VAPID public key as a variable, private key as a
  secret (owner sets it). Document them.
- **API:** the daily job sends Web Push for `instant` and daily matches (RFC 8291 encryption
  with Web Crypto). A dependency is allowed only if it runs on Workers without Node APIs and is
  free; name it and why, or implement with Web Crypto. Expired endpoints (404/410) are deleted.
- **Members' app:** heart on cards and listing pages; favourites page; save the current search
  with an alert choice; saved searches page; inbox with unread count; push opt-in with a clear
  explanation (iPhone needs the app added to the home screen: say so).
- **Acceptance:** database tests for the new routes; unit tests for the push payload; the
  inbox works without push.

### P4-2. ID verification and owner names

The API has `/uploads/id`, `/me/id-verification`, the supervisor routes and
`POST /parcels/:id/owners` (`verified`, logged, `RATE_LIMITS.ownerNameParcels`).

- **Members' app:** ID check page (upload up to the contract's limit, status, expiry); on a
  parcel page, "Show owners" for verified members with the reason field, the daily limit left,
  and the logged-view notice.
- **Back office:** ID checks queue for supervisors (documents viewer through the private
  route, approve or reject with a reason, never one's own).
- **Acceptance:** no owner name reaches anyone below `verified`; every view logged; tests for
  the limit and the log.

### P4-3. Trust and moderation

- **Contract:** `listing_reports` (listing, reporter, reason code, note, status, decided
  by/at); `POST /listings/:id/report` (`member`, one open report per user and listing, rate
  limit constant); `GET /manage/reports` and `POST /manage/reports/:id/decision`
  (`supervisor`).
- Agent badge on cards and listing pages from `agentVerified` and the agency's `verified`.
- Duplicate warning in the review queue: another listing within 30 m with the same category
  and area within 10 % (a query, shown to the supervisor; never automatic rejection).
- **Acceptance:** database tests; the review queue shows reports and duplicates.

### P4-4. Members' app filters and nearby places

- Drawn search area with `terra-draw` (same version as `apps/web`), sent as the contract's
  `polygon`.
- Distance filter (`near` + `radiusM`) from a point the member picks or their location.
- Landmark filter and nearby places from the static files already shipped
  (`/data/businesses.geojson`, the place index); computed in the browser, no new route.
- Instalments: a contract change if `listingSchema` lacks a payment plan for listings (projects
  have `paymentPlan`); add `paymentPlan` to listings the same way, with migration and filter
  only if the owner agrees (stop and ask).
- **Acceptance:** each filter round-trips through the URL form (`listingQueryToParams`).

### P4-5. Back office field tools

- Snapping to neighbouring parcels' edges and corners while drawing (tolerance in pixels).
- Slope for a parcel from the terrain tiles (mean and max %, shown in the editor, not stored
  unless the contract adds a field).
- A building from the basemap as a listing's unit (`building-units`, existing contract).
- Bulk import of parcels as drafts from GeoJSON (and CSV with WKT), with a validation report
  (outside region, overlaps, missing fields) before anything is written.
- **Acceptance:** unit tests for snapping, slope and the import validator.

### P4-6. Offline editing: decision note only

Write `docs/decisions/offline-editing.md`: what field teams need, options (none, read-only
cache, queued edits with conflict handling), cost and risk on the $0 stack, and a
recommendation. **Build nothing**; the owner decides.

---

### P5-1. Price index

- **Contract:** migration with `price_index` (period month, level `sub_district` or
  `neighbourhood`, area code, purpose sale or rent, median price per m² in USD, listing count);
  computed by the daily job for the previous month; a cell with fewer than 5 listings is not
  published. Route `GET /insights/price-index?level=&purpose=&from=&to=` (`member`, cached).
- **Members' app:** a map layer (choropleth by neighbourhood) and a trend chart per area.
  Use SVG drawn in code unless the owner approves a chart library.
- **Acceptance:** database tests for the aggregation (medians, the 5-listing rule).

### P5-2. Projects

- **Contract:** project phases (name, expected date, status), unit availability (exists),
  progress photos (media on the project), payment plans.
- **Back office:** project editor with phases and units; **members' app:** project page with
  availability and progress.

### P5-3. Dashboards and exports

- `GET /manage/stats` (`staff_read`): counts by status, area, agent, review time. No owner
  names, no personal data.
- Back office dashboard for observers and supervisors; CSV export in the browser of what the
  screen shows (never owner names, phones or emails).

### Gate G2: final review

Return P4 and P5 deliveries. The reviewer checks everything as in G1.

---

## 5. Checks (run them in Mode A; the reviewer runs them all)

From the repository root (pnpm workspace):

| Check              | Command                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------- |
| Install            | `pnpm install --frozen-lockfile` (or `pnpm install` if you added a dependency)              |
| Types              | `pnpm typecheck`                                                                            |
| Unit tests         | `pnpm test`                                                                                 |
| Build              | `pnpm build`                                                                                |
| Basemap tests      | `pnpm run test:basemap`                                                                     |
| API database tests | `pnpm -C apps/api db:up` then `pnpm -C apps/api test:db` (local Docker PostGIS; never Neon) |
| E2E                | `pnpm e2e`                                                                                  |
| Handoff            | `pnpm run test:handoff` and `pnpm run format:handoff`                                       |
| Formatting         | `pnpm exec prettier --check <changed files>`                                                |

Browser checks (Mode A, or the reviewer): Arabic and English, phone width 375 and 430 px and
desktop, the browser console without errors, each role in the back office.

---

## 6. `CHANGES.md` format (one per packet)

```
# <packet id>: <title>

Base: <previous packet or 242587c>. Mode: A or B.

## What the reviewer must check first
- <the riskiest change, the thing you are least sure of>

## Contract changes
- <schema / route / migration changes, or "none">

## Files
- <path>: what changed and why (one or two lines each)

## Deleted
- <path> (or "none"); every path also in DELETE.txt

## Decisions and doubts
- <every choice this plan left open, and anything you were unsure of>

## Checks
- <each command from section 5: passed / failed (with the error) / not run (why)>

## Owner actions this packet needs
- <or "none">
```

Describe the code exactly as delivered. The reviewer compares each line with the code.

---

## 7. Not in this plan (Phase 6, when money exists)

Workers Paid, a custom domain, satellite or sub-metre imagery under a licence, email and
SMS/WhatsApp alerts, commute-time search, a lawyer's review, paid packages. Don't build or
prepare them; mention them only if a task can't be done without one (then stop and ask).

---

## 8. What the reviewer checks at each gate (so you know the bar)

1. The delivery applies cleanly in order; `DELETE.txt` matches; no file outside the packet's
   list without a reason.
2. Every check in section 5 passes, including database tests and E2E.
3. Every route has the documented access level; refusals return the documented code; no
   owner name, phone, email or ID image reaches a role that may not see it.
4. Every SQL statement matches the migrations; seeds and fixtures load; migrations apply in
   order on an empty local database.
5. Every interface string exists in Arabic and English; RTL layout and phone widths work;
   loading, empty, error and disabled states exist.
6. `CHANGES.md` matches the code; the contract document matches the code.
7. No secrets, no debug code, no `any`, no unexplained dependency, no paid service.
8. The handoff record states what was really verified and what wasn't.
