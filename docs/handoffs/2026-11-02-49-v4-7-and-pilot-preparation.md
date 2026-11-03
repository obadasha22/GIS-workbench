# Handoff: 2026-11-02, V4-7 and V4-8 pilot preparation

Branch: `codex/v4-completion`, based on `d5569f1` on `p3/g1-fixes-qg85x2`.
Author/agent: Codex, completing the available local work at the owner's request.

## Changes

- V4-7: `/admin/categories` uses the shared DataTable and SidePanel, all 15 code lists,
  bilingual labels, fixed-list restrictions, subtype parents, colours, mapping, icon codes,
  filter visibility, hide confirmation with usage, preview and saved versions. Observers and
  editors read; supervisors and admins edit. Inputs and all writes use the shared schemas.
- Reordering by buttons, keyboard or desktop drag uses the new versioned
  `POST /manage/catalog/:list/order` (contract commit `110c883`). It locks in UUID order and
  validates every read version before changing positions and appending history in one SQL
  statement. Stale/incomplete orders change nothing; inputs cap at 500 unique codes.
- `/admin/settings` validates team phone/WhatsApp as E.164, supports clearing and preserves
  the saved notice. Navigation, route guards, the API client and sample store match server
  access/version rules. No authentication or authorization boundaries were relaxed.
- The portal now offers subtype filters. Sample apps can share a validated catalog snapshot
  on one origin, refreshed on storage/focus events; production still uses the existing API.
  The two Vite dev origins need an explicit snapshot transfer in the sample E2E test.
- V4-8: `docs/PILOT.md` covers migrations 004/005 (28 tables), public media configuration,
  categories, team contact, agent authority/review, privacy and the device/acceptance record.
  `docs/PILOT_DATA.md` covers verified sources, boundaries, terms, deadlines, media rights,
  private owner protection and independent publication. No real facts or opportunities invented.
- Updated `docs/plans/v4-plan.md` and the API contract. Earlier handoff records are unchanged.

## Verification

Run locally on Windows on 2026-11-02:

- `pnpm install --frozen-lockfile`: passed, lockfile unchanged; hooks installed.
- `pnpm test`: 340 passed (ui 4, shared 58, portal 38, web 141, api 99).
- `pnpm typecheck`, `pnpm build`, `pnpm build:preview`: passed. The first build caught
  `toReversed` in new tests outside the web app's ES2022 library; fixed with copied/reversed
  arrays, then rerun successfully. No target or dependency change.
- `pnpm -C apps/api test:db`: 174 passed on an in-memory PGlite with its PostGIS extension,
  via the previously installed temporary tool. Applied migrations 001–005; geography loaded
  149 areas; schema count verified as 28 tables. Includes stale, incomplete and simultaneous
  order requests. This single-engine fallback is not proof of real multi-session PostgreSQL
  contention behavior. Docker Desktop would not start; Docker PostGIS was not tested.
- Full Playwright Chromium suite: 44/44 passed across desktop and mobile emulation. After
  the final form refinements, the six category/settings cases passed again, including native
  desktop drag, keyboard ordering, hide cancellation/confirmation and the client subtype.
- Visual/browser checks: Arabic at 1440 and 375 px, English at 430 px; category table, edit
  panel and settings; Escape closes the panel; no document overflow, page errors or console
  errors. Screenshots saved for the owner outside the repository. Existing approved design
  boards were not available, so Gate GD comparison was not performed.
- Basemap tests: 61 passed. Handoff tests: 9 passed. Formatting and diff checks run before
  the final commit; final results are reported with the delivery.
- No live Neon/Cloudflare calls, deployment, R2 upload, real iPhone/Android or GPS checks.
  No push or merge, and no modification of the owner's original dirty checkout.

## Risks and next steps

- This is ready for code review and owner pilot preparation, not a claim that Gate G2 or
  the live pilot has passed. Review against the private boards, run the real PostGIS suite,
  then test real sign-in/email/cookies/JWT, R2 and both physical devices on an approved preview.
- Each live migration, infrastructure change, invitation/data entry and deployment remains
  an owner action. The public photo address must be configured before a photo pilot; the
  private bucket must remain private. Investment forms require qualified confirmation.
- V4-9 is intentionally not started: the plan requires an accepted pilot and the owner's
  separate yes before deleting hidden-feature code or writing/applying destructive cleanup.
- Inherited limitations include the plain 500 when the auth upstream is unreachable and the
  capped agent parcel chooser. No new dependency or schema migration was required here.
