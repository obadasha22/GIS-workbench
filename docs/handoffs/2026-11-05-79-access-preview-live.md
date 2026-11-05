# Handoff: 2026-11-05, simpler sign-in and invitations live on the preview

Branch: `obada/access-simple` (record 78 at `8907382`). Author/agent: Claude Code (Claude
Opus 5.5). The owner answered "Yes, apply and deploy" to applying migration 012 on `pilot-v1`
and deploying the preview.

## Changes

- **Migration 012 on Neon `pilot-v1`.**
  - Before: one invitation, an admin invitation in the old `awaiting_approval` state, accepted
    by an account that is already an active admin. There were 2 users (both active admins),
    2 user events and 0 access requests.
  - Applied the statements of `apps/api/migrations/012_access_simple.sql` in one transaction.
  - After: the invitation is `revoked` (no one lost access), the new columns and checks exist,
    and `invitations_one_live_per_email` exists. Both admins are still active and the user
    events are unchanged.
- **Preview deploy:**
  - `pnpm build:preview` with the Neon media base URL;
  - from `apps/api` with the SAAE Wrangler profile, a dry run (the same bindings as before),
    then `wrangler deploy --env preview --keep-vars --tag git-8907382`;
  - version `72bbdeb3-6368-4290-977c-f9a7c1671c6c` of `damascus-gis-preview`, 10 changed
    assets.

## Verification

- Read-only on `pilot-v1` before and after the migration: see Changes.
- Live preview, signed out (built-in browser):
  - `/request-access` shows the one-screen form;
  - `/sign-in` shows "No account? Request access" with no sign-up mode;
  - a bad invitation link shows the invalid message, and the API answers 410
    `invitation_invalid`.
- Live preview, signed in as admin (Chrome, read-only):
  - `/admin/invitations` shows the new subtitle and the revoked invitation;
  - the API list returns `approvedBy`/`approvedAt`, and `?status=zzz` answers 400.
- Not checked: creating an invitation, accepting one, signing up or sending a request on the
  preview (each would be a live write or a live account), and a real iPhone.

## Risks and next steps

- Next: the owner (or a teammate) creates a client invitation at `/admin/invitations`, opens it
  signed out on a phone, creates the account and joins, and tries "New link". Then sends one
  request from `/request-access`.
- Settings still waiting for the owner:
  - Turnstile keys on the preview;
  - in Neon Auth, `revoke_sessions_on_password_reset` on;
  - the shared Google provider off;
  - `allow_localhost` off before going live.
- `main` does not have records 75–79; pushing needs the owner's yes.
