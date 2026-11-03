# Handoff: 2026-11-03, live pilot preview on the SAAE account; sign-in fixed, admin approval

Branch: `p3/g1-fixes-qg85x2` (was `6181c81`). Author/agent: Claude Code (Anthropic), at the
owner's request, on the owner's Windows clone.

## Changes

Live setup (owner-approved in chat, not in git):

- Neon project `GIS` (`curly-silence-09545399`), branch `pilot-v1` (`br-red-dream-bamiiklc`):
  Neon Auth (Better Auth) with sign-up by email, "Verify at Sign-up" **off**, trusted domain
  `https://damascus-gis-preview.saae-syria.workers.dev`. Migrations 001–005 and the geography
  applied (149 admin areas, 28 `realestate` tables, 124 catalog items, PostGIS 3.6.4).
  Two Neon Object Storage buckets: `media` (`public_read`) and `private-media` (`private`).
- The preview Worker `damascus-gis-preview` now runs on the **SAAE Cloudflare account**
  (`bec0f4a042e5f6ed2cde11b86bf0a105`, owner's choice), not the Double H account. Secrets
  `DATABASE_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` are set; last version
  `bbc0f0ca-a8ca-4fa9-b4a6-efe5ed56fd90`. Wrangler used a separate login for that account.
- The owner's account `obadasha33@gmail.com` is the active admin (`bootstrap` event logged).

Code:

- R2 is not enabled on either Cloudflare account, so media use Neon Object Storage:
  `apps/api/src/v1/s3-bucket.ts` (new, with tests) implements the API's `Bucket` (put, get,
  delete, list) over the S3 API with `aws4fetch` (new dependency, signing only). Neon has no
  `start-after`, so the adapter filters listings itself. `src/index.ts` uses R2 bindings when
  present, otherwise the S3 settings. `wrangler.jsonc`: SAAE account, pilot `NEON_AUTH_URL`,
  storage vars and `MEDIA_BASE_URL`; no `r2_buckets`. Types regenerated.
- Sign-in was broken for everyone: Neon Auth signs tokens with its host as `iss`
  (`https://ep-…neon.tech`, without `/neondb/auth`), and `verifyToken` demanded the full URL,
  so every signed-in call answered 403. `apps/api/src/auth.ts` now accepts both.
- The portal hid that failure: a refused `/me` looked like "signed out", so the form did
  nothing. `SignInPage.tsx` now says `account_unavailable` when Neon Auth accepted the
  password but the account did not load.
- Owner's decision: approval by an admin, not by an email code. The code step is gone from the
  sign-up page and `lib/auth.ts`; access requests and invitations no longer require
  `emailVerified` (`apps/api/src/v1/access.ts`). New accounts stay `pending` until approved in
  Users or Join requests.
- Pending accounts: the header badge showed the raw key `roles.null`; it now shows the
  status. The landing page offered "Sign in" to a signed-in pending user; it now links to
  the status page. The back office dashboard no longer shows the sample-data notice on the API.
- `docs/PILOT.md` (storage, secrets, no email code) and `docs/api/realestate.md` updated.

## Verification

Run on 2026-11-03:

- `pnpm typecheck`; `pnpm test`: 356 passed (ui 4, shared 58, api 111, portal 38, web 145).
- `test:db` on PGlite + PostGIS (Docker Desktop still broken on this laptop): 170 of 178
  passed, including every access-route test. The 8 failures are all the lock-race tests in
  `catalog.db.test.ts`, which need concurrent connections that PGlite does not have; record
  50 ran them on real PostGIS. Catalog code is unchanged here.
- Live storage check with the adapter on both buckets: put, list (with `startAfter`), get,
  delete; anonymous read 200 on `media`, 403 on `private-media`.
- `pnpm build:preview` with `MEDIA_BASE_URL`; deployed. Live: `/` and `/admin` 200 with
  `X-Robots-Tag: noindex, nofollow`, `connect-src 'self'` (Neon only in `img-src` for
  photos), `/healthz/db` ok, `/api/auth/get-session` 200.
- In the owner's Chrome with the owner's own session: before the fix `/api/v1/me` 403; after
  it 200, the pending row was created, the pending and request-access pages rendered, then
  after the bootstrap `/admin`, Users, Join requests and Invitations loaded (all API calls 200) and `/sign-in` went straight to the map as admin. Arabic, desktop width only.

Not run: a fresh sign-up of a second account (no email code) end to end, English, phone
widths, real iPhone/Android, E2E suite, uploads through the Worker, Gate GD.

## Risks and next steps

- Without email verification anyone can sign up with any address; the address is not proven.
  The admin's approval is the only gate, and an invitation link accepted with a matching
  (unproven) email activates without further review. Approve only people you know.
- Password reset still emails a code from Neon's shared sender; set custom SMTP before real
  users. "Allow Localhost" is still on for the pilot branch's auth.
- The old preview on the Double H account (`damascus-gis-preview.double-h-design.workers.dev`)
  still serves `main` `eb4cf94`; nothing removed it.
- Next: the owner tries a second sign-up and approves it; real phones; Gate GD; the pilot data.
