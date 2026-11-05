# Handoff: 2026-11-05, simpler and stronger sign-in and invitations

Branch: `obada/access-simple`, from `obada/admin-simple` at `4c117d5` (records 75–77, not in
`main`). Author/agent: Claude Code (Claude Opus 5.5). The owner said the sign-in and
invitations system "is kinda wrong", asked for a study, read the findings and answered "Yes,
build it" to the plan "one door, one link".

## Changes

What the study found (checked in code and on the preview, read-only):

- The second-admin approval for staff could be given by the same admin who invited. On the
  preview the waiting admin invitation was made by the signed-in admin, and that account saw
  Approve.
- The Users page let one admin make anyone an admin directly.
- The email match on accept protected nothing (emails are not verified) and blocked real
  invitees who used another address.
- A lost or lapsed link could not be renewed.
- A rejected or withdrawn person saw "under review" forever.
- The admin list showed only the first 20 invitations.
- Errors on admin buttons were swallowed.

Built:

- **Migration 012** (`apps/api/migrations/012_access_simple.sql`):
  - `approved_by` / `approved_at` on invitations, never the inviter;
  - a client's access package on invitations (`package_id`, `access_overrides`,
    `access_until`), members only;
  - one live (`open` or `awaiting_approval`) invitation per email, as a unique index;
  - `awaiting_approval` now means "made, waiting for a second admin", so it never has an
    accepting user.
  - Data changes: old-meaning `awaiting_approval` rows are revoked, lapsed `open` rows become
    `expired`, and older duplicate live rows are revoked. On pilot that revokes the one admin
    invitation now waiting; its person stays pending and can be sent a new link.
- **API** (`apps/api/src/v1/access.ts`, `manage-admin.ts`, `records.ts`):
  - The link is the key: no email check on accept.
  - An active account gets `already_member` (409); suspended or closed gets `not_approved`.
  - An active account may accept only an admin invitation, which is the one way to become an
    admin.
  - An admin invitation is `awaiting_approval` while another active admin exists. Approval
    must come from a different admin (`self_review` otherwise) and opens the link.
  - Other roles work at once, so the accept-then-approve step is gone. This narrows UX-9 to
    the admin role, as the plan said.
  - New `POST /manage/invitations/:id/renew`: a new token and 7 days, the old link dead.
  - Creating an invitation refuses an email whose account is active (`already_member`) and
    clears lapsed rows first.
  - `PUT /manage/users/:id/access` refuses making someone an admin (`second_admin_required`),
    checked again in the SQL.
  - `?status=` / `?page=` on both lists are validated.
  - `GET /me/invitation` is removed (nothing waits after accepting any more).
  - New error codes in `packages/shared/src/realestate/api.ts`; schema changes in
    `people.ts`: the preview carries the label email, plus `invitationsPageSchema` and the
    approval fields.
- **Portal:**
  - `InvitePage.tsx`: signed out, it creates the account (or signs in) and accepts in one
    press; staff go to `/admin/`. It also shows clear states for used, expired, revoked and
    waiting links, and for an already active account.
  - `RequestAccessPage.tsx`: account and request in one screen, with the name asked once.
  - `PendingPage.tsx`: shows waiting, rejected (with the reason and "ask again") or no
    request.
  - `SignInPage.tsx`: the bare sign-up mode is removed. "No account? Request access" is the
    door for people without an invitation.
  - Shared fields in `components/AccountFields.tsx` (Turnstile included).
- **Back office** (`InvitationsPage.tsx`, `UsersPage.tsx`, `data/api.ts`, `data/store.ts`):
  - server-side filter and paging;
  - errors shown on every action;
  - "New link";
  - the link box with Copy and WhatsApp share;
  - "Create link" instead of "send";
  - the access package picker for client invitations;
  - Approve and Reject only for a different admin;
  - the admin role hidden on the Users page.
- Texts in ar/en locale files; `docs/api/realestate.md` access section updated.

## Verification

- `pnpm typecheck`: passes for all packages.
- `pnpm test`:
  - shared 72, ui 4, portal 52, API 111 and web 163 pass;
  - the mocked API tests and the sample store tests were updated for the new rules.
- API database tests on a fresh local PGlite database (port 54339, all 12 migrations applied
  in order, 012 included):
  - 213 pass, including new tests: any-email accept, `already_member`, renew, lapsed
    replacement, the client package on accept, the second admin approve/reject/self_review,
    sole-admin auto-open, promotion of an active account, `second_admin_required`, and list
    validation;
  - 8 fail in `catalog.db.test.ts`, the known PGlite limitation from earlier records.
- `pnpm build`: passes.
- Browser, local sample mode (back office on 5181, portal on 5182):
  - created a client invitation with the package picker; the link box, Copy, WhatsApp and
    "New link" on a lapsed row all show;
  - no console errors;
  - at 375 px, the invitations page and the one-screen request page have no page-level
    sideways scroll.
- Not checked: the invite page and the sign-up flows against real Neon Auth. No live test
  account or invitation was made, migration 012 is not applied anywhere live, and nothing is
  deployed. Not checked on a real iPhone.

## Risks and next steps

- Migration 012 must be applied on `pilot-v1` (owner's yes) before this API is deployed; the
  new code reads the new columns.
- After it, an admin invitation needs a second admin while one exists (pilot has two admins).
- Settings still waiting for the owner, none done:
  - Turnstile keys on the preview (`TURNSTILE_SECRET` secret, `VITE_TURNSTILE_SITE_KEY` at
    build);
  - in Neon Auth, `revoke_sessions_on_password_reset` on;
  - the unused shared Google provider off;
  - `allow_localhost` off before going live.
- Password reset email delivery is still unverified (shared Neon sender).
- One admin can still suspend or demote another admin on the Users page; not in this plan.
- The draft test listing from record 75 is still on pilot, waiting for the owner's answer.
