# GIS: Closed Pilot Runbook

This runbook guides the platform owner through bootstrapping, deploying, testing, and operating the closed pilot for **GIS**, its clients’ map and its back office. This is the v4 pilot; the platform remains invitation-only.

Every step below is an **Owner** action (never performed automatically by AI workers). Each step contains an exact check command to verify success before proceeding to the next step.

---

## 1. Environment & Stack Overview

- **Stack:** Free-tier architecture ($0 budget stack):
  - Cloudflare Workers (100,000 requests/day free allowance) + Workers Static Assets
  - Neon Serverless PostgreSQL (Free tier, PostGIS enabled)
  - Neon Object Storage for photos and documents (5 GB per project on the Free plan); R2 when
    the Cloudflare account has it enabled
  - Workers AI (`@cf/meta/llama-3.1-8b-instruct` free allowance)
  - OpenAerialMap & OCHA COD-AB administrative boundaries
- **Security & Privacy:** Strictly closed platform. Every page serves `<meta name="robots" content="noindex, nofollow">` and HTTP header `X-Robots-Tag: noindex, nofollow`. Public search and unauthenticated data access are prohibited.

---

## 2. Pilot Execution Steps

### Step 1: Database Setup & Geography Ingestion

**Owner** action:

1. In the Neon Console, create a dedicated branch for the pilot (e.g. `pilot-v1`).
2. Apply migrations in sequential foreign-key order:

```bash
psql "$DATABASE_URL" -f apps/api/migrations/001_shared_map.sql
psql "$DATABASE_URL" -f apps/api/migrations/002_realestate.sql
psql "$DATABASE_URL" -f apps/api/migrations/003_access.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/migrations/004_v4_model.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/migrations/005_catalog.sql
```

3. Load the official OCHA administrative boundary polygons (governorates, districts, sub-districts, neighbourhoods):

```bash
node apps/api/scripts/load-geography.mjs "$DATABASE_URL"
```

