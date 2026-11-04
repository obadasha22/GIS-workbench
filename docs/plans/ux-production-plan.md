# UX and production plan (UX-1 to UX-18)

Version 1, 2026-11-03. Base: branch `p3/g1-fixes-qg85x2` at `a966302` (record 52, live pilot
preview). Written by Claude Code after a review of the live pilot and a study of comparable
platforms; the owner answered the open questions the same day (section 2). An implementing AI
does every packet; Claude Code reviews the result (section 6).

## 0. How to work

- Read first, in this order: `AGENTS.md`, `HANDOFF.md` and record
  `docs/handoffs/2026-11-03-52-live-pilot-preview.md`, `docs/PLATFORM_PLAN.md`, and
  `docs/plans/v4-plan.md` sections 1 (rules) and 3 (checks). Those rules apply to every packet
  here unchanged.
- Work branch: `obada/ux-production`, created from `p3/g1-fixes-qg85x2`. Never `main`.
- One packet = one commit, with a clear message. Commit this plan file in the first commit.
- Order: A (UX-1…4), then B (UX-5…8), then C (UX-9…12), then D (UX-13…18). Inside a group the
  order is free unless a packet says otherwise.
- After each group, run the full checks (section 5), then write the handoff record (see 5.3).
- **Stop and ask** the owner (one short question) instead of guessing when a packet needs a
  secret, live SQL, a deploy, a Cloudflare dashboard change, a new paid service, or new
  wording about real people or organisations.
- No live database writes, migrations on `pilot-v1`, deploys or pushes without the owner's
  explicit yes in chat. Write migration files; do not apply them.

## 1. Environment facts (Windows laptop)

- Git Bash and PowerShell 5.1 (no `&&` in PowerShell). pnpm 11. Node from the repo.
- Docker Desktop is broken: DB tests run on PGlite + PostGIS (see record 52's verification
  section). On PGlite the 8 lock-race tests in `catalog.db.test.ts` always fail; that is
  expected and not caused by these packets.
- Port 5432 to Neon is blocked on this network. Any script that touches Neon uses
  `@neondatabase/serverless` `Client` over WebSocket (`neonConfig.webSocketConstructor = WebSocket`).
- `apps/api/.dev.vars` holds secrets: never print, copy or commit it.
- Live preview: `https://damascus-gis-preview.saae-syria.workers.dev` (SAAE Cloudflare account,
  Neon branch `pilot-v1`). Wrangler for that account runs with
  `XDG_CONFIG_HOME='C:\Users\LENOVO\.wrangler-saae'`. Deploy steps: `docs/PILOT.md`.
- UI text only from `apps/*/src/i18n/locales/{ar,en}.json`. Arabic first, RTL, logical CSS
  (`ms-`, `me-`, `start-`, `end-`), formal Arabic (MSA). Code and comments in English, matching
  the surrounding style (short comments that say why).

## 2. Owner decisions (fixed, don't reopen)

| Topic              | Decision (2026-11-03)                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Email proof        | No email codes. New accounts stay `pending` until an admin or supervisor approves them.                                                                                                                 |
| Desktop filters    | Quick filter chips in a bar under the search box plus a "More filters" drawer. The fixed filter sidebar goes. Map about 60% and list about 40%; the list can collapse so the map fills the width.       |
| Map and list       | The list follows the map only through a "Search this area" button that appears after the user moves the map. No refresh on every move.                                                                  |
| Staff invitations  | Accepting an invitation for admin, supervisor, editor or observer no longer activates the account: it waits for an admin's approval with the role filled in. Agent and client invitations stay instant. |
| Interested clients | The back office lists the logged call/WhatsApp taps (`contact_reveals`) with a "followed up" mark. No new client feature such as "register interest".                                                   |
| Earlier decisions  | Everything in `docs/PLATFORM_PLAN.md` section 11 stands: $0, closed platform, phone/WhatsApp contact, no favourites or notifications.                                                                   |

Review that led here (with screenshots of the problems): the owner has it as an HTML report;
the findings are restated in each packet below, so this plan is enough on its own.

## 3. Packets

