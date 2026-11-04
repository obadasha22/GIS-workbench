# Handoff: 2026-11-04 UX production packets on `obada/ux-production`

Branch: `obada/ux-production`, based on `p3/g1-fixes-qg85x2`. Author/agent: Buffy (Freebuff).
Nothing pushed, deployed, migrated or written to the live Neon database in this work.

## Changes

Every remaining packet of `docs/plans/ux-production-plan.md` is implemented, in order. Commits:

- `d14c603` UX-7 — cadastral reference search: `parcelReference` in the smart-search parser,
  `parcelNumber` and `cadastralZone` query fields, folded SQL in `sql.ts`, a removable chip and
  auto-selection of the single match in `apps/portal/src/pages/SearchPage.tsx`, docs and tests.
- `3043843` UX-8 — availability and legal-class filter sections; the rooms section is hidden for
  land and the quick-filter count follows the new sections; ar/en locale strings.
- `6e3866d` UX-9 … UX-12 (one commit because the files overlap: `api.ts`, `store.ts`, locales) —
  staff invitations may be `awaiting_approval` after sign-up, with an `invitations.version`
  column so approve/reject is idempotent; new admin routes `POST /invitations/:id/approve|reject`
  and `GET /me/invitation`; new `apps/api/src/v1/insights.ts` with `GET /contact-reveals`,
  `POST /contact-reveals/follow-up` and `GET /dashboard`; migration
  `apps/api/migrations/006_ux_production.sql`; the web back office gained `InterestedPage`, a
  `Dashboard` action grid, approve/reject on `InvitationsPage`, email badges and `tel:` links on
  the access-request and user pages; the portal's `PendingPage` explains the awaiting-approval
  state. UX-14 comments landed here too.
- UX-15 — `apps/portal/src/App.tsx` lazy-loads `SearchPage` and `ListingPage` behind a
  `Suspense` spinner, so MapLibre and the basemap code no longer load on the landing, sign-in,
  pending, invite or request-access pages. Measured in `apps/portal` build: `index` 260.86 kB
  (80.71 kB gzip), `SearchPage` 36.92 kB (10.78 kB gzip), `ListingPage` 20.15 kB (6.57 kB gzip);
  the map library sits in a chunk behind those two. Skeleton result cards on the search page came
  with Group C.
- UX-13 — Cloudflare Turnstile on sign-up. `apps/api/src/index.ts` verifies the token against
  siteverify before forwarding `POST /api/auth/sign-up/email` when `TURNSTILE_SECRET` is set: no
  token or a rejected token is `403 turnstile_failed`, an unreachable Cloudflare is
  `503 storage_unavailable`, and the token is stripped from the forwarded body. Unset secret
  leaves the proxy exactly as before. `apps/portal/src/components/Turnstile.tsx` loads the
  widget only when `VITE_TURNSTILE_SITE_KEY` is set and only on the sign-up form; the token is
  single use, so a failed attempt remounts the challenge. New locale key `auth.errors.turnstile_failed`.
- UX-16 — `.github/workflows/backup.yml` (nightly encrypted `pg_dump`, 30-day artifact) and a
  new section 7 in `docs/PILOT.md` with the owner's secret setup, the restore commands into a
  fresh branch and the post-restore checks.

## Verification

- `pnpm test` — shared 58, API 117 (5 new Turnstile proxy tests), portal 38, web 146 pass.
- `pnpm typecheck` — shared, API, portal and web pass.
- `pnpm build` — every workspace builds; portal chunk sizes above.
- Turnstile behaviour is unit-tested against a stubbed fetch (accept, missing token, rejected
  token, unreachable, no secret configured). The real widget and Neon's reaction to a real token
  are **not** verified: that needs the owner's site key and secret.
- Not run: database tests (`pnpm --filter @damascus/api test:db`, including the new
  `insights.db.test.ts` and the staff-invitation block) because Docker Desktop is not running on
  this machine. Migration 006 is therefore unexecuted anywhere.
- Playwright E2E ran locally: 45 passed, 1 failed. The failure was a real UX-8 regression in the
  test, not the app: the legal-class section added a second "وقف" checkbox, so the map test's
  unscoped `getByRole("checkbox", { name: /وقف/ })` hit a strict-mode violation. The locator is
  now scoped to the owner section and the test passes on desktop and mobile Chromium. The new
  UX-17 tests (list collapse, search-this-area bbox, empty states, legend) and the 375/390/430/1280
  px screenshots are still not written: no visual check of the new pages was made.
- Not verified on a real iPhone or Android, in Safari/Firefox, or on the live preview.

## Risks and next steps

- Migration 006 changes `invitations` constraints and adds columns. It was checked by reading,
  not by applying: run it on a scratch Neon branch first, then the DB suite, before the pilot
  database. The trigger `contact_reveals_append_only` is dropped on purpose (the follow-up mark
  updates a row); the comment in the migration explains it.
- The Turnstile gate is off until both keys exist, which is safe but means the pilot's sign-up
  form is currently unprotected. Owner: create the widget for the preview and production hosts,
  add `TURNSTILE_SECRET` as a Worker secret and `VITE_TURNSTILE_SITE_KEY` as a build variable.
- UX-16 stays dormant until the owner adds `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` in
  GitHub Actions and runs the workflow once; an untested backup is not a backup.
- UX-17 is the one packet left incomplete: the existing suite now runs clean, but the new
  coverage (list collapse, search-this-area bbox, empty states, legend) and the device-width
  screenshots still need a browser session.
- UX-18 remains owner-only: custom domain and DNS, SMTP sender, Arabic privacy/terms text, turn
  off "Allow Localhost" on `pilot-v1`, delete the old Double H preview Worker, apply migration
  006 and deploy the preview.
- Nothing here changes the built-in sample mode, the basemap tests or the existing API contracts
  except the documented invitation `version` field and the new routes in
  `docs/api/realestate.md`.
