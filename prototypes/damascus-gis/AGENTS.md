# Archived prototype instructions

This folder preserves the standalone prototype from feature commit `a78b50a`.
The repository root `../../AGENTS.md` and `../../HANDOFF.md` govern all new work
and pushes. The instructions below describe its historical standalone checkout;
their branch/remotes and push-policy details are not the current platform policy.
Do not edit archived handoff records or replace the authenticated platform with
this prototype. Only port components allowed by `../../docs/PROJECT_BRIEF.md`.

Read `HANDOFF.md`, its latest linked record, and `README.md` before changing code.
Check the exact folder, current branch, `git status`, and remote first. Preserve
teammates' edits. This is Damascus Atlas, a local Arabic/RTL GIS workspace.

The authorized GitHub destination is `obadasha22/GIS`, branch
`feat/damascus-platform`. This standalone prototype has independent history from
the newer monorepo on `GIS/main`. Never replace that monorepo or merge unrelated
histories just to combine them. For platform work, start from main and follow its
own `AGENTS.md` and `docs/PROJECT_BRIEF.md`; port only the allowed prototype pieces.
The `prototype-backup` remote is the earlier mistaken destination, not the active repo.

## Mandatory handoff for EVERY push

1. Install hooks with `npm ci` (or `node scripts/install-hooks.mjs` if dependencies
   are already installed). Verify `git config --get core.hooksPath` is `.githooks`.
2. Complete and verify the change. Run `npm test`, `npm run test:handoff`,
   `npm run build`, and `npm run format:check`. For UI changes check desktop,
   mobile and browser errors; report real Safari/device limitations honestly.
3. Create a NEW `docs/handoffs/<unique-date-time-and-description>.md` using
   `docs/HANDOFF_TEMPLATE.md`. Include changes, actual verification, risks and
   next steps. Never modify/delete an existing record.
4. Update `HANDOFF.md` with current project state and a link to that record.
   Include both files in the FINAL commit of this push. A later commit requires
   a fresh record and summary update before the next push.
5. Push only after the owner authorizes that push. Report the branch and outcome.
   If a check fails, fix the cause; do not use `--no-verify`, disable hooks, change
   hook configuration, or weaken the validator/CI to evade the handoff rule.

This rule applies to every AI/editor/CLI, including documentation-only pushes.
Hooks enforce it in configured clones; GitHub CI flags missing handoffs elsewhere.
Do not claim CI can reject an incoming push or that local hooks are tamper-proof.
See `.githooks/README.md` for scope and limitations.

## Owner boundaries

- Never push/merge to `main` or `master` without the owner's explicit yes in chat.
  The hook blocks these branches by default; only the owner can authorize policy changes.
- Ask before deploying, live SQL, deleting data, or spending paid credits.
- Do not delete browser IndexedDB/test data or uploaded files without permission.
- Do not invent real people/organisation claims, testimonials or statistics.
- Keep storage local, respect import bounds and single-writer Web Locks, preserve
  Arabic RTL, keyboard accessibility, reduced motion and map attribution.
- Avoid new services, backend migrations or dependencies without a real requirement.
- No deployment is authorized by a request to commit or push.
