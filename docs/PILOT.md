# Damascus Property Atlas: Closed Pilot Runbook

This runbook guides the platform owner through bootstrapping, deploying, testing, and operating the closed pilot for the **Damascus Property Atlas** (أطلس دمشق العقاري) and **Atlas Console** (أطلس — لوحة الإدارة).

Every step below is an **Owner** action (never performed automatically by AI workers). Each step contains an exact check command to verify success before proceeding to the next step.

---

## 1. Environment & Stack Overview

- **Stack:** Free-tier architecture ($0 budget stack):
  - Cloudflare Workers (100,000 requests/day free allowance) + Workers Static Assets
  - Neon Serverless PostgreSQL (Free tier, PostGIS enabled)
  - Cloudflare R2 (10 GB storage free tier)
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

Expected result: `total_areas` = 149 and 26 tables in the `realestate` schema (after `003`).

---

### Step 2: Storage, Secrets & Auth Configuration

**Owner** action:

1. In the Cloudflare Dashboard, create two R2 buckets:
   - `damascus-media-preview` (public listing photos and attachments)
   - `damascus-private-preview` (private ID documents and legal records)
2. Configure the Worker secret for the preview environment:

```bash
cd apps/api
wrangler secret put DATABASE_URL --env preview
# Enter the Neon connection pooler string (postgres://...neon.tech/neondb?sslmode=require)
```

`NEON_AUTH_URL` is not a secret: it is a variable in `apps/api/wrangler.jsonc`. Check that it names
the branch this pilot uses. The browser never calls it: the Worker forwards `/api/auth/*` to it, so
the session cookie stays first-party on Safari.

3. In the Neon Console, under Auth settings for that branch:
   - Turn on sign-up with email, and "Verify at Sign-up" with **Verification code**.
   - Add the Worker preview origin to the trusted domains:
     `https://damascus-gis-preview.<your-subdomain>.workers.dev`
   - Before real users: set custom SMTP. Neon's shared sender is for getting started.

**Check:**

- [ ] Run secret verification check:

```bash
cd apps/api && wrangler secret list --env preview
```

Expected result: `DATABASE_URL` is listed as configured.

---

### Step 3: Build & Deploy Unified Worker

**Owner** action:

1. From the repository root, build the unified distribution (portal at root `/`, back office at `/admin`, shared basemap/data at root):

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
2. Create an account with the owner's email address and enter the code from the email. The app's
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

- [ ] Navigate to `/admin`: verify Atlas Console loads without access errors.

---

### Step 5: Team Invitations & Pilot Area Onboarding

**Owner** action:

1. From `/admin/invitations`, issue invitations to the pilot staff:
   - 1 Data Supervisor (`supervisor`)
   - 2 Field Editors (`editor`)
   - 1 Observer (`observer`)
2. Issue invitations to initial pilot participants:
   - 2–3 Approved Real Estate Agents (`agent`), associating their verified agency.
   - 5–10 Client Members (`member`).
3. Have field editors trace the designated pilot neighbourhood (e.g. Al-Mezzeh or Old City):
   - Record parcels with legal class (Mulq, Amiri, Waqf), zoning, and ownership shares (out of 2400).
   - Enter listings associated with the traced parcels and submit for review.
4. Data supervisor reviews and approves submitted listings at `/admin/review`.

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
  - Tap property card: opens details page (`/listings/:id`) showing verified rights, legal shares, and approximate location.
- [ ] **Field GPS Corner Tracker:**
  - In `/admin/parcels`, click "Add corner from GPS" on a mobile device.
  - Confirm GPS collection keeps readings with accuracy ≤10 m and averages 3+ samples before adding the corner.
- [ ] **Supervisor Review & Four-Eyes Enforcement:**
  - Editor cannot approve their own submitted listing.
  - Supervisor approves listing; listing becomes visible to members.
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
3. **Cloudflare R2 Storage & Operations:**
   - **Limit:** 10 GB storage / month, 1,000,000 Class A operations, 10,000,000 Class B operations.
   - **Watch:** Cloudflare Dashboard -> R2 -> Overview -> Metrics.

---

## 5. Local dry run (reviewer, no owner accounts)

What can be checked without the owner's Neon branch, Cloudflare token or phones, and how. Last
run on 2026-11-01 (handoff record 42).

1. `pnpm -C apps/api db:up` starts the local PostGIS (Docker, `127.0.0.1:54329`). Create a
   separate database and run step 1's commands against
   `postgres://postgres:postgres@127.0.0.1:54329/<database>`, then step 4's
   `bootstrap-admin.sql` after inserting a `pending` user by hand (a stand-in for sign-up), and
   section 3's lockdown.
2. `pnpm build:preview`, then `wrangler dev --env preview` from a throwaway copy of
   `apps/api/wrangler.jsonc` **without** the `ai` binding and `account_id` (Workers AI always
   runs remotely and needs `CLOUDFLARE_API_TOKEN`). Check step 3's headers on
   `http://127.0.0.1:8787`.
3. What a local run cannot show: the data routes answer `503 setup_required` without
   `DATABASE_URL`, and the Neon HTTP driver cannot reach a local PostGIS, so `/api/v1/*` with
   data, sign-in (`/api/auth/*` needs Neon Auth), R2 uploads and the smart search are checked
   only on the owner's preview deployment (steps 2–6).