### Group A: the map page (client app, `apps/portal`)

#### UX-1. Chips, drawer and a collapsible list

Problem: on desktop `SearchPage.tsx` has a fixed `17rem` filter column
(`lg:grid-cols-[17rem_minmax(0,1fr)_minmax(0,42%)]`) that cannot be hidden, so the map gets
about 40% of the width.

Do:

- Split `search/Filters.tsx` into exported section components (owner, offer method plus
  "closes within 30 days", category, subtype, area, price, rooms, size) so the same sections
  serve the drawer, the chips and the phone sheet. Keep `Filters` as the full stack.
- New `search/QuickFilters.tsx`: one row under the search box, after the existing offer-type
  tabs: chips **Owner**, **Category**, **Price**, **Area**, then **More filters (n)**. A chip
  shows its chosen value(s) when set (e.g. "Owner: Waqf +1") and opens a small popover with
  its section. Escape and an outside click close it. On phones the row scrolls sideways and
  the existing "Filters" button and full-screen sheet stay as they are.
- New `search/FilterDrawer.tsx` (desktop, ≥1024 px): a side panel from the inline-start edge,
  `22rem` wide, over a dimmed backdrop. It holds the full `Filters`, with a footer:
  **Clear** and **Show N opportunities** (reuse `filters.clear` and `filters.show`). It traps
  focus, Escape closes it, and focus goes back to the button.
- Desktop grid becomes list `minmax(22rem, 40%)` + map. A small button on the list's edge
  ("Hide list" / "Show list") collapses the list so the map takes the whole width; call
  `map.resize()` after the change. Remember the choice for the session in `sessionStorage`
  wrapped in try/catch.
- New locale keys in both files, for example `filters.more`, `filters.moreCount`,
  `search.hideList`, `search.showList`, chip label formats.

Done when: at 1280 px the map is at least 60% wide with the list open and 100% with it closed;
every filter is still reachable; it works with the keyboard; Arabic and English mirror each
other; at 375 px there is no horizontal page scroll; current portal unit and E2E tests pass
(update selectors that pointed at the old sidebar).

#### UX-2. Zero counts, empty states and formal Arabic

Problem: every option shows even with 0 results, and the offer-type tabs read "0", which looks
broken. The empty message "ما في نتائج. جرّب تشيل فلتر." suggests removing a filter even when
none is set. A few strings are colloquial while the rest are formal.

Do:

- Offer-type tabs: show the count only when it is above 0.
- `Options`: hide unchecked options whose count is 0. If a section hides any, add
  "Show all (n)" at its end, which reveals them dimmed, as they are now. A chosen option always
  stays visible.
- Two empty states in the results list:
  - no filters and 0 results: `search.emptyPlatform`, "لا توجد فرص منشورة حالياً." /
    "No opportunities are published yet."
  - filters set and 0 results: `search.emptyFiltered`, "لا توجد نتائج تطابق الفلاتر المختارة." /
    "No results match these filters.", with a **Clear filters** button.
- Rewrite the colloquial strings in formal Arabic. Find them with
  `grep -nE "ما في|هال|لسا|تشيل|بدك|هلق|منشان" apps/*/src/i18n/locales/ar.json`. Known ones:
  - `filters.noAreas` → "لا توجد مناطق ضمن هذا البحث."
  - the listing's "no photos" text → "لا توجد صور لهذا الإعلان بعد."
  - remove the old `search.empty` key, or point it at one of the new ones.

Done when: with an empty pilot database the page shows the "no opportunities yet" state and
no column of zeros; the locale files still have the same keys in ar and en (there is a test).

#### UX-3. Map credits and legend

Problem: on desktop the map credits spread over two to three lines on the map, and the owner
colour legend sits over the top corner.

Do:

