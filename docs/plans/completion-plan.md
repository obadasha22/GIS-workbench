# Damascus Property Atlas: completion plan (Gate G1 close-out, Phase 4, Phase 5, Gate G2)

> **Superseded on 2026-11-01 by [v4-plan.md](v4-plan.md)** (plan v4). Its Phase 4 and 5
> packets are cancelled; its G1 close-out, rules and checks carry over into the v4 plan.

Repository: `obadasha22/GIS`. Written 2026-11-01 by the reviewer (Claude Code) for the
implementing AI (you). It replaces the Phase 3 plan
([phase-3-plan.md](phase-3-plan.md)) from Gate G1 on; that plan's packets P3-2 … P3-8 are done
and its rules still hold where this plan repeats them.

Read first, in this order: `AGENTS.md`, `HANDOFF.md` and its latest record,
`docs/PROJECT_BRIEF.md`, `docs/PLATFORM_PLAN.md` (version 3, sections 4, 5 and 7),
`docs/api/realestate.md`, then this plan in full. If this plan and the code disagree, the code
is the fact and this plan may be wrong: stop and say where (section 0.4).

Roles: **you** build; the **reviewer** runs every check, fixes what is needed and gives the
owner a verdict at each gate; the **owner** (Obada) decides everything marked **Owner** and is
the only one who deploys, runs live SQL, creates buckets or pushes `main`.

---

## 0. How to work with this plan

### 0.1 Order and gates

| Order | Packet                                                                            | Depends on | Branch               |
| ----- | --------------------------------------------------------------------------------- | ---------- | -------------------- |
| 0     | G1-F Close Gate G1 (review fixes, PR, pilot dry run)                              | P3-8       | `p3/g1-fixes-qg85x2` |
| —     | **Gate G1: owner says go** (section 3.6)                                          | G1-F       | —                    |
| 1     | P4-1 Favourites, saved searches, inbox, Web Push                                  | G1         | `p4/1-alerts`        |
| 2     | P4-2 ID verification and owner names                                              | P4-1       | `p4/2-id-check`      |
| 3     | P4-3 Trust: reports, badges, duplicates                                           | P4-2       | `p4/3-trust`         |
| 4     | P4-4 Members' app: drawn area, distance, landmarks                                | P4-3       | `p4/4-filters`       |
| 5     | P4-5 Back office field tools                                                      | P4-4       | `p4/5-field-tools`   |
| 6     | P4-6 Offline editing: decision note only                                          | P4-5       | `p4/6-offline-note`  |
| —     | **Gate G1.5: reviewer checks Phase 4** (no owner stop unless a finding needs one) | —          | —                    |
| 7     | P5-1 Price index                                                                  | Phase 4    | `p5/1-price-index`   |
| 8     | P5-2 Projects: phases, progress, availability                                     | P5-1       | `p5/2-projects`      |
| 9     | P5-3 Dashboards and exports                                                       | P5-2       | `p5/3-dashboards`    |
| —     | **Gate G2: final review** (section 6)                                             | P5-3       | —                    |

Each packet branch starts from the previous packet's branch tip (a chain, like Phase 3). After
the owner merges a packet into `main`, the next branch is rebased on `main`; never stack work
on history that is already merged.

### 0.2 Two working modes

- **Mode A (repository and shell):** one branch per packet, run section 7's checks, paste
  their real result into `CHANGES.md` and the handoff record. Push a packet branch only when
  the owner said so in chat; never push `main`.
- **Mode B (a zip, no shell):** you can't run anything. Write code that typechecks by reading
  the types; say in `CHANGES.md` which checks you could not run. Deliver `<packet>-delivery.zip`
  with the **full content** of every changed or added file at its repository path (no diffs,
  no "rest unchanged"), `DELETE.txt` (one path per line, may be empty) and `CHANGES.md`. Each
  delivery is cumulative on the previous one.

### 0.3 What every packet ends with

1. Code, tests and the contract document, in one or more clear commits.
2. A final commit that updates `HANDOFF.md` and adds **exactly one** new record
   `docs/handoffs/<date>-<n>-<topic>.md` (template `docs/HANDOFF_TEMPLATE.md`, the three
   headings `## Changes`, `## Verification`, `## Risks and next steps` non-empty), linked from
   `HANDOFF.md` as `(docs/handoffs/<file>.md)`. Earlier records are never edited. The
   pre-push hook (`.githooks/pre-push`, `scripts/check-handoff.mjs`) enforces this.
3. `CHANGES.md` (section 8), in the delivery zip (Mode B) or pasted in the pull request body
   (Mode A). Don't commit `CHANGES.md` to the repository.

### 0.4 Stop and ask (don't guess)

Stop and ask one clear question, with the option you recommend, when:

- a task needs a decision not written here, in `docs/PLATFORM_PLAN.md` or in section 9;
- a task needs a dependency not named in this plan;
- a task needs a secret, an account, a deployment, a live database or a dashboard;
- the code contradicts this plan;
- (Mode B) a file you must change is not in the zip.

---

## 1. Starting point (checked by the reviewer on 2026-11-01)

### 1.1 Branch and commits

Branch `p3/g1-fixes-qg85x2`, on top of `main` `4bc00e6` (plan v3):

| Commit    | What                                                                         |
| --------- | ---------------------------------------------------------------------------- |
| `242587c` | P3-1 six roles, account status, access contract (pull request #11, open)     |
| `5061d52` | P3-2 satellite, hybrid and population removed                                |
| `343827e` | P3-3 names, `noindex`, «أ» icon                                              |
| `41af902` | P3-4 access routes, member cache, `shares_offered`, map roles from the users |
| `cabfa61` | P3-5 back office on the API, users/invitations/requests, GPS corners         |
| `3dfde02` | P3-6 members' app on the API, landing page, auth pages, smart-search chips   |
| `fdefc6c` | P3-7 one Worker: `/`, `/admin`, `/admin/map`, `/api`                         |
| `3bbf569` | P3-8 `docs/PILOT.md`, `bootstrap-admin.sql`, record 39                       |
| `b5eff00` | G1 review fixes (section 1.2); record 40 in the commit after it              |

Only `p3/contract-access` (`242587c`) exists on GitHub; the branch names `p3/4-api-access` …
`p3/8-pilot` in record 39 were local only. This branch carries the whole chain.

### 1.2 What the G1 review already fixed (in the G1 fixes commit)

- **Sign-in rebuilt on Neon Auth's SDK** (`@neondatabase/auth` `0.7.0-beta`, exact pin, both
  apps): email and password sign-up with a verification code, sign-in, forgotten password by
  code (`apps/portal/src/lib/auth.ts`, `SignInPage.tsx`). The back office has no sign-in page
  of its own any more; `/admin` sends a signed-out user to `/sign-in?next=/admin` and reads the
  shared session (`apps/web/src/lib/auth.ts`, `session.tsx`).
