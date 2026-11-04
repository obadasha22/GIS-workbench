# Handoff: 2026-11-04, the UX production work is live on the pilot preview

Branch: `obada/ux-production` (was `2da1225`). Author/agent: Claude Code (Anthropic), at the
owner's request ("go go yes, let us finish it today"), on the owner's Windows clone.

## Changes

Live setup (owner-approved in chat, not in git):

- **Migration 006 on Neon `pilot-v1`** (`br-red-dream-bamiiklc`). Auto mode refused to let the
  agent write to the database, so the owner ran it with the agent's WebSocket script, which
  accepts only the `pilot-v1` endpoint. The agent checked first (read-only): constraint names
  matched (`invitations_check`, `invitations_check1`), 006 was not applied, and there were 0
  invitations and 0 contact taps. After it ran, the agent confirmed `invitations_accepted_check`,
  `invitations_revoked_check`, `awaiting_approval` in the status check, `invitations.version`,
  the two follow-up columns, and the trigger `contact_reveals_append_only` now calling
  `contact_reveals_mark_only()`.
- **Preview Worker** `damascus-gis-preview` on the SAAE account: built with
  `pnpm build:preview` (`MEDIA_BASE_URL` = the public `media` bucket), deployed with
  `wrangler deploy --env preview` using the SAAE login. Version
  `b02a873b-5a6c-4a46-825f-b9a097efd8d0` (12 changed files uploaded). Secrets unchanged
  (`DATABASE_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`). `TURNSTILE_SECRET` and
  `VITE_TURNSTILE_SITE_KEY` are not set, so the Turnstile check stays off.

Code: none. This record and `HANDOFF.md` only.

## Verification

Run on 2026-11-04 against `https://damascus-gis-preview.saae-syria.workers.dev`:

- `/`, `/admin`, `/healthz/db` and `/api/auth/get-session` answer 200;
  `X-Robots-Tag: noindex, nofollow`; CSP `connect-src 'self'`.
- Signed out, the new routes refuse with 403 `access_denied`: `GET /api/v1/dashboard`,
  `/contact-reveals`, `/listings/map`, `/me/invitation`, `POST /contact-reveals/follow-up` and
  `POST /invitations/:id/approve`.
- Built-in browser, signed out: the sign-up form shows the new full-name field and no Turnstile
  widget, as expected with the keys unset. The console shows one expected 401 from the
  signed-out session check.
- The branch's own checks are in record 54.

Not run: anything signed in on the live site. Claude in Chrome was disconnected, so the new map
layout, the back office dashboard, the interested-clients page and the invitation approval flow
were not checked against the live API. Not run either: real phones, or a second account's
sign-up end to end.

## Risks and next steps

- Sign-up has no bot check until the owner creates the Turnstile widget (UX-13) and sets both
  keys; then rebuild and redeploy.
- Backups (UX-16) stay off until `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` are added in
  GitHub Actions and the workflow runs once.
- The pilot still has no listings. The team should enter 10–20 real opportunities before the
  UX test with real phones.
- UX-18 owner list: custom domain, SMTP sender, Arabic privacy and terms text, turn off
  "Allow Localhost" on `pilot-v1`, delete the old Double H preview Worker.
- `main` is untouched; merging `obada/ux-production` needs the owner's yes.
