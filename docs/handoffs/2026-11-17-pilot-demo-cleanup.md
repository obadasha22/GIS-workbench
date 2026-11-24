# Handoff: 2026-11-17, pilot demo cleanup

Branch: `obada/atlas-v2-exclusion`, following `ea7918c`. Author/agent: Codex.

## Changes

On the owner's explicit approval to perform the live demo cleanup, removed the sample data
from Neon project `curly-silence-09545399`, branch `pilot-v1` (`br-red-dream-bamiiklc`). The
Neon API confirmed that the database endpoint and media bucket belong to this branch.

- Removed 192 demo-related rows, including 37 listings, 7 users, 82 media records, the demo
  parcels, units, project, parties, rights, named areas, map layer/features, package, agency,
  requests, invitation and associated audit records.
- The original generated removal SQL omits a notification created when a demo listing was
  approved. The preflight caught this foreign-key dependency. The executed SQL additionally
  deleted that one notification, restricted to a demo recipient AND demo listing, with no
  inquiry or saved-search reference. The repository's generator itself was not changed.
- Removed 164 objects (82 originals and 82 small copies) from the pilot's public `media`
  bucket. All keys matched the live demo media rows and the generated manifest.
- Saved affected database rows, executed SQL, table fingerprints, trigger states and all
  164 objects (22,016,148 bytes with SHA-256 checksums) in a local backup restricted to the
  current Windows user and SYSTEM. Backup data and credentials are outside the repository.
- Updated the current summary in `HANDOFF.md`; no application code or migration changed.

## Verification

- Checked all 65 foreign keys pointing into the application schemas, plus demo identities,
  package assignments, media ownership, invitations, requests, contacts and map history.
  No surviving record depended on the deleted rows.
- Ran the removal in a transaction and rolled it back after validation. Repeated the checks
  under write-blocking table locks, verified that the data still matched the backup, then
  committed. Lock acquisition and SQL execution used bounded timeouts.
- Compared retained-row counts and content fingerprints across all 33 `gis` and
  `realestate` tables before/after deletion. They matched, and all trigger states matched.
- A fresh connection after commit confirmed the same fingerprints, zero reserved demo
  identifiers in text/UUID columns, and all four audit guards enabled.
- Remaining data includes 2 active admins, 1 listing, 3 media records, 1 named area, 1 map
  layer and 4 map features. All three retained photo URLs returned HTTP 200.
- All 164 removed object keys returned authenticated HEAD 404 after deletion.
- Live `/healthz` and `/healthz/db` returned HTTP 200 with `ok: true`. Sign-in rendered on
  desktop and iPhone-sized Chromium with no overflow or JavaScript errors. The expected
  anonymous `/api/auth/token` 401 was recorded separately from unexpected console errors.
- Direct PostgreSQL TCP connection timed out; the installed Neon WebSocket client completed
  the transactional work. No database connection security was weakened.

## Risks and next steps

No push or deployment was performed. No application implementation was changed, so the
previous P0.5 unit, database, type and build results were not rerun for this operational
cleanup. Signed-in workflows and real iPhone Safari were not exercised in this pass.

Keep the local backup until the owner no longer needs recovery. It is not an automatically
tested restore procedure. If reloading the demo in future, first update the removal generator
to handle generated demo notifications and repeat dependency checks before removing data.
Do not assume the original generated SQL alone handles every record created by later use.