Run it from the repository root after `pnpm install` (it uses the API's `pg` package). It
expects `Loaded the region and 149 admin areas.`

**Check:**

- [ ] Run the check query:

```bash
psql "$DATABASE_URL" -c "SELECT count(*) AS total_areas FROM realestate.admin_areas; SELECT count(*) AS tables FROM information_schema.tables WHERE table_schema = 'realestate';"
```

Expected result: `total_areas` = 149 and 28 tables in the `realestate` schema (after `005`).
The added tables are `settings` and `catalog_items`. The catalog migration includes the seed;
do not replace it with invented opportunity records. If `001`–`003` are already applied,
review the existing schema and apply only `004` and `005`, each after owner approval.
Take a recoverable branch/backup before an existing database is changed.

---

### Step 2: Storage, Secrets & Auth Configuration

**Owner** action:

1. Storage. R2 is not enabled on the account, so media use Neon Object Storage on the pilot
   branch (`apps/api/src/v1/s3-bucket.ts`). On that branch, create two buckets: `media`
   (`public_read`: listing photos and attachments) and `private-media` (`private`: ID
   documents, authority documents and staff-only media). The endpoint, region, bucket names and
   `MEDIA_BASE_URL` (`<endpoint>/media`) are variables in `apps/api/wrangler.jsonc`. Create a
   Neon credential with the scopes `storage:read` and `storage:write`; its `token_id` and
   `s3_secret_access_key` are shown once. With R2 instead, bind `MEDIA` and `PRIVATE_MEDIA`
   under `r2_buckets`; R2 bindings take precedence.
2. Configure the Worker secrets for the preview environment:

```bash
cd apps/api
wrangler secret put DATABASE_URL --env preview
# Enter the Neon connection pooler string (postgres://...neon.tech/neondb?sslmode=require)
wrangler secret put S3_ACCESS_KEY_ID --env preview
# Enter the credential's token_id
wrangler secret put S3_SECRET_ACCESS_KEY --env preview
# Enter the credential's s3_secret_access_key
```

`NEON_AUTH_URL` is not a secret: it is a variable in `apps/api/wrangler.jsonc`. Check that it names
the branch this pilot uses. The browser never calls it: the Worker forwards `/api/auth/*` to it, so
the session cookie stays first-party on Safari.

3. In the Neon Console, under Auth settings for that branch:
   - Turn on sign-up with email and leave "Verify at Sign-up" **off**. New accounts are not
     checked by an email code: each starts `pending`, and an admin or supervisor approves it in
     the back office (Users or Join requests) (owner's decision, 2026-11-03). Approve only people
     you know; the email address itself is not proven.
   - Neon Auth signs tokens with its host as `iss` (without `/neondb/auth`); the API accepts
     both forms.
   - Add the Worker preview origin to the trusted domains:
     `https://damascus-gis-preview.<your-subdomain>.workers.dev`
   - Before real users: set custom SMTP. Neon's shared sender is for getting started.

**Check:**

- [ ] Run secret verification check:

```bash
cd apps/api && wrangler secret list --env preview
```

Expected result: `DATABASE_URL`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` are listed.

---

### Step 3: Build & Deploy Unified Worker

**Owner** action:

1. Set `MEDIA_BASE_URL` to the HTTPS address of the **public photos** bucket when building
   the unified preview. Use the same address in the Worker preview vars. The build passes it
   to both apps and adds only its origin to CSP `img-src`. Do not expose the private bucket
   or put its address in `MEDIA_BASE_URL`. Until configured, leave photos out of the pilot.
2. From the repository root, build the unified distribution (portal at root `/`, back office at `/admin`, shared basemap/data at root):

```bash
pnpm deploy:preview
```

**Check:**

- [ ] Verify HTTP response headers and status:

```bash
curl -I https://damascus-gis-preview.<your-subdomain>.workers.dev/
curl -I https://damascus-gis-preview.<your-subdomain>.workers.dev/admin
```

Expected result: HTTP 200 OK, `X-Robots-Tag: noindex, nofollow`, and a Content-Security-Policy with
`connect-src 'self'`. The browser never calls Neon directly: sign-in goes through `/api/auth/*` on this
origin, so `*.neon.tech` must **not** appear in the policy.

---

### Step 4: First Sign-In & Administrator Bootstrap

**Owner** action:

1. Open `https://damascus-gis-preview.<your-subdomain>.workers.dev/sign-in?mode=signUp` in a browser.
2. Create an account with the owner's email address (there is no email code). The app's
   first signed-in call (`GET /api/v1/me`) creates the owner's `pending` row in `realestate.users`;
   the page then says the account is waiting for approval. That is expected.
3. Promote the owner user to active system administrator:

```bash
psql "$DATABASE_URL" -v email='owner@example.com' -f apps/api/scripts/bootstrap-admin.sql
```

**Check:**

- [ ] Verify administrator status and audit log:

```bash
psql "$DATABASE_URL" -c "SELECT id, email, role, status FROM realestate.users WHERE role = 'admin'; SELECT user_id, kind, reason FROM realestate.user_events WHERE reason = 'bootstrap';"
```

- [ ] Navigate to `/admin`: verify the GIS back office loads without access errors.

---

### Step 5: Team, catalog, contacts and real opportunities

**Owner** actions, approved separately before real people or data are added:

1. Invite the pilot staff through `/admin/invitations`: a supervisor, field editors and an
   observer. Invite only verified licensed agents and the small approved client group. Check
   each invite's email, role and agency before sharing its link.
2. As supervisor, review `/admin/categories`: bilingual labels, subtype parents, standards,
   colours, order and filter visibility. Confirm investment forms with a qualified reviewer.
   Codes in fixed lists cannot be added or hidden; editable codes are hidden, never deleted.
3. As admin, set the verified team phone and WhatsApp in `/admin/settings`, in E.164 format.
   Clear a number rather than using a fictional contact. Supervisor, observer and agent
   accounts must be refused on this page.
4. Enter a few sourced opportunities using [PILOT_DATA.md](PILOT_DATA.md). In the parcel
   editor, check the outline, legal class, cadastral identifiers and verified source. Keep
   uncertainty visible; a traced outline is not a legal survey.
5. Check the agent's `/admin/listings/new` flow: choose published land or draw their own,
   enter the offer and contact, attach photos and the staff-only authority document, then
   send for review. The supervisor checks the outline, source and authority before approving.
6. Publish only independently reviewed opportunities. A listing's publication does not
   publish its draft parcel: separately approve/publish the outline when justified, or keep
   the approximate pin and warning. Use a client account to check the map and detail page.

**Check:**

- [ ] Verify active parcels and listings count in the pilot area:

```bash
psql "$DATABASE_URL" -c "SELECT status, count(*) FROM realestate.parcels GROUP BY status; SELECT status, count(*) FROM realestate.listings GROUP BY status;"
```

---

### Step 6: Mobile Device QA Checklist (iPhone & Android)

**Owner** action:

Conduct end-to-end verification across iOS Safari (iPhone) and Chrome (Android) in both Arabic and English:

- [ ] **Sign-in & Access Request:**
  - Visitor visits `/`: sees landing page with map visual, name, and subtitle; no listings or counts leaked.
  - Visitor creates an account, enters the emailed code, then submits the request access form with phone `+963...` and reason (10+ characters).
  - Status updates to `/pending` with option to withdraw request.
  - Forgot password: the emailed code sets a new password.
  - Reload after signing in, on iPhone Safari too: still signed in.
  - `/admin` while signed out: a prompt that leads to `/sign-in?next=/admin`, and back after signing in.
- [ ] **Invitation Acceptance:**
  - Open invite link (`/invite/<token>`): displays inviter name, assigned role, and expiry date.
  - Sign in or create an account with the invited email and accept: promotes user to active role and redirects to search.
  - Another email: refused with a message.
- [ ] **Contact Reveal:**
  - On a listing page, "Show phone number" gives a number that can be tapped to call.
- [ ] **Map & Search Experience:**
  - Verify Arabic RTL layout and English LTR alignment.
  - Two-finger pan and pinch zoom on MapLibre canvas without page bounce (`100svh`).
  - Search natural language query (e.g. `شقة للبيع في المزة`): chips appear for interpreted filters and can be cleared with `(x)`.
  - Tap property card: opens details page (`/listings/:id`) showing the offer, source reference, deadline, terms, photos and approximate outline. Private owners’ names must never appear.
- [ ] **Field GPS Corner Tracker:**
  - In `/admin/parcels`, click "Add corner from GPS" on a mobile device.
  - Confirm GPS collection keeps readings with accuracy ≤10 m and averages 3+ samples before adding the corner.
- [ ] **Supervisor Review & Four-Eyes Enforcement:**
  - Editor cannot approve their own submitted listing.
  - Supervisor approves listing; listing becomes visible to members.
- [ ] **Catalog and team settings:**
  - Add a permitted subtype and verify it appears in the clients’ filters after refresh.
  - Observer and editor can read categories; neither can save or reorder them.
  - A fixed list cannot gain or hide codes. Hiding a used editable code requires confirmation.
  - Two editors using the same version: one succeeds and the stale request gets `conflict`;
    no partially reordered list or missing history rows.
  - Team numbers persist after reload and are the fallback on an opportunity without agent
    contact. Call and WhatsApp links use only the intended number.
- [ ] **Agent flow and privacy:**
  - An agent sees published outlines plus their own drafts, never other agents’ drafts or
    private owner details. Sending without authority is refused.
  - A member, observer and agent cannot read staff-only authority documents.
  - Compare Arabic and English on a real iPhone and Android device against the approved
    design boards. Verify keyboard/focus, map gestures, photo viewer and sign-in persistence.
- [ ] **Administrative Controls & Suspension:**
  - Admin suspends a user with a mandatory reason; open invitations issued by or sent to that user are revoked.
  - Suspended user is denied access immediately on all authenticated routes.

---

## 3. Rollback & Emergency Procedures

### Emergency User Suspension (Lockdown)

**Owner** action to immediately restrict access to administrators only:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
BEGIN;
  WITH suspended AS (
    UPDATE realestate.users
    SET status = 'suspended', updated_at = now(), version = version + 1
    WHERE status = 'active' AND role <> 'admin'
    RETURNING id, role
  )
  INSERT INTO realestate.user_events
    (user_id, kind, from_role, to_role, from_status, to_status, reason, actor_id)
  SELECT id, 'access_changed', role, role, 'active', 'suspended', 'emergency lockdown', NULL
  FROM suspended;

  UPDATE realestate.invitations
  SET status = 'revoked', revoked_at = now()
  WHERE status = 'open';
COMMIT;
"
```

**Check:**

Every suspension is written to `realestate.user_events` with the reason `emergency lockdown`, so each
person can be restored one by one from `/admin/users`. Pending accounts have no role and stay pending.

- [ ] Verify all non-admin users are suspended:

```bash
psql "$DATABASE_URL" -c "SELECT role, status, count(*) FROM realestate.users GROUP BY role, status;"
```

### Deploy Rollback

**Owner** action to roll back a problematic Worker deployment:

```bash
cd apps/api
wrangler rollback --env preview
```

Or redeploy a known stable git commit:

```bash
git checkout <stable-commit-hash>
pnpm deploy:preview
```

---

## 4. Quotas & Metrics to Watch ($0 Stack Budget)

Monitor resource usage regularly during the pilot to stay well within free tier limits:

1. **Cloudflare Workers Requests:**
   - **Limit:** 100,000 requests / day across all Workers.
   - **Watch:** Cloudflare Dashboard -> Workers & Pages -> `damascus-gis-preview` -> Metrics.
   - **Protection:** Static assets (`/basemap/*`, `/data/*`, JS/CSS bundles) are served directly by Workers Assets without invoking Worker CPU time. Member routes utilize edge caching with `max-age=60`.
2. **Neon PostgreSQL Compute & Storage:**
   - **Limit:** 1 GB storage per project (since 2026-10-02), 100 compute hours / month on Free Tier.
   - **Watch:** Neon Console -> Project -> Usage.
   - **Protection:** Connection pooling enabled; pooling queries via `@neondatabase/serverless` HTTP driver. Auto-suspend set to 5 minutes of inactivity.
3. **Neon Object Storage:**
   - **Limit:** 5 GB per project on the Free plan; heavy use may be throttled (`503 SlowDown`).
   - **Watch:** Neon Console -> branch Overview -> Project panel -> Object storage.

---

## 5. Local dry run (reviewer, no owner accounts)

What can be checked without the owner's Neon branch, Cloudflare token or phones, and how. Last
run on 2026-11-01 (handoff record 42).

1. `pnpm -C apps/api db:up` starts the local PostGIS (Docker, `127.0.0.1:54329`). Create a
   separate database and run step 1's commands against
   `postgres://postgres:postgres@127.0.0.1:54329/<database>`, then step 4's
   `bootstrap-admin.sql` after inserting a `pending` user by hand (a stand-in for sign-up), and
   section 3's lockdown.
   If Windows reserves the default port, use `GIS_TEST_DB_PORT` for the verified local
   container port and set `TEST_DATABASE_URL` to that same loopback port/database for tests.
   The continuation run used `55432`; this is a local test setting, not a live Neon address.
   Before resetting an existing container, the helper checks its image and exact loopback
   binding and refuses mismatches. It does not silently replace or remove a container.
   The migrations are not listed in the script: the helper reads `apps/api/migrations` and
   applies every file in number order. It refuses a folder with a gap in the numbers, a
   repeated number or a file that is not a migration, before it touches the database, and it
   prints each file with its checksum so a change between runs is visible. Once the migrations
   are applied it checks that the objects migrations 008–012 create are there.
   The helper and the database tests share one guard: the URL must use `postgres://` or
   `postgresql://` on a loopback host (`127.0.0.1`, `localhost`, `::1`) with the database
   `gis_test`. Query parameters and fragments are rejected because the driver can otherwise
   override the validated host or port.
2. `pnpm build:preview`, then `wrangler dev --env preview` from a throwaway copy of
   `apps/api/wrangler.jsonc` **without** the `ai` binding and `account_id` (Workers AI always
   runs remotely and needs `CLOUDFLARE_API_TOKEN`). Check step 3's headers on
   `http://127.0.0.1:8787`.
3. What a local run cannot show: the data routes answer `503 setup_required` without
   `DATABASE_URL`, and the Neon HTTP driver cannot reach a local PostGIS, so `/api/v1/*` with
   data, sign-in (`/api/auth/*` needs Neon Auth), R2 uploads and the smart search are checked
   only on the owner's preview deployment (steps 2–6).

## 6. V4 acceptance and device record

Prepared on 2026-11-02. A passing local suite is not approval to start the live pilot.

| Check                                           | Status / required evidence                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| V4-1–V4-6                                       | Existing commits through `d5569f1`; inherited checks are in records 43–48.                                     |
| V4-7                                            | Categories, ordering, history, role restrictions and team settings; current results are in the latest handoff. |
| V4-8                                            | This runbook and the real-data guide are prepared; no real opportunity entered.                                |
| Gate GD / design boards                         | Reference located in Claude; its contents timed out, so visual comparison is not verified.                     |
| Real iPhone Safari, Arabic and English          | Not run: no real device attached. Mobile Chromium emulation is separate evidence.                              |
| Real Android, Arabic and English                | Not run: no real device attached.                                                                              |
| Real Neon Auth, emails, cookies and JWT         | Not run: requires the owner’s configured preview and accounts.                                                 |
| Live migrations, R2, deployment and pilot users | Not performed; each remains a separate owner-approved operation.                                               |
| Gate G2                                         | Owner review required, including the above gaps.                                                               |
| V4-9                                            | Deferred until the pilot is accepted and the owner explicitly approves cleanup. No drop migration applied.     |

For every real-device run, record date, device/OS/browser versions, language, account role,
steps, result and screenshot/issue reference here or in a new handoff. Never claim a device
passed based on an emulated viewport. Do not import real ownership data until privacy and
role checks on the live preview pass.

### Continuation verification, 2026-11-02

The real local Docker PostGIS suite now passes: 177 tests, including queued edit/reorder
races in both orderings, history/no-partial-write checks and independent-list progress.
The test server was PostgreSQL 17.5 / PostGIS 3.5 on loopback port 55432. This closes the
previous PGlite-only database evidence gap, not the live Neon or physical-device checks.

The referenced design artifact was located at
[GIS redesign: map, filters, categories](https://claude.ai/artifact/HqGRDfVEtH3b1nBc71UBFd).
Its content failed to load during this review. A matching title is not proof of a completed
board comparison; Gate GD remains open. Do not replace the reference with implementation
screenshots or infer owner acceptance.

The catalog manager reports a successful save/reorder separately from a failed catalog
refresh. It retains the saved result, refreshes the table and shows a localized warning;
users are not prompted to repeat a committed write as though it failed. Network/malformed
service errors in the back-office client use the existing service-unavailable error.

## 7. Nightly backup and restore (UX-16)

`.github/workflows/backup.yml` runs at 02:00 UTC: it dumps the pilot database in pg_dump's
custom format, encrypts the dump with the passphrase, and keeps it as a 30-day GitHub Actions
artifact. Nothing is stored on Cloudflare or Neon.

Owner setup (these are secrets, so only the owner adds them):

1. GitHub → repository → Settings → Secrets and variables → Actions:
   `BACKUP_DATABASE_URL` = the Neon connection string (the direct host, not the pooler; pg_dump
   needs a session), `BACKUP_PASSPHRASE` = a long random passphrase kept somewhere safe.
2. Run the workflow once with **Run workflow**, then download the artifact and check it decrypts.
   An untested backup is not a backup.

Restore into a fresh Neon branch or a local database; never over the live one without the owner:

```bash
gpg --decrypt damascus-YYYY-MM-DD.sql.gpg > damascus.sql
psql "postgres://…" -c 'create schema if not exists public'
pg_restore --no-owner --no-privileges --dbname "postgres://…" damascus.sql
```

After a restore, confirm `select count(*) from users` and `select count(*) from parcels` match the
time of the dump, then run `pnpm --filter @damascus/api test:db` against the restored copy before
pointing anyone at it. The dump holds personal data (names, phones, requests): delete local copies
after a drill. A backup is a copy, not a retention policy — the owner decides how long to keep each
artifact before the 30-day expiry.
