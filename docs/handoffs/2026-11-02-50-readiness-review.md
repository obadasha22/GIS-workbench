# Handoff: 2026-11-02, real PostGIS verification and readiness fixes

Branch: `continuation/v4-readiness`, based on `aab2a1f` (record 49).
Author/agent: Codex, continuing at the owner's request after reviewing the exported
OpenCode/DeepSeek session. That session reproduced the baseline and established real local
PostGIS, but its export ended before source edits. Its planned edits were treated as review
material, not authority. Code commits: `4faeb6c` (API/database) and `b9f8560` (catalog recovery).

## Changes

- Auth proxy: 128 KiB request limit, 10-second upstream abort, consistent existing
  `503 storage_unavailable` for failed/timed-out fetches, no automatic retries, and `no-store`
  for local errors including missing configuration and oversized input. Logs contain only
  a constant event; no exception, credentials or upstream URL. Forwarding, redirects and
  separate first-party cookie headers are preserved. No new error code or auth SDK change.
- Catalog database tests: real queued edit/reorder races in both orderings, verification of
  versions/order/history without partial writes, retry from current versions, unknown-code
  rejection and progress on a different list while one list is locked. The existing SQL
  passed these tests; it did not need to be rewritten.
- Local DB helper: validated `GIS_TEST_DB_PORT` override; before reusing/resetting an
  existing container, check the expected image and exact loopback port. Mismatches refuse
  before database reset. This machine reserves default port 54329; the task's existing
  `gis-api-db` uses 55432. No unrelated container, database or service was changed.
- Catalog UI: a committed save/reorder stays successful if the subsequent catalog read
  fails. Refresh the table, retain the saved result and show an Arabic/English warning;
  do not present the write as failed or retry it. Added unit and desktop/mobile recovery
  tests. The API client maps network/malformed/unknown service errors to the existing
  service-unavailable error rather than blaming input or showing raw error keys.
- Runbook/API docs now cover the port override, current auth behavior and v4 ownership/
  catalog conventions. Historical owner-name routes remain documented as disabled; they
  were not re-enabled. No new migration, dependency or lockfile change.
- Located the referenced design artifact:
  [GIS redesign: map, filters, categories](https://claude.ai/artifact/HqGRDfVEtH3b1nBc71UBFd).
  Its content timed out; the rendered boards could not be compared. No design acceptance
  was inferred and no private artifact content was modified.

## Verification

Run in this continuation on Windows, 2026-11-02:

- Unit tests: 348 passed (UI 4, shared 58, API 103, portal 38, web 145).
- Types, app build and unified preview build: passed. The last unified build first hit an
  `EPERM` because the local test Worker held the output directory. Stopped that owned test
  process, reran the unified build successfully; no permissions/security setting changed.
- Real Docker PostGIS: 177/177 in 14 files, PostgreSQL 17.5 / PostGIS 3.5, bound only to
  `127.0.0.1:55432`, disposable `gis_test`. Migrations 001–005 and geography loaded through
  the guarded helper; no Neon SQL. Target mismatch refusal checked before any reset.
- Full browser run: all 44 existing cases passed; the two new recovery cases initially
  failed because fault injection imported a different Vite module URL. Corrected injection
  to use the resource URL actually loaded, and both passed. The updated category/settings
  file was checked again as a whole. These are desktop/mobile Chromium, not physical phones.
- Local workerd/Wrangler 4.151.1 smoke: successful with an isolated temporary config, local
  auth stub, no live DB or remote bindings. Verified `/`, `/admin`, `/admin/categories`,
  `/admin/map`, client deep link and noindex/CSP; auth success, two rewritten cookies,
  redirects, JSON 503 on connection failure and about 10 seconds on a hung upstream,
  JSON 413 on oversized auth input, and `setup_required` on the unconfigured data API.
  Initial metadata fetch/start failed; successful local run used per-process
  `CLOUDFLARE_CF_FETCH_ENABLED=false` and `WRANGLER_SEND_METRICS=false` without editing
  production configuration. This is local proxy evidence, not real Neon/Safari evidence.
- Basemap 61 and handoff 9 passed. Formatting/diff checks completed for the delivery;
  exact-tip handoff validation is performed after the final commit.
- Saved a screenshot of the new warning with a synthetic sample category outside the repo.
- No push, main merge, deployment, live SQL, real invitations, R2 changes or paid API calls.
  The owner's original dirty GIS checkout was preserved. Earlier records were not edited.

## Risks and next steps

- Real local PostgreSQL concurrency evidence is now present. Gate GD is still open: the
  reference is located, but the boards have not rendered for comparison. Access to that
  artifact or an owner-approved export is required; implementation screenshots are not a
  substitute.
- Live Neon Auth/email/JWT/cookie persistence, configured R2 photos, real iPhone Safari/
  Android and GPS remain unverified. The configured auth endpoint and live pilot branch
  must be confirmed before owner-approved configuration/migrations/deployment. No secrets
  were supplied or requested in public output.
- The next review package includes a PR draft and owner-action sheet. All source remains
  local. A branch push and main merge/deployment each require the appropriate owner yes.
- Gate G2/live pilot acceptance has not been claimed. V4-9 stays deferred until the pilot
  is accepted and cleanup is explicitly approved; no drop migration was written/applied.
- The inherited 1000-parcel selector cap remains; assess it against actual pilot volume
  before expanding scope. No new production database/security risk was identified in the
  reviewed changes; incomplete live/device/design acceptance remains the release limit.