- `map/ResultsMap.tsx` and `map/LocationMap.tsx`: `attributionControl: { compact: true }`
  at every width (MapLibre's "i" button).
- Turn the legend into a small button at the bottom-start corner (above the credits) labelled
  `map.legend`. It opens the existing `Legend` from `@damascus/ui` and closes on a second click
  or Escape. Show it on phones too (today it is `max-lg:hidden`), placed above the results
  sheet's peek height.

Done when: nothing but the zoom buttons, the legend button and the "i" sits on the map at
first load, at 1280 px and at 390 px.

#### UX-4. Header links and display name

Problem: staff signed in to the client app have no way to the back office except typing
`/admin`, and the header shows the email's first part ("obadasha33") as the name.

Do:

- `components/Shell.tsx`: for active users whose role is admin, supervisor, editor, observer
  or agent, show a link "لوحة الإدارة" / "Back office" to `/admin`. Use a plain `<a>`: it is
  the other app.
- `apps/web/src/admin/AdminLayout.tsx`: add a nav link "خريطة العملاء" / "Client map" to `/`.
- Sign-up (`pages/SignInPage.tsx`, `lib/auth.ts`): add a required name field (1–100
  characters) and send it as Neon Auth's `name`. Check where `/me` creates the user row and
  whether it takes `display_name` from the token's `name`. If it does not, fix it there, with a
  test.

Done when: an admin sees the link both ways; a new sign-up shows the typed name in the header
and in the back office's join requests.

### Group B: finding land faster

#### UX-5. Search this area

The API already accepts `bbox`, but `apps/portal/src/data/api.ts` always sends the whole
region (`query.bbox ?? REGION_BBOX`).

Do:

- `ResultsMap`: after a move the user made (`movestart` with an `originalEvent`, never the
  map's own `fitBounds`), show a floating button at the top centre: "ابحث في هذه المنطقة" /
  "Search this area".
- Clicking it puts the map's bounds, rounded to 4 decimals, into the URL as `bbox`. List,
  pins and outlines all use it, and the map does not refit to the pins while `bbox` is set.
- Show a chip "Map area ×" in the chips row. Removing it clears `bbox` and returns to the
  region.
- Check that `/listings/search`, `/listings/pins` and `/listings/shapes` all honour `bbox`;
  add API tests where one is missing.

Done when: panning shows the button, nothing reloads until it is pressed, the URL can be
shared and opens on the same area, and Back works.

#### UX-6. One request for pins and outlines (optional; skip if it touches the back office)

Each filter change makes three requests (list, pins, shapes). Workers Free allows 100,000
requests a day.

Do: add `GET /api/v1/listings/map`, returning `{ pins, shapes }` under the same
`canonicalSearch` and `member` access. Use it in the portal, and keep the two old routes until
V4-9. This changes the contract: update `packages/shared`, `docs/api/realestate.md` and the
tests.

#### UX-7. Search by cadastral reference

Parcels store `cadastralZone` and `parcelNumber` (`packages/shared/src/realestate/parcel.ts`),
but the search box cannot find them. Land apps such as LandGlide search by parcel ID.

Do:

- When the search text ends with a parcel number (`parcelNumberSchema`, e.g. `1234/5`) and has
  words before it, match published listings whose parcel has that number and a zone equal to
  those words. Normalise the Arabic on both sides: alef forms to ا, ة/ه, ى/ي, no tatweel, no
  diacritics.
- Run this deterministic step before the smart (Workers AI) interpretation, and skip the AI
  when it matches. Find where `interpreted` is produced in `apps/api`.
- Show the match as an interpreted chip ("المزة 1234/5"). With one result, the map moves to it
  and opens its mini card.
- Never return draft parcels or private owners' names.

Done when: API tests cover a match, no match, Arabic spelling variants and a draft parcel
staying hidden.

#### UX-8. Filters that fit land

Problem: "Rooms" shows for land, which is most of the inventory. The search API already
accepts `availability` and `legalClass`, but the client offers neither.

Do:

- Show the rooms section only when the chosen categories include residential, or no category
  is chosen and some result has rooms (`facets.rooms`).
- Add an **Availability** section (catalog list `availability`) and a **Legal class** section
  (`legal_class`), with counts if the facets include them. If they don't, add those facets to
  the API (contract, SQL, tests).
- Land use and zoning (`land_use`, `zoning`) are not search fields yet. Ask the owner before
  adding them: it needs a contract and SQL change on parcels.

### Group C: the team's side (back office `apps/web`, API)

#### UX-9. Staff invitations wait for approval

Problem: emails are not proven, so an invitation link works like a key. Whoever has it signs
up with the invited address and becomes active with its role, admin included.

Do:

- Migration `apps/api/migrations/006_ux_production.sql` (write it, don't apply it):
  `realestate.invitations.status` CHECK adds `'awaiting_approval'`. Mirror this in
  `INVITATION_STATUSES` and the schemas.
- `POST /invitations/:token/accept` (`apps/api/src/v1/access.ts`):
  - For a staff role (`STAFF_ROLES`): mark the invitation `awaiting_approval` and record
    `accepted_by` and `accepted_at`. The user stays `pending` with role `null`; the user
    schema requires that pairing, so don't break it. Return the pending user.
  - For agent and member: unchanged.
- New `POST /invitations/:id/approve` and `POST /invitations/:id/reject`, admin only, with
  `version`. Approve activates the user with the invitation's role and agency, sets the
  invitation to `accepted`, and logs `invitation_accepted` with the approver as actor. Reject
  sets it to `revoked`; the user stays pending. Use one statement each, like `ACCEPT_SQL`, so
  a race cannot activate twice.
- `InvitationsPage.tsx`: a "بانتظار الموافقة" / "Awaiting approval" filter and badge, with
  Approve and Reject buttons.
- Portal `PendingPage.tsx`: when the account's invitation awaits approval, say so (expose
  this on `/me` if needed; contract change).
- DB tests:
  - staff accept → awaiting;
  - agent/member accept → active;
  - admin approve → active;
  - supervisor approve → 403;
  - approving twice → 409;
  - an expired invitation or an inactive inviter is refused.

#### UX-10. Interested clients

Problem: every call or WhatsApp tap is logged in `realestate.contact_reveals` (listing,
viewer, time), but no screen shows them.

Do:

- In the same migration 006: add `followed_up_at timestamptz` and
  `followed_up_by text REFERENCES realestate.users(id)` to `contact_reveals`.
- `GET /contact-reveals?listingId=&state=open|done&page=` (`staff_read`): one row per
  (listing, client), newest first, with:
  - the listing's id and title;
  - the client's display name, phone and email;
  - the first and last tap and the number of taps;
  - the follow-up mark and who set it.
- `POST /contact-reveals/follow-up` with `{ listingId, viewerId }` (`editor` level): marks
  every tap of that pair; repeating it is harmless.
- Agents do not see this list (the owner may change that later).
- Back office: a new nav page "المهتمون" / "Interested clients" with filters (open/done,
  listing). Add a per-listing count in `ListingsPage.tsx` if it is cheap.
- Tests for access (agent → 403, observer can read but not mark), grouping and the mark.

#### UX-11. A dashboard that says what to do

Problem: `Dashboard.tsx` shows four counters, all 0, and no tasks.

Do: replace the counters with action cards. Each shows a count and links to its page; skip a
card whose count is 0, and show "لا شيء بانتظارك" / "Nothing waiting" when all are 0.

- join requests waiting
- listings in review
- staff invitations awaiting approval (admins)
- offers whose deadline is within 7 days
- interested clients not followed up
- pending accounts older than 30 days with no request (report only; never delete them)

One `GET /dashboard` call (`back_office_read`, scoped by role: an agent sees only their own
listings' counts) is preferred over six calls.

#### UX-12. A safer approval screen

Problem: anyone can sign up with someone else's email (e.g. an official's) and ask for access.

Do (`AccessRequestsPage.tsx`, `UsersPage.tsx`):

- Show the badge "البريد غير مُتحقَّق منه" / "Email not verified" next to every email.
- Show the phone as a `tel:` link, with the hint "اتصل بالرقم قبل الموافقة" / "Call before
  approving".
- Show the kind, reason, agency and licence number.

The request form already requires a phone (`accessRequestInputSchema`).

### Group D: production hardening

#### UX-13. Turnstile on sign-up (needs the owner)

Add Cloudflare Turnstile (free) to the sign-up form. The Worker's `/api/auth` proxy checks the
token on `POST …/sign-up/email` before forwarding, and skips the check when `TURNSTILE_SECRET`
is unset (local and tests).

**Stop and ask** the owner to create the widget in the dashboard and enter the secret. The
site key goes in `wrangler.jsonc` vars. Write the code and tests first.

#### UX-14. Role notes match v4

The comments above `USER_ROLES` in `packages/shared/src/realestate/people.ts` still describe
v3 (inquiries, favourites, saved searches, ID checks). Rewrite them for v4:

- licensed agent and client;
- phone/WhatsApp contact;
- no ID checks.

In `api.ts`, mark the `verified` level as removed in V4-9. Comments only; no behaviour change.

#### UX-15. Loading that feels fast

Neon Free suspends after 5 idle minutes, so the first request after a pause is slow.

Do:

- Replace the "loading…" text in the results list with skeleton cards. Keep `aria-busy`.
- Load the map code only on the map page: `React.lazy` for the search and listing routes.
  Check the change in the build output's chunk sizes, and note the numbers in the record.

#### UX-16. Nightly backup (needs the owner)

Add `.github/workflows/backup.yml`, nightly and on manual dispatch:

1. Run `pg_dump` with the PostgreSQL 18 client (the server is pg 18: use the `postgres:18`
   image or PGDG apt).
2. Encrypt the dump with `gpg --symmetric` using `BACKUP_PASSPHRASE`.
3. Upload it as an artifact kept 30 days.

It reads `BACKUP_DATABASE_URL`. Never upload an unencrypted dump: check whether the repo is
public. **Stop and ask** the owner to add the two secrets. Document restoring in
`docs/PILOT.md`.

#### UX-17. Tests for the new behaviour

Extend the Playwright portal suite (`pnpm e2e`):

- the drawer opens, filters and closes;
- the list collapses and reopens;
- "Search this area" puts `bbox` in the URL;
- the empty states;
- the legend button.

Take screenshots at 375, 390 and 430 px and at 1280 px, in Arabic and English, and keep them
out of git.

#### UX-18. Owner-only items (list them in the record; don't do them)

- custom domain and DNS
- an SMTP sender for Neon Auth emails
- privacy and terms text in Arabic (the owner writes it; never invent it)
- turn off "Allow Localhost" on `pilot-v1` auth
- delete the old Double H preview Worker (`damascus-gis-preview.double-h-design.workers.dev`)
- apply migration 006 to `pilot-v1` and deploy the preview

## 4. Not in this plan

Opening to the public, land use and zoning search (ask first), satellite imagery, messages,
favourites or notifications (removed in v4), and anything on `main`.

## 5. Checks

### 5.1 After every packet

`pnpm typecheck` and the tests of the package you touched (`pnpm --filter <pkg> test`).

### 5.2 After every group

`pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm build:preview`; DB tests on PGlite when the
API or SQL changed (the 8 catalog lock-race failures are expected there); `pnpm e2e` when the
portal or web changed; `pnpm run test:handoff`; `pnpm run format:handoff`. Then run the portal
locally and look at it at 1280 px and 390 px in Arabic and English, checking the console for
errors.

### 5.3 Handoff record (repo rule)

Every push ends with a commit that updates `HANDOFF.md` and adds exactly one new
`docs/handoffs/<date>-<n>-<topic>.md` from `docs/HANDOFF_TEMPLATE.md` (next number: 53). One
record per push, not per packet. It has to say honestly what ran, what didn't (real phones,
live DB, E2E if skipped) and what the owner must do. Push only when the owner says so.

## 6. What the reviewer checks

Claude Code reviews the branch before anything is pushed or deployed:

1. The diff touches only what the packets name; no secrets, no `.dev.vars`, no generated files
   by accident, and teammates' work is untouched.
2. Decisions in section 2 are followed exactly (especially UX-9: staff never become active
   without an admin).
3. Every UI string comes from both locale files; the Arabic is formal; RTL uses logical
   properties.
4. Migration 006 matches the code and is not applied anywhere.
5. Checks in 5.2 pass. The reviewer reruns them, opens the portal at 390 px and 1280 px, and
   reads the console.
6. The handoff record matches what was actually run.