- **Auth proxy** (`apps/api/src/index.ts`): `/api/auth/*` is forwarded to `NEON_AUTH_URL` so
  the session cookie is first-party (Safari blocks it on Neon's domain). Only the needed headers
  and `__Secure-neon-auth*` cookies go up; `Domain` is stripped from returned cookies;
  `Cache-Control: no-store`; `503 setup_required` without `NEON_AUTH_URL`. `NEON_AUTH_URL` is
  a variable in `wrangler.jsonc`, not a secret. Documented in `docs/api/realestate.md`.
- The browser exchanges the session for a 15-minute JWT kept in memory, renewed one minute
  before expiry, sent as `Authorization: Bearer`.
- `run_worker_first` excludes `/admin/assets/*` (built files skip the Worker; each Worker run
  counts against 100,000 a day).
- `build:preview` builds both apps with `VITE_API_URL=/api/v1` (one origin).
- Access routes and their database tests extended (`access.ts`, `access.db.test.ts`); listing
  page shows the phone after "Show phone number"; `PILOT.md` updated for code-based sign-up,
  trusted domains and custom SMTP.
- `pnpm-workspace.yaml`: `allowBuilds` pinned `core-js@3.50.0` but the lockfile now has
  `3.51.0`; a clean `pnpm install` failed ("Ignored build scripts"). Fixed to
  `core-js@3.51.0: false`.

### 1.3 Check results at the start of this plan

On this branch, in the reviewer's Linux container (Node 22, pnpm 11.10):

- `pnpm install --frozen-lockfile`: passed (after the `allowBuilds` fix).
- `pnpm typecheck`: passed. `pnpm test`: 292 tests passed (shared 53, portal 24, api 91,
  web 124). `pnpm build`: passed. `pnpm run test:basemap`: passed. `pnpm run test:handoff`:
  passed. `pnpm build:preview`: passed.
- `pnpm -C apps/api test:db` (local Docker PostGIS): 149 tests in 12 files passed.
- `pnpm e2e`: 28 passed (desktop and mobile Chromium). The container's preinstalled Chromium
  differs from the build Playwright 1.64.1 expects, so it ran with a
  `launchOptions.executablePath` override in a throwaway config outside git (section 7).
- Not run anywhere yet: `wrangler dev` with a real Neon Auth branch, a real iPhone or Android,
  any deployment.

### 1.4 Where things are

- Contract: `packages/shared/src/realestate/` (`people.ts`, `api.ts` with `ACCESS_LEVELS`,
  `LEVEL_ROLES`, `hasAccess`, `API_ERRORS`, `RATE_LIMITS`; `workflow.ts`; `listing.ts`;
  `parcel.ts`; `search.ts`; `common.ts`), fixtures in `packages/shared/fixtures/`, prose in
  `docs/api/realestate.md`.
- API: `apps/api/src/index.ts` (auth proxy, `/api/v1`, old map API at `/api`, assets and SPA
  fallback, Cron), `src/v1/app.ts` mounts the route files in `src/v1/` (`access.ts`,
  `listings.ts`, `parcels.ts`, `me.ts`, `media.ts`, `contact.ts`, `manage-*.ts`, `users.ts`,
  `daily.ts`, `smart.ts`, `cache.ts`). Migrations `001`–`003` (files only; never applied to
  Neon by an agent). `apps/api/migrations` holds the migrations and the local database applies
  the whole folder in order: **every new migration is numbered with the next one** or the
  database tests won't see it.
- Members' app: `apps/portal` at `/`. Data through `PortalData` (`src/data/types.ts`), with
  `ApiPortalData` (`src/data/api.ts`) and the sample implementation (`src/data/index.ts`);
  session in `src/data/session.tsx`; pages in `src/pages/`.
- Back office: `apps/web` at `/admin` (Vite `base: "/admin/"`, router `basename`), GIS
  workspace at `/admin/map`. Data through `BackOffice` (`src/admin/data/`), sample
  `SampleBackOffice` (`store.ts`) and `ApiBackOffice` (`api.ts`); pages listed with their
  access level in `src/admin/pages.ts` (`ADMIN_PAGES`); every new page is added there.
- Static data shared by both apps (`apps/web/public/data/`): `businesses.geojson` (270 KB),
  `search-index.json` (1.6 MB), `damascus-rif-neighbourhoods.geojson` (580 KB), admin areas.
  Terrain: `apps/web/basemap/terrain.pmtiles`, Terrarium encoding, WebP, zoom 5–11, unpacked
  to `/basemap/terrain/` at build.
- Routes the API already has for Phase 4 (don't rebuild them): `GET/PUT/DELETE
/me/favourites[/:listingId]`, `GET/PUT/DELETE /me/saved-searches[/:id]`,
  `GET /me/notifications`, `POST /me/notifications/read`, `POST /uploads/id` (multipart
  `file`, ≤ `ID_IMAGE_MAX_BYTES`), `GET/POST /me/id-verification`,
  `GET /manage/id-verifications`, `GET /manage/id-verifications/:id/documents/:n`,
  `POST /manage/id-verifications/:id/decision`, `POST /parcels/:id/owners`,
  `GET /manage/owner-views`, `GET/PUT /manage/units[/:id]`, project units. The daily job
  (`daily.ts`) already writes `saved_search_match` notifications.

---

## 2. Rules (all packets)

### 2.1 Hard rules (breaking one fails the packet)

- **Never** deploy, run SQL on Neon, apply a migration anywhere but the local test database,
  create R2 buckets, change Cloudflare or Neon settings, push or merge `main`. Write them as
  **Owner** steps instead.
- **$0 only, no self-hosting.** Workers Free, Neon Free, R2 free tier, Workers AI's free
  allowance, Web Push, OpenAerialMap, open data.
- **No secrets** in code, docs, tests or logs. `.env`, `.dev.vars` stay out of git. VAPID
  private key, `DATABASE_URL` and the like are `wrangler secret put` steps for the owner.
- **No invented facts** about real people or organisations; sample data stays "Sample …" with
  `example.org` emails.
- **Don't touch** `prototypes/`, `apps/web/public/basemap/fonts`, tile archives, or another
  packet's files without saying why.
- **Don't reopen decisions**: `docs/PLATFORM_PLAN.md` section 7, plan decisions D1–D6
  (section 2.5), and owner answers recorded in `HANDOFF.md`.
- **Owner names, phones, emails and ID images** never reach a role that may not see them, never
  appear in logs, errors, notifications, push payloads, caches shared between users, exports or
  test snapshots.

### 2.2 Repository rules (`AGENTS.md`)

- Every interface string from the app's `ar.json` and `en.json`; Arabic first, right to left.
- Code and comments in English; short "why" comments; Prettier (`.prettierrc.json`), lines
  wrapped at 100.
- Documentation paths relative, never machine paths (no `C:\Users\…`, no `file:///`).
- The contract changes first in a packet (schemas, `docs/api/realestate.md`, migration), and
  every contract change is listed in `CHANGES.md`.

### 2.3 Code rules

- TypeScript strict. No `any`, `as any`, `@ts-ignore`, non-null assertions on data from the
  network. Types come from the Zod schemas.
- Validate every input with the shared schemas; authorize every route on the server with
  `access(level)` plus record checks (own records, author, inviter, `self_review`). The browser
  hides what a role can't do; the server is the guard.
- SQL parameterized only. Every column you write exists in a migration; every `INSERT` follows
  foreign-key order; state changes that must happen together are one statement (CTE) or one
  transaction, with `version` checks (`409 conflict` on mismatch).
- A new error code: add it to `API_ERRORS`, document it, and add Arabic and English text in
  **every** app that can show it (`admin.errors.*` in the back office, the portal's error keys).
- A new rate limit: a named constant in `RATE_LIMITS`, quoted by name in the docs.
- Mobile first: 375–430 px, iPhone Safari (`100svh`, safe-area insets). Logical CSS (`ms-`,
  `me-`, `start`, `end`). Loading, empty, error and disabled states. `prefers-reduced-motion`.
- Request budget: Workers Free allows 100,000 dynamic requests a day. No polling loops; refresh
  on focus or navigation. Cache member answers with the existing edge cache (`cache.ts`), after
  the access check, never across users for personal data (`/me/*` is `private, no-store`).
- New dependency only when this plan names it, or after the owner's yes. Exact versions.

### 2.4 Mistakes from earlier deliveries (don't repeat them)

1. `INSERT`s naming columns the migration didn't create; seeds in the wrong foreign-key order.
2. Tests using ids the fixtures didn't have.
3. A route rewrite that dropped an existing validation.
4. Docs quoting numbers that weren't in the code (quote `RATE_LIMITS.x`).
5. `CHANGES.md` or a handoff record describing behaviour the code didn't have. Record 39 said
   "E2E tests verified" and gave branch names that never reached GitHub. Write only what you ran.
6. Error codes without translations (a raw key on screen).
7. Owner names leaking through read routes to the observer.
8. A lockfile change without the matching `allowBuilds` entry in `pnpm-workspace.yaml`; CI's
   `pnpm install --frozen-lockfile` fails. After any dependency change, run a clean install.
9. Machine-specific paths in reports (`file:///C:/Users/...`). Use repository-relative paths.
10. A new migration not added to `scripts/local-db.mjs`, so its tests ran against nothing.

### 2.5 Fixed decisions (from the Phase 3 plan; don't reopen)

- **D1.** Editors read and write parties and rights only inside the parcel editor; observers
  and agents never see owner names; no other screen, list, dashboard or export shows them.
- **D2.** Sample mode stays in both apps when `VITE_API_URL` is empty (development, unit
  tests, E2E, demos). Every new data method gets a sample implementation with the same rules.
- **D3.** Neon Auth's own SDK (now `@neondatabase/auth` `0.7.0-beta`), through the `/api/auth`
  proxy; the API verifies the JWT (`src/auth.ts`).
- **D4.** Members' app `/`, back office `/admin`, workspace `/admin/map`, API `/api`, shared
  static files `/basemap`, `/data`.
- **D5.** First administrator by `apps/api/scripts/bootstrap-admin.sql`, run by the owner.
- **D6.** Branch names as in section 0.1.

---

## 3. G1-F: close Gate G1

**Goal.** Phase 3 is reviewable and mergeable: one clean branch, every check run, one pull
request, and a dry run of `docs/PILOT.md` against a local database and `wrangler dev`.

### 3.1 Already done (section 1.2)

The WIP snapshot from the desktop is folded into a real commit with record 40; the
`allowBuilds` pin is fixed.

### 3.2 Tasks left

1. **Database tests and E2E** passed on 2026-11-01 (section 1.3). Re-run both after any
   change in this packet; fix the code, not the test, and say why.
2. **E2E coverage.** The E2E suite covers only the GIS workspace (its dev server runs with
   `VITE_BASE=/`). Add one spec for the members' app in sample mode: the landing page signed
   out, then search and a listing page in the sample session, Arabic and English.
3. **Auth proxy tests** (`apps/api/src/index.test.ts`) exist with four cases
   (`setup_required`; path, query, body and allowed headers; GET without a body; cookie
   `Domain` and `no-store`). Add the missing cases: two `Set-Cookie` headers stay two headers;
   a cookie not named `__Secure-neon-auth*` is not forwarded; a `302` from upstream is passed
   back, not followed.
4. **Token renewal test** in both apps' `lib/auth.ts`: a cached token is reused before
   `exp - 60 s`, renewed after, concurrent callers share one renewal, a failed renewal gives
   `null`, sign-out clears the cache. (Mock the SDK's `token()`.)
5. **Beta SDK risk.** `@neondatabase/auth` is a beta. Keep the exact pin; wrap every SDK call
   in `lib/auth.ts` (the pages never import the SDK) so a later version changes one file per
   app. Write the risk in record 40/41.
6. **Pilot dry run** (Mode A only): follow `docs/PILOT.md` against the local database and
   `pnpm --filter @damascus/api exec wrangler dev` with `.dev.vars` pointing at the local
   database. Neon Auth needs a real Neon branch: if the owner hasn't given one, run every step
   that doesn't need it, mark the rest "not run: needs owner's Neon Auth branch", and fix every
   step of `PILOT.md` you had to guess.
7. **Pull request.** Open one pull request from `p3/g1-fixes-qg85x2` to `main` (only when the
   owner asks), titled "Phase 3: closed platform, API wiring, one Worker, pilot runbook".
   Body: the commit table of section 1.1, the checks with real results, the owner actions,
   and a note that it supersedes pull request #11 (same base commit `242587c`). Never merge.

### 3.3 Reviewer's security checklist for G1

- Every route in `docs/api/realestate.md` has the documented access level (compare the table
  with `access(...)` in each route file).
- The member edge cache: access check before `cache.match` on every cached route; the browser
  gets `private`; `/me/*` never cached.
- No owner name, phone or email in any answer below `editor` (back office) or `verified`
  (members); contact phones only through `POST /listings/:id/contact` (logged, rate-limited).
- Invitation tokens: only the SHA-256 is stored; preview never shows the email; accept
  requires the verified, matching email.
- Auth proxy: no open redirect, no header or cookie beyond the list, nothing cached.
- `_headers`: CSP `connect-src` allows only the same origin (the proxy removed the need for
  Neon's domain); `X-Robots-Tag: noindex, nofollow`; `robots.txt` `Disallow: /`.

### 3.4 Acceptance

All section 7 checks pass (database tests and E2E included, or each gap named with its
reason); one pull request; `PILOT.md` steps reproducible without guessing.

### 3.5 Owner actions

Create a Neon branch for the pilot with Neon Auth enabled (email sign-up, "Verify at Sign-up"
with code, trusted domain = the preview origin, custom SMTP before real users); apply
`001`–`003`; R2 buckets; `wrangler secret put DATABASE_URL --env preview`; check
`NEON_AUTH_URL` in `wrangler.jsonc` names that branch; deploy; sign up; run
`bootstrap-admin.sql`. Each needs the owner's yes, as `docs/PILOT.md` lists.

### 3.6 Gate G1

The reviewer reports to the owner: checks and their results, findings fixed, findings left,
owner actions. Phase 4 starts after the owner's go **in chat**.

---

## 4. Phase 4 packets

Every packet has: goal, contract changes (first), files, tasks, tests, acceptance, out of
scope, owner actions.

### P4-1. Favourites, saved searches, inbox and Web Push

**Goal.** Members keep favourites, save searches with alerts, read an in-app inbox, and
optionally get Web Push. The inbox works without push.

**Contract (first).**

- Migration `004_push.sql` (add to `MIGRATIONS` in `scripts/local-db.mjs`):
  `realestate.push_subscriptions` (`id uuid PK`, `user_id text NOT NULL REFERENCES
realestate.users(id) ON DELETE CASCADE`, `endpoint text NOT NULL UNIQUE CHECK (endpoint ~
'^https://' AND length(endpoint) <= 1000)`, `p256dh text NOT NULL`, `auth text NOT NULL`,
  `created_at timestamptz NOT NULL DEFAULT now()`, `last_success_at timestamptz`,
  `failures smallint NOT NULL DEFAULT 0`), index on `user_id`. At most
  `PUSH_SUBSCRIPTIONS_PER_USER = 5` per user (oldest replaced).
- `people.ts`: `pushSubscriptionInputSchema` (`endpoint` https URL ≤ 1000, `keys.p256dh` and
  `keys.auth` base64url), strict.
- Routes (`member`, `Cache-Control: private, no-store`): `PUT /me/push-subscriptions` (upsert
  by endpoint; the endpoint moves to the caller if another user had it), `DELETE
/me/push-subscriptions` with `{ endpoint }` (204, own only). `GET /push/public-key`
  (`member`) answers `{ key }` from the variable `VAPID_PUBLIC_KEY`, or `503 setup_required`.
- Worker settings: variables `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` (a `mailto:` the owner gives);
  secret `VAPID_PRIVATE_KEY`. Add them to `worker-configuration.d.ts` and `wrangler.jsonc`
  (variables with empty placeholders; never a real private key).
- Update the "Web Push deferred" paragraph of `docs/api/realestate.md`.

**API.**

1. `src/v1/push.ts`: Web Push with **Web Crypto only** (no dependency): VAPID (RFC 8292, an
   ES256 JWT, `aud` = the endpoint's origin, `exp` ≤ 12 h) and `aes128gcm` payload encryption
   (RFC 8291: ECDH P-256, HKDF-SHA-256, one record). Payload is tiny and has no personal data:
   `{ kind, listingId?, savedSearchId?, count? }`; the service worker builds the text from
   translations. `TTL: 86400`, `Urgency: normal`.
2. Answer handling: `201` → `last_success_at`, `failures = 0`; `404`/`410` → delete the row;
   other errors → `failures + 1`, delete at 5. Never log the endpoint (it is a capability URL).
3. **When pushes go out.** The daily job (`daily.ts`) already writes `saved_search_match`
   notifications; after it writes them, send one push per user who has new notifications
   (bounded: at most `PUSH_DAILY_BATCH = 500` users per run, rest next day). For `instant`
   searches: when a listing becomes `active` (`POST /manage/listings/:id/status` in
   `manage-listings.ts`, where `listing_approved` is written today), use
   `executionCtx.waitUntil` to match it against `instant` saved searches (one SQL statement
   using the same matcher as `daily.ts`; reuse it, don't copy it), write the notifications, and
   push. Cap at `PUSH_INSTANT_MAX = 200` per approval. Without the VAPID settings, skip push
   silently and still write notifications.
4. Every notification kind is written today: `listing_approved`, `listing_returned` and
   `inquiry_answered` in `manage-listings.ts`, `inquiry_received` in `contact.ts`,
   `id_verification_result` in `manage-review.ts`, `listing_expiring` and `saved_search_match`
   in `daily.ts`. Don't add writers. After each insert, push through one helper
   (`notifyPush(db, env, userIds)`) run in `waitUntil`, never blocking the answer.

**Members' app.**

1. `PortalData` gains: `favourites()`, `setFavourite(id, on)`, `savedSearches()`,
   `putSavedSearch(id, input)`, `deleteSavedSearch(id)`, `notifications(page)`,
   `markRead(ids)`, `pushKey()`, `putPush(sub)`, `deletePush(endpoint)`; both implementations
   (sample keeps state in memory, same rules).
2. Heart on cards and the listing page (optimistic, rolls back on error, `aria-pressed`).
   Pages `/favourites`, `/saved` (rename, alerts `off`/`daily`/`instant`, delete, open the
   search), `/inbox` (newest first, mark read on open, link to the listing or search). "Save
   this search" on the search page, from the current query (`listingQueryToParams` round trip).
3. Unread count in `Shell.tsx`, loaded on navigation and on `visibilitychange`, never on a
   timer.
4. Push opt-in in `/inbox` settings: explain first, then `Notification.requestPermission()` on
   a tap only. Service worker `apps/portal/public/sw.js` (scope `/`): `push` builds the text
   from a small Arabic/English table **generated at build time from the locale files** (no
   literal strings), `notificationclick` opens the link. On iPhone, push works only from the
   home-screen app (iOS 16.4+): add `manifest.webmanifest` (name, short name, icons from P3-3,
   `display: standalone`, `start_url: /`, `dir: rtl`, `lang: ar`) and say "Add to Home Screen
   first" when `navigator.standalone` is false on iOS. Check `_headers`: the service worker must
   not be cached long (`Cache-Control: no-cache` for `/sw.js`), CSP allows `worker-src 'self'`.
5. All new strings in `ar.json` and `en.json`.

**Tests.** Database tests: push routes (own only, upsert moves endpoint, limit 5, 204, no
`/me` caching); instant matching on approval (match, no match, cap); daily push batch. Unit
tests: RFC 8291 encryption against the test vector in RFC 8291 Appendix A; VAPID JWT shape
and signature verification with the public key; `404/410` deletes; payload has no personal
data. Portal: heart rollback, saved-search round trip, unread count, service worker text table
built from both locales.

**Acceptance.** Inbox, favourites, saved searches work in sample and API mode, Arabic and
English, phone width; push works in Chrome desktop with a local VAPID pair (Mode A) or is
reported "not run"; no push or notification carries a name, phone, email or price text.

**Owner actions.** Generate a VAPID key pair (the packet's `CHANGES.md` gives the command),
`wrangler secret put VAPID_PRIVATE_KEY`, set `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT`.

---

### P4-2. ID verification and owner names

**Goal.** Members verify their ID; supervisors decide; verified members see owners of a parcel
with a reason, a daily limit and an audit log.

**Contract.** None expected: the routes exist. If you need the remaining daily owner-name
views on screen, stop and ask (recommended: add `remainingToday: number` to
`parcelOwnersSchema`, computed from the same count the limit uses). The
`id_verification_result` notification is already written on decision (`manage-review.ts`).

**Members' app.**

1. `/verify` (`member` level, as `/me/id-verification`): document type, up to three images
   (front, back, optional selfie with document only if the schema allows it; it allows 1–3
   keys). Shrink each image in the browser to JPEG ≤ `ID_IMAGE_MAX_BYTES` (canvas, longest side
   ≤ 2000 px, quality steps until it fits), strip metadata by re-encoding, upload each with
   `POST /uploads/id` (multipart `file`), then `POST /me/id-verification` with the keys.
   States: none, pending, approved (expiry date), rejected (reason text by code), expired. Rate
   limit errors in place (`RATE_LIMITS.idUploads`, `idVerificationSubmissions`).
2. Listing page with a parcel: "Show owners" for `verified` users only (others see why and a
   link to `/verify`): reason field (3–200), the logged-view notice, then the owners list
   (names, right type, shares of 2400). Never cache the answer, never put it in the URL,
   clear it on leaving the page.
3. `PortalData`: `idVerification()`, `uploadId(file)`, `submitIdVerification(input)`,
   `parcelOwners(id, reason)`.

**Back office.**

1. Page `id-checks` (`supervisor`) in `ADMIN_PAGES`: queue (pending first), the documents
   through `GET /manage/id-verifications/:id/documents/:n` fetched with the JWT into a `blob:`
   URL (revoked on unmount, never cached, no download button, `referrerpolicy=no-referrer`),
   approve or reject with a reason code and `version`; one's own check refused (`self_review`;
   control disabled with an explanation).
2. Owner-name views (`admin`): `GET /manage/owner-views` filtered by parcel or viewer, for
   audit. Shows viewer, parcel, reason, time; party ids only, no names.
3. `BackOffice` gains `idVerifications`, `idDocument`, `decideIdVerification`, `ownerViews`,
   sample and API implementations.

**Tests.** Image shrink function (pure on a canvas mock: size cap, type); portal guard (only
`verified` sees the button); back office guard (`supervisor`); the documents viewer revokes
its URL; database tests already cover the routes: add one that an owner-names answer is never
stored in the edge cache and one for the daily limit's 429.

**Acceptance.** No owner name reaches anyone below `verified`; every view is logged with its
reason; ID images only through the private route to supervisors and admins.

---

### P4-3. Trust and moderation

**Goal.** Members can report a listing; supervisors decide; badges show verified agents and
agencies; the review queue warns of likely duplicates.

**Contract (first).**

- Migration `005_reports.sql` (+ `local-db.mjs`): `realestate.listing_reports` (`id uuid PK`,
  `listing_id uuid NOT NULL REFERENCES realestate.listings(id)`, `reporter_id text NOT NULL
REFERENCES realestate.users(id)`, `reason text NOT NULL CHECK (reason IN (...))`, `note text
CHECK (length(note) <= 500)`, `status text NOT NULL DEFAULT 'open' CHECK (status IN
('open','upheld','dismissed'))`, `decided_by text REFERENCES realestate.users(id)`,
  `decided_at timestamptz`, `decision_note text CHECK (length(decision_note) <= 500)`,
  `version integer NOT NULL DEFAULT 1`, `created_at timestamptz NOT NULL DEFAULT now()`), a
  partial unique index `(listing_id, reporter_id) WHERE status = 'open'`.
- `listing.ts` or a new `trust.ts`: `LISTING_REPORT_REASONS = ["wrong_price",
"wrong_location", "not_available", "duplicate", "suspected_fraud", "offensive", "other"]`
  (`other` needs a note), `listingReportInputSchema`, `listingReportSchema`,
  `listingReportDecisionSchema` (`decision: "uphold" | "dismiss"`, note, `version`).
  `RATE_LIMITS.listingReports = 10` per user and day.
- Routes: `POST /listings/:id/report` (`member`; listing must be `active`; one open report per
  user and listing → `409 conflict`; `429 rate_limited`; the author can't report their own →
  `403 access_denied`); `GET /manage/reports?status=&page=` (`supervisor`, listing title and
  reason, reporter shown as id and display name only, never email or phone); `POST
/manage/reports/:id/decision` (`supervisor`, version; uphold may move the listing to
  `withdrawn` only through the existing `LISTING_TRANSITIONS`; never decide a report on one's
  own listing → `self_review`). Both write `history`.
- `GET /manage/review` answers `{ listings, parcels }` (`manage-review.ts`, query `REVIEW`).
  Each listing gains `openReports: number` and `possibleDuplicates: id[]`; this is a contract
  change: add a schema for the review answer if none exists, and document it.

**API.** Duplicate query: other `in_review` or `active` listings within 30 m
(`ST_DWithin` on geography) with the same `category` and `deal_type` and `area_m2` within 10 %; computed
in the review route, at most 5 ids; never automatic rejection.

**Apps.** Portal: "Report" on the listing page (reason, note, confirmation, already-reported
state). Badges on cards and the listing page from `agentVerified` and the agency's `verified`
(existing fields), with an explanation tooltip/sheet, no badge when false. Back office: reports
page (`supervisor`) in `ADMIN_PAGES`; in the review page, report count and a duplicates panel
with links (supervisor compares; owner names never shown).

**Tests.** Database: every refusal above with exact status and code; the unique open report;
the duplicate query (30 m, 10 %, category); history rows. Unit: guards, form validation.

**Acceptance.** Reports and duplicates visible in the review queue; nobody below
`supervisor` sees other people's reports.

---

### P4-4. Members' app filters and nearby places

**Goal.** The members' app uses the API's existing `polygon`, `near` and `radiusM` filters and
shows landmarks and nearby places, all computed in the browser from shipped files.

**Tasks.**

1. **Draw an area** with `terra-draw` `1.37.0` and `terra-draw-maplibre-gl-adapter` `1.5.0`
   (the versions `apps/web` uses; add them to `apps/portal/package.json`, then a clean install
   and the `allowBuilds` check). One polygon at a time, closes on the first vertex, edit and
   clear; sent as `polygon` (`searchPolygonSchema`: 4–100 positions, first equal to last,
   error `ring_not_closed`). The schema doesn't refuse self-intersecting rings: refuse them in
   the browser with a message before searching. Touch: tap to add vertices, a "Done" button.
2. **Distance** (`near` + `radiusM`, 100 m–50 km): "Near me" (one `getCurrentPosition`, high
   accuracy off, timeout 10 s, clear denied/unavailable messages) or "Pick on map"; a radius
   slider with steps 250 m, 500 m, 1, 2, 5, 10 km; sort by distance unlocks only with `near`
   (`distance_needs_near`). Show the circle on the map.
3. **Landmark filter**: pick a place from the existing place index (reuse the search index
   reader of `apps/web` through `@damascus/shared` if it is there; otherwise load
   `/data/search-index.json` lazily, only when the picker opens) → sets `near` at the place and
   a default radius of 1 km. The chip says "Within 1 km of <place>".
4. **Nearby places** on the listing page: from `/data/businesses.geojson` (lazy-loaded once,
   cached in memory): the 10 nearest places within 1 km by category (schools, health, worship,
   shops, transport where the data has them), with distance; computed with a pure function
   (haversine), no route.
5. **URL.** Every filter round-trips through `listingQueryToParams` and back; a shared link
   restores the drawn area, the point and the radius.
6. **Instalments.** Listings have no payment plan; projects have `paymentPlan`. Show the
   project's plan on project listings. Adding a listing-level plan is a contract change: **stop
   and ask** (section 9, question 4); don't build it by default.

**Tests.** URL round trip for polygon, near, radius and landmark; nearest-places function;
geolocation error states; polygon validation messages.

**Acceptance.** Each filter works on a phone in Arabic and English and survives a reload; the
search index and businesses file load only when needed (check the network panel).

---

### P4-5. Back office field tools

**Goal.** Faster and more accurate parcel entry in the field.

**Tasks.**

1. **Snapping.** While drawing or editing a parcel, snap a vertex to neighbouring parcels'
   vertices first, then their edges, within 12 px at the current zoom. A pure function
   `snap(point, candidates, tolerancePx, project)` in `src/admin/snapping.ts`; neighbours from
   the parcels already loaded in view (no new route). Use terra-draw's own snapping option if
   `1.37.0` supports a custom snap callback (read its docs and types first); otherwise apply the
   function in the editor's change handler. A toggle to turn it off.
2. **Slope.** For the parcel being edited: read the Terrarium tiles at zoom 11 from
   `/basemap/terrain/` (elevation = R × 256 + G + B / 256 − 32768), decode with
   `createImageBitmap` and an `OffscreenCanvas`, sample the cells inside the polygon, compute
   mean and max slope in percent (Horn's method on the 3×3 neighbourhood, cell size from the
   tile's ground resolution at the parcel's latitude). Show "≈ mean %, max %" with a note that
   zoom 11 cells are about 60–80 m, so small parcels get an approximate value. Not stored
   (no contract field). Pure functions for decode and slope.
3. **A building as the unit.** In the listing editor, "Pick a building on the map": a click on
   the basemap's building layer gives the footprint; create or reuse a `building_units` row
   through the existing routes (`GET/PUT /manage/units`) and set the listing's `unitId`
   (`listing.ts`). Read `building_units` in `002_realestate.sql` for the exact fields first.
4. **Bulk import of parcels as drafts.** Upload GeoJSON (Polygon/MultiPolygon features) or CSV
   with a WKT column; parse in the browser; a validation report before anything is written:
   outside the region (`damascus-rif-union.geojson`), invalid or self-intersecting rings,
   overlaps with existing parcels or within the file, area outside the contract's limits,
   missing required fields. Then write only the valid rows as drafts with `PUT
/manage/parcels/:id` one at a time (new ids from `crypto.randomUUID()`), at most
   `IMPORT_MAX = 200` per run, with progress, stop and a final report (written, refused with
   code). `editor` level. Parcel source `import` (already in `PARCEL_SOURCES`), confidence
   `low` unless the file gives one.

**Tests.** Unit tests for snapping (vertex beats edge, tolerance, no candidates), Terrarium
decode and slope (flat = 0, known plane), the import parser and validator (each error kind),
and the import's cap.

**Acceptance.** All four tools work in sample and API mode; phone width for snapping and
slope; the import never writes an invalid row.

---

### P4-6. Offline editing: decision note only

Write `docs/decisions/offline-editing.md`: what field teams need (from the pilot's notes in
`HANDOFF.md`, if any), the options (none; read-only cache of the work area with a service
worker; queued edits with `version` conflict handling and a review of conflicts), cost and
risk on the $0 stack (storage limits on iPhone, Worker request budget at sync), and a
recommendation. **Build nothing.** The owner decides.

### Gate G1.5 (reviewer)

The reviewer runs section 7 in full on the P4-6 tip, checks section 10, and reports. Phase 5
continues unless a finding needs the owner.

---

## 5. Phase 5 packets

### P5-1. Price index

**Contract (first).**

- Migration `006_price_index.sql` (+ `local-db.mjs`): `realestate.price_index` (`period date
NOT NULL CHECK (extract(day from period) = 1)`, `level text NOT NULL CHECK (level IN
('sub_district','neighbourhood'))`, `pcode text NOT NULL REFERENCES
realestate.admin_areas(pcode)`, `deal_type text NOT NULL CHECK (deal_type IN
('sale','rent'))`, `category text NOT NULL` (the listings' categories), `median_usd_m2
numeric(12,2) NOT NULL`, `listing_count integer NOT NULL CHECK (listing_count >= 5)`,
  `computed_at timestamptz NOT NULL DEFAULT now()`, primary key `(period, level, pcode,
deal_type, category)`).
- Which listings count: `sale` and `rent` listings that were `active` at any time during the
  month (from `status_events`), with `price_usd` and `admin_area`. A listing's `admin_area` is
  its smallest area; roll up to the sub-district through `admin_areas.parent_pcode`. Price per
  m² = `price_usd / (area_m2 × coalesce(shares_offered, 2400) / 2400)`, because `area_m2`
  stays the whole property when shares are offered; rent per month (`rent_period = 'year'`
  divided by 12). One median per cell with `percentile_cont(0.5)`. Cells with fewer than
  `PRICE_INDEX_MIN_LISTINGS = 5` listings are not stored. Exclude the top and bottom 1 % per
  cell only if the cell has ≥ 100 listings (document it).
- The daily job computes the previous month when it is missing (idempotent: `INSERT … ON
CONFLICT DO UPDATE`), and recomputes the previous month on days 1–3 to catch late
  approvals.
- Route `GET /insights/price-index?level=&dealType=&category=&from=&to=` (`member`, cached by
  `cache.ts` for a day after the access check), answer schema in `search.ts` or a new
  `insights.ts`.

**Members' app.** A "Prices" map layer (choropleth over `damascus-rif-neighbourhoods.geojson`
or the sub-districts by `pcode`, a sequential palette with a legend, grey "not enough
listings" for missing cells), a trend chart per area drawn as SVG in code (no chart library
unless the owner approves), and a short note that the index is computed from the platform's
own listings, not from official records.

**Tests.** Database: median correctness on fixtures, the 5-listing rule, month boundaries,
idempotent rerun, deal type and category separation, shares offered, yearly rent. Unit:
palette classes, chart scales.

### P5-2. Projects: phases, progress, availability

**Contract (first).** Migration `007_project_phases.sql` (+ `local-db.mjs`):
`realestate.project_phases` (`id`, `project_id` FK, `name_ar`, `name_en`, `expected_date`,
`status` in `planned`/`in_progress`/`done`/`delayed`, `position`, `version`, audit columns as
other tables). Progress photos reuse `media` with `owner_type = 'project'` (exists). Unit
availability exists (`UNIT_AVAILABILITY`). Routes `PUT/DELETE
/manage/projects/:id/phases/:phaseId` at `agent` level with the same own-record check as
`PUT /manage/projects/:id/units/:unitId` (`manage-projects.ts`); phases in the answers of
`GET /manage/projects/:id` and of the members' `GET /projects/:id` (`member`, edge-cached). `paymentPlan` stays text.

**Back office.** Project editor: phases (add, reorder, status), units (existing), progress
photos (existing upload flow, `owner_type = 'project'`).

**Members' app.** Project page: stage, delivery date, phases timeline, units availability
summary and table (available/reserved/sold counts, sizes, floors), progress photos, payment
plan text.

**Tests.** Database tests for the phase routes (own only for agents, versions, order);
portal rendering of a project with and without phases.

### P5-3. Dashboards and exports

- `GET /manage/stats?from=&to=` (`staff_read`): counts of listings by status, area and
  category; parcels by status; median and 90th-percentile review time; listings per agent
  (agent display name and id only). No owner names, no phones, no emails. Cached a few minutes
  per caller level.
- Back office dashboard page `stats` (`staff_read`) in `ADMIN_PAGES` with tiles and SVG charts;
  the existing `Dashboard.tsx` (what waits for this user) stays.
- CSV export of what the screen shows, built in the browser (UTF-8 with BOM so Excel opens
  Arabic; formula-injection guard: prefix `=`, `+`, `-`, `@` cells with `'`). Never owner
  names, phones or emails.

**Tests.** Database test that the stats answer has no personal fields (schema `.strict()`);
unit tests for the CSV writer (BOM, quoting, injection guard).

---

## 6. Gate G2: final review

The reviewer applies or checks out P4-1 … P5-3 in order, runs section 7 in full (database
tests and E2E included), checks section 10, fixes problems, and reports to the owner with a
verdict per packet. The owner decides merges, the pilot's second round and Phase 6.

---

## 7. Checks

From the repository root (pnpm workspace, Node 22, pnpm 11):

| Check            | Command                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Install          | `pnpm install --frozen-lockfile` (after a dependency change: `pnpm install`, then the frozen install must pass)                 |
| Types            | `pnpm typecheck`                                                                                                                |
| Unit tests       | `pnpm test`                                                                                                                     |
| Build            | `pnpm build`                                                                                                                    |
| One-Worker build | `pnpm build:preview`                                                                                                            |
| Basemap tests    | `pnpm run test:basemap`                                                                                                         |
| Database tests   | `pnpm -C apps/api db:up` then `pnpm -C apps/api test:db` (Docker PostGIS on `127.0.0.1:54329`; never Neon)                      |
| E2E              | `pnpm e2e`                                                                                                                      |
| Handoff          | `pnpm run test:handoff` and `pnpm run format:handoff`                                                                           |
| Formatting       | `pnpm exec prettier --check <changed files>`                                                                                    |
| Local Worker     | `pnpm --filter @damascus/api exec wrangler dev` after `pnpm build:preview` (Mode A, when the packet changes routing or headers) |

Notes:

- If pnpm refuses to run scripts with "Ignored build scripts", the `allowBuilds` list in
  `pnpm-workspace.yaml` doesn't match the lockfile: fix the list (never pass
  `--dangerously-allow-all-builds`).
- In a container without a running Docker daemon, start it (`dockerd &`) before `db:up`, or
  report the database tests as not run.
- If Playwright can't find its browser build but another Chromium is installed, run E2E with a
  throwaway config outside git that spreads `playwright.config.ts` and sets
  `use.launchOptions.executablePath` in each project. Don't commit it or change the pinned
  Playwright version.
- Browser checks (Mode A or the reviewer): Arabic and English, 375 px, 430 px and desktop, no
  console errors, each role.
- CI (`.github/workflows/verify.yml`) runs the handoff check, unit tests, types, build,
  basemap and handoff tests; it does **not** run database tests or E2E.

---

## 8. `CHANGES.md` format (one per packet)

```
# <packet id>: <title>

Base: <previous packet branch and commit>. Mode: A or B.

## What the reviewer must check first
- <the riskiest change, the thing you are least sure of>

## Contract changes
- <schemas, routes, error codes, rate limits, migrations; or "none">

## Files
- <path>: what changed and why (one or two lines each)

## Deleted
- <path> (or "none"); every path also in DELETE.txt

## Decisions and doubts
- <every choice this plan left open, and anything you were unsure of>

## Checks
- <each command from section 7: passed (with counts) / failed (with the error) / not run (why)>

## Owner actions this packet needs
- <or "none">
```

Describe the code exactly as delivered; the reviewer compares every line with the code.

---

## 9. Owner decisions still open (with the recommended default)

1. **Editors and owner names (D1).** Keep D1 (editors see names only in the parcel editor).
2. **Beta sign-in SDK.** Keep `@neondatabase/auth` `0.7.0-beta` pinned for the pilot; move to
   its first stable version in a small packet when it ships.
3. **Owner-names remaining count (P4-2).** Add `remainingToday` to the owners answer.
4. **Instalments on listings (P4-4).** Not now; project listings show the project's plan.
5. **Chart library (P5-1, P5-3).** None; SVG in code.
6. **Merging Phase 3.** One pull request from `p3/g1-fixes-qg85x2` to `main`, superseding
   pull request #11.

An answer from the owner is recorded in `HANDOFF.md` in the next push and becomes fixed.

---

## 10. What the reviewer checks at every gate

1. The branch (or delivery) applies cleanly in order; no file outside the packet without a
   reason; `DELETE.txt` matches.
2. Every section 7 check passes, database tests and E2E included, or each gap is named.
3. Every route has the documented access level; refusals return the documented status and
   code; no owner name, phone, email or ID image reaches a role that may not see it; nothing
   personal in caches, logs, notifications, push payloads or exports.
4. Every SQL statement matches the migrations; migrations apply in order on an empty local
   database; every migration is in `local-db.mjs`; seeds and fixtures load.
5. Every interface string exists in Arabic and English; RTL and phone widths work; loading,
   empty, error and disabled states exist.
6. `CHANGES.md`, the contract document and the handoff record match the code.
7. No secrets, no debug code, no `any`, no unexplained dependency, no paid service; the
   `allowBuilds` list matches the lockfile.
8. Request budget: no polling, cached member answers, Worker runs skipped for built files.

## 11. Not in this plan (Phase 6, when money exists)

Workers Paid, a custom domain, licensed satellite or sub-metre imagery, email and
SMS/WhatsApp alerts, commute-time search, a lawyer's review, paid packages. Don't build or
prepare them; mention one only if a task can't be done without it (then stop and ask).
