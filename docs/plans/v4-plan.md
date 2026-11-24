# GIS: v4 implementation plan (Gate G1 close-out, then packets V4-1 … V4-9)

Repository: `obadasha22/GIS`. Written 2026-11-01 by the reviewer (Claude Code) for the
implementing AI (you). It replaces [completion-plan.md](completion-plan.md), whose Phase 4 and
5 packets (favourites, alerts, ID checks, trust, price index) are cancelled by plan v4. Its
G1 close-out, rules and checks carry over here.

Read first, in this order: `AGENTS.md`, `HANDOFF.md` and its latest record,
`docs/PROJECT_BRIEF.md`, [`docs/PLATFORM_PLAN.md`](../PLATFORM_PLAN.md) (version 4, in full),
`docs/api/realestate.md`, then this plan in full. If this plan and the code disagree, the code
is the fact and this plan may be wrong: stop and say where (section 0.4).

Roles: **you** build; the **reviewer** runs every check, fixes what is needed and gives the
owner a verdict at each gate; the **owner** (Obada) decides everything marked **Owner** and is
the only one who deploys, runs live SQL, creates buckets or pushes `main`.

The screens to build are the six boards on the design canvas "GIS redesign: map, filters,
categories" (approved 2026-11-01). The reviewer gives you screenshots of each board with the
packet; section 6 of the platform plan has the tokens. Where a board shows a bracketed
placeholder (`[رقم العقار]`), the real value comes from the data; never invent one.

---

## 0. How to work with this plan

### 0.1 Order and gates

| Order | Packet                                                           | Depends on | Branch               |
| ----- | ---------------------------------------------------------------- | ---------- | -------------------- |
| 0     | G1-F Close Gate G1 (tests left, pilot dry run, pull request #12) | P3-8       | `p3/g1-fixes-qg85x2` |
| —     | **Gate G1: owner says go and merges #12**                        | G1-F       | —                    |
| 1     | V4-1 Data model: offers, owners, availability, removals hidden   | G1         | `v4/1-model`         |
| 2     | V4-2 Catalog in the database, catalog routes                     | V4-1       | `v4/2-catalog`       |
| 3     | V4-3 Design foundation: `packages/ui`, tokens, Cairo, names      | V4-2       | `v4/3-ui`            |
| —     | **Gate GD: reviewer compares screens with the boards**           | V4-3       | —                    |
| 4     | V4-4 Client map: map first, outlines, filters with counts        | GD         | `v4/4-client-map`    |
| 5     | V4-5 Opportunity page: gallery, map, terms, contact              | V4-4       | `v4/5-opportunity`   |
| 6     | V4-6 Listing form v4 and the agent's select-land flow            | V4-5       | `v4/6-agent-land`    |
| 7     | V4-7 Category manager and team settings                          | V4-6       | `v4/7-categories-ui` |
| 8     | V4-8 Closed pilot (runbook, pilot data, device checks)           | V4-7       | `v4/8-pilot`         |
| —     | **Gate G2: final review, owner decides the pilot**               | V4-8       | —                    |
| 9     | V4-9 Clean-up: delete the hidden features' code                  | G2 + owner | `v4/9-cleanup`       |

Each packet branch starts from the previous packet's tip (a chain). After the owner merges a
packet into `main`, the next branch is rebased on `main`; never stack work on merged history.

### 0.2 Two working modes

- **Mode A (repository and shell):** one branch per packet, run section 3's checks, paste
  their real result into `CHANGES.md` and the handoff record. Push a packet branch only when
  the owner said so in chat; never push `main`.
- **Mode B (a zip, no shell):** you can't run anything. Write code that typechecks by reading
  the types; say in `CHANGES.md` which checks you could not run. Deliver `<packet>-delivery.zip`
  with the **full content** of every changed or added file at its repository path (no diffs,
  no "rest unchanged"), `DELETE.txt` (one path per line, may be empty) and `CHANGES.md`. Each
  delivery is cumulative on the previous one.

### 0.3 What every packet ends with

1. Code, tests and the contract document (`docs/api/realestate.md`), in clear commits. The
   contract (schemas, document, migration) is the first commit of a packet that changes it.
2. A final commit that updates `HANDOFF.md` and adds **exactly one** new record
   `docs/handoffs/<date>-<n>-<topic>.md` (template `docs/HANDOFF_TEMPLATE.md`; the headings
   `## Changes`, `## Verification`, `## Risks and next steps` non-empty), linked from
   `HANDOFF.md`. Earlier records are never edited. The pre-push hook enforces this.
3. `CHANGES.md` (section 4), in the zip (Mode B) or the pull request body (Mode A). Never
   committed.

### 0.4 Stop and ask (don't guess)

Stop and ask one clear question, with the option you recommend, when a task needs a decision
not written here, in the platform plan or in section 5; needs a dependency not named here;
needs a secret, an account, a deployment, a live database or a dashboard; when the code
contradicts this plan; or (Mode B) when a file you must change is not in the zip.

---

## 1. Rules (all packets)

### 1.1 Hard rules (breaking one fails the packet)

- **Never** deploy, run SQL on Neon, apply a migration anywhere but the local test database,
  create R2 buckets, change Cloudflare or Neon settings, push or merge `main`. Write them as
  **Owner** steps.
- **$0 only, no self-hosting:** Workers Free, Neon Free, R2 free tier, Workers AI's free
  allowance, OpenAerialMap, open data.
- **No secrets** in code, docs, tests or logs.
- **No invented facts** about real people, bodies or land. Sample data stays "Sample …" or
  "(تجريبي)", with `example.org` emails and `+963 11 000 ….` style phones. A real ministry may
  appear as a sample owner name only because the catalog lists it; never attach invented
  terms, prices or deadlines to a real announcement number.
- **Private owners are never named to a client** (`member`), an agent or an observer: not in
  answers, map tiles, caches, logs, errors or exports. Public owners (state body, municipality,
  waqf, cooperative) are shown to everyone with access.
- **Don't touch** `prototypes/`, `apps/web/public/basemap/fonts`, tile archives, or another
  packet's files without saying why. The basemap style is not part of the redesign.
- **Don't reopen decisions:** platform plan section 11, the fixed decisions in section 1.4,
  and owner answers recorded in `HANDOFF.md`.

### 1.2 Repository and code rules

- Every interface string from the app's `ar.json` and `en.json` (Arabic first, right to left).
  Code and comments in English. Prettier, lines wrapped at 100. Relative documentation paths.
- TypeScript strict; no `any`, `as any`, `@ts-ignore`, non-null assertions on network data.
  Types from the Zod schemas in `packages/shared`.
- Validate every input with the shared schemas; authorize every route on the server with
  `access(level)` plus record checks (own records, author, `self_review`). The browser hides
  what a role can't do; the server is the guard.
- SQL parameterized only. Every column you write exists in a migration; inserts follow
  foreign-key order; changes that belong together are one statement or one transaction, with
  `version` checks (`409 conflict`). A new migration is a file in `apps/api/migrations` with
  the next number; the local database applies the folder in order.
- A new error code goes into `API_ERRORS`, the contract document and the Arabic and English
  error strings of **every** app that can show it.
- Mobile first: 375–430 px, iPhone Safari (`100svh`, safe-area insets), logical CSS, touch
  targets of at least 44 px, loading, empty, error and disabled states,
  `prefers-reduced-motion`.
- Request budget (100,000 Worker runs a day): no polling; refresh on focus or navigation;
  member answers through the edge cache (`apps/api/src/v1/cache.ts`) after the access check;
  `/me/*` and `/manage/*` are `private, no-store`.
- A new dependency only when this plan names it, or after the owner's yes, at an exact
  version; after any dependency change run a clean `pnpm install --frozen-lockfile` and keep
  `allowBuilds` in `pnpm-workspace.yaml` in step with the lockfile.

### 1.3 Mistakes from earlier deliveries (don't repeat them)

1. Inserts naming columns no migration created; seeds in the wrong foreign-key order.
2. Tests using ids the fixtures didn't have.
3. A route rewrite that dropped an existing validation.
4. Docs quoting numbers that weren't in the code (quote the constant by name).
5. A record or `CHANGES.md` describing behaviour or checks that didn't happen, or branch names
   that never reached GitHub. Write only what you ran.
6. Error codes without translations.
7. Owner names leaking through read routes.
8. A lockfile change without the matching `allowBuilds` entry.
9. Machine paths in reports.
10. A migration with the wrong number, or a stray file in `apps/api/migrations`: the local
    database refuses the folder instead of applying half of it.

### 1.4 Fixed decisions (don't reopen)

- **D1.** Editors read and write parties and rights only in the parcel editor. Private owners'
  names never leave it.
- **D2.** Sample mode stays in both apps when `VITE_API_URL` is empty (development, unit tests,
  E2E, demos). Every new data method gets a sample implementation with the same rules.
- **D3.** Neon Auth's SDK `@neondatabase/auth` `0.7.0-beta` (exact pin) through the `/api/auth`
  proxy; every SDK call stays inside each app's `lib/auth.ts`.
- **D4.** Clients' app `/`, back office `/admin`, staff workspace `/admin/map`, API `/api`,
  shared static files `/basemap`, `/data`. One Worker.
- **D5.** First administrator by `apps/api/scripts/bootstrap-admin.sql`, run by the owner.
- **D6.** Role codes stay `admin`, `supervisor`, `editor`, `observer`, `agent`, `member`;
  only the labels change (V4-3).
- **D7.** Catalog codes are never renamed or deleted, only hidden. Lists that drive behaviour
  (`deal_type`, `offer_method`, `owner_kind`, `availability`, `legal_class`, `party_kind`,
  `right_type`) are **fixed**: labels, colours, order and "in filters" are editable, codes are
  not added.
- **D8.** Removed features (platform plan section 9) are hidden in V4-1 and their code deleted
  in V4-9. Their tables are dropped only by a migration the owner approves separately.

---

## 2. Packets

### G1-F. Close Gate G1

**Goal.** Phase 3 is mergeable: every check run, the open tests written, the pilot runbook
dry-run, pull request #12 ready for the owner.

Starting point: branch `p3/g1-fixes-qg85x2` (commits `242587c` … `b5eff00`, plan and record
40 after it). On 2026-11-01 the reviewer ran: frozen install, types, 292 unit tests, build,
`build:preview`, basemap and handoff tests, 149 database tests, 28 E2E tests: all passed.

Tasks:

1. **Auth proxy tests** (`apps/api/src/index.test.ts`), added to the four cases there: two
   `Set-Cookie` headers stay two headers; a cookie not named `__Secure-neon-auth*` is not
   forwarded; an upstream `302` is passed back, not followed.
2. **Token renewal tests** in both apps' `lib/auth.ts` (mock the SDK's `token()`): reuse before
   `exp - 60 s`, renew after, concurrent callers share one renewal, a failed renewal gives
   `null`, sign-out clears the cache.
3. **E2E for the clients' app** in sample mode: the landing page signed out; search and a
   listing page in the sample session, Arabic and English.
4. **Stale string.** The back office header still says «بلا تسجيل دخول · حفظ بالمتصفح»; replace
   it with the signed-in user's name and role from the session (both locale files).
5. **Pilot dry run** (Mode A): follow `docs/PILOT.md` against the local database and
   `pnpm --filter @damascus/api exec wrangler dev`. Steps that need the owner's Neon Auth branch
   are marked "not run: needs the owner's branch"; fix every step you had to guess.
6. **Pull request #12** (already open): update its body with the real check results and the
   owner actions. Never merge.

Acceptance: section 3 passes in full (or each gap named with its reason). **Gate G1:** the
reviewer reports; the owner merges #12 and says go **in chat**.

### V4-1. Data model: offers, owners, availability, removals hidden

**Goal.** The contract and database hold everything the v4 screens show. Removed features stop
answering.

Contract (`packages/shared/src/realestate/*`, `docs/api/realestate.md`) and migration
`apps/api/migrations/004_v4_model.sql`:

1. `DEAL_TYPES` gains `partnership`. Drop the check that ties `investment`/`project` to the
   `projects_investment` category (the category is now what the property is; the deal is how
   it is offered). Keep "`project` needs `project_id`".
2. New listing fields:
   - `offer_method` `direct | auction | tender`, default `direct`.
   - `offer_deadline timestamptz`: required for `auction` and `tender`, null for `direct`;
     between `valid_from` and `valid_until`.
   - `announcement_ref text` (1–60 characters): the owner body's announcement number,
     optional, only with `auction` or `tender`.
   - `terms_ar text` (≤ 5000), `terms_en text` (≤ 5000): the offer terms.
   - `investment_form text` (catalog code, list `investment_form`) and `investment_years
smallint` (1–99): only with `investment` or `partnership`.
   - `availability` `available | under_contract | legal_review`, default `available`.
   - `owner_kind` `state | municipality | waqf | cooperative | private`, required.
   - `owner_party_id uuid` referencing `parties`: required when `owner_kind` is not `private`,
     null when it is. The API checks the party's kind matches (`state_body` → `state`,
     `municipality`, `waqf`, `cooperative`); mismatch → `400 owner_mismatch`.
   - "Price by bid" is a null price with `offer_method` not `direct` (no new column).
3. `PARCEL_SOURCES` gains `agent_trace` (an outline drawn by an agent, always approximate).
4. `listingPublicSchema` gains `offer` (method, deadline, announcement, terms), `availability`,
   `investment` (form, years) and `owner: { kind, name? }`: `name` (Arabic and English) only
   for a non-private owner, taken from the party. A private owner's party never appears.
5. Search: `listingSearchQuerySchema` gains `offerMethod[]`, `ownerKind[]`, `availability[]`
   and `deadlineBefore`; the counts (`facets`) cover them. Pins (`/listings/pins`) carry
   `ownerKind`, `dealType`, `offerMethod` and `parcelId` so the map can colour them.
6. New route `GET /listings/shapes?bbox=` (member, edge-cached like pins): the published
   parcel outlines of active listings in the box, simplified with
   `ST_SimplifyPreserveTopology` to a tolerance named in a constant, at most `SHAPES_LIMIT`
   (500), each with `listingId`, `ownerKind`, `dealType`. No owner names.
7. Settings: table `realestate.settings (key text primary key, value jsonb, version, updated
by/at)`; keys `team_phone`, `team_whatsapp` (E.164). `GET /settings/contact` (member,
   edge-cached) and `PUT /manage/settings/:key` (admin, history row). A listing's contact
   buttons use its own phone when it has an agent, otherwise the team's.
8. **Hide the removed features (D8):** unregister the routes for favourites, saved searches,
   notifications, push, ID verification, owner-name views, inquiries and reports (they answer
   `404 not_found`), mark them "removed in v4" in the contract document, and hide their
   screens and buttons in both apps. Keep the tables, schemas and handlers until V4-9.
   `POST /listings/:id/contact` stays (it logs the tap and returns the phone).
9. Sample data and fixtures (D2) get the new fields, including one auction with a deadline,
   one partnership and one private-owner listing, all marked sample.

Tests: schema tests for every rule above (deadline required, owner party required, private
name never present); database tests for the migration, the owner check, shapes in a box, the
new facets and the removed routes answering 404.

**As built (2026-11-01), where it differs from the steps above:**

- `owner_party_id` may stay null for a public owner while a listing is a draft or in review,
  because agents cannot read parties. Publishing it (`active`), or a supervisor's edit of a
  published listing, then needs the party: `422 owner_required`. A mismatched party is
  `422 owner_mismatch` (a business rule after a valid body, like `unknown_code`), not 400.
- `listingPublicSchema` carries the offer fields flat, as in `listingSchema` (`offerMethod`,
  `offerDeadline`, `announcementRef`, `terms`, `investmentForm`, `investmentYears`,
  `availability`, `ownerKind`), plus `owner: { kind, name }` with `name` null for a private
  owner.
- `realestate.settings` has a uuid `id` (history entries need one) with `key` unique, and
  `value` is E.164 text or null, not jsonb. `PUT` takes version 0 for a key's first value.
- The lists `offer_method`, `availability`, `owner_kind` and `investment_form` (entries marked
  "to confirm") were added to `catalogSeed` now, so the API can check `investmentForm`; V4-2
  moves them into the database with the rest.
- Removed routes answer 404 through one guard (`REMOVED_ROUTES` in `apps/api/src/v1/app.ts`),
  including `POST /uploads/id`. Their tests pass `legacyRoutes: true` until V4-9. The daily
  job still writes expiry notices and saved-search alerts to tables nobody reads now; V4-9
  removes them with the rest. Neither app had screens for the removed features.
- The back office form sends the v4 fields unchanged and defaults a new listing to a direct
  offer by a private owner; its fields and the party picker come in V4-6.

### V4-2. Catalog in the database

**Goal.** The team edits categories without a code change; the API and both apps read them.

1. Migration `005_catalog.sql`: table `realestate.catalog_items` with `list`, `code`,
   `label_ar`, `label_en`, `parent`, `standards jsonb` (`ladm`, `lbcs`, `reso`), `color`
   (`#RRGGBB` or null), `icon` (a code from the apps' icon set or null), `in_filters boolean`,
   `position smallint`, `fixed boolean`, `hidden_at timestamptz`, `version`, created and
   updated by and at; primary key (`list`, `code`); `parent` must exist in the parent list.
   Seed it from `catalogSeed` with generated `INSERT`s, and add a unit test that the migration's
   rows equal `catalogSeed`.
2. New lists in `catalogSeed`: `investment_form` (first entries marked "to confirm", section
   5.1), `owner_kind`, `offer_method`, `availability` (fixed, with the map colours of platform
   plan section 3). `deal_type` gains `partnership`. `listing_category` gains `industrial`,
   `tourism`, `mixed_use`; `projects_investment` is hidden (D7). Arabic labels and standard
   mappings for the new entries come from the research notes in `docs/research`; where none
   exists, leave the mapping empty instead of guessing.
3. The listings' `category` CHECK becomes the code pattern; the API validates codes against
   the table (`unknown_code`, or `hidden_code` for a hidden code on a new or changed record).
   Cache the table per isolate for `CATALOG_TTL_SECONDS` (60).
4. Routes:
   - `GET /catalog` (member, edge-cached; `ETag` from the highest `version`): every list with
     its entries, hidden ones flagged so old records still get a label.
   - `GET /manage/catalog/:list` (staff_read): entries plus `usage` (how many records use each
     code).
   - `POST /manage/catalog/:list` (admin, supervisor): a new entry; `403 fixed_list` on a
     fixed list; `409 code_taken`.
   - `PUT /manage/catalog/:list/:code` (admin, supervisor): labels, parent, colour, icon,
     standards, in filters, position, hidden; version check; history row `catalog_item`.
     Hiding a used code needs `confirmHidden: true` (`409 code_in_use` otherwise).
5. Both apps load the catalog from `GET /catalog` once per session (sample mode keeps the
   compiled seed) and take labels, colours, order and filters from it.

Tests: schema and route tests (fixed lists, taken codes, hidden codes, version conflicts,
roles), database tests for the seed, `usage` counts and the history row.

**As built (2026-11-01), where it differs from the steps above:**

- The four new lists and `partnership` were already added in V4-1. Step 2's new categories
  are `industrial`, `tourism` and `mixed_use`, each with two subtypes; no research note gives
  their Arabic labels, so they are marked for the team to confirm. `mixed_use` has no
  standard mapping (LBCS records mixed use as several codes).
- The seed keeps hidden entries as `deprecated: true` (the field the contract already had);
  `inFilters: false` leaves an entry out of the clients' filters.
- `catalog_items` has a uuid `id` for its history entries, `created_by`/`updated_by` as
  text without a foreign key (the seed's rows are by `system`), and `fixed` and
  `parent_list` as generated columns; the parent is a composite foreign key.
- `GET /catalog`'s `ETag` comes from the sum of the entries' versions (it changes with every
  edit and every new entry). `/manage/catalog/:list` needs `staff_read`.
- Fixed lists may be renamed but never hidden (`fixed_list`).
- The smart search keeps the compiled seed for now.

### V4-3. Design foundation

**Goal.** Both apps share one look: the tokens of platform plan section 6 and the components
the boards use.

1. New workspace package `packages/ui` (`@damascus/ui`): `tokens.css` (light and dark custom
   properties), `base.css` (Cairo, body, focus rings, reduced motion) and React components:
   `Button`, `Chip` (toggle with an optional colour swatch and a count), `Card`,
   `FilterGroup`, `Sheet` (bottom sheet on phones, side panel on desktop), `Tag`, `Stepper`,
   `DataTable`, `SidePanel`, `Gallery`, `Legend`. No strings inside components; labels come
   from props.
2. **Cairo self-hosted:** dependency `@fontsource/cairo` at an exact version (weights 400,
   600, 700, 800, Arabic and Latin subsets), imported by `packages/ui`. No Google Fonts call.
3. Both apps import `@damascus/ui` and move their header, buttons, inputs, cards and pills to
   it. Remove the old per-app colour variables they replace.
4. **Names (platform plan sections 1 and 9):** `app.name` = «GIS» in all four locale files,
   page titles, the manifest and the icon (a green rounded square with "GIS" in Cairo 800).
   Role labels: `agent` → «وكيل مرخّص» / "Licensed agent", `member` → «عميل» / "Client".
5. A unit test checks every text and background token pair used by the components passes WCAG
   AA (4.5:1, or 3:1 for large text), in light and dark.

**Gate GD:** the reviewer builds both apps, screenshots the main screens at 375 px and desktop,
compares them with the boards and fixes or reports differences before V4-4.

**As built (2026-11-01), where it differs from the steps above:**

- The apps keep their Tailwind classes; `@theme inline` maps the colour names (`primary`,
  `ink`, `line`, `gold`, `danger`, …) to the `--gis-*` tokens of `packages/ui/src/tokens.css`,
  so existing markup takes the new palette. The CSS classes (`gis-btn`, `gis-chip`,
  `gis-card`, …) and components are used by new screens from V4-4 on; old screens move to them
  as they are rebuilt, not all at once.
- The portal header is the shared `Header` (dark green); the back office workspace header
  keeps its layout with the new "GIS" mark. Status pills, buttons and messages use the token
  colours (ok, warn, gold, danger).
- There is no web manifest in either app; the name is in the locale files, the page titles,
  `favicon.svg` and `apple-touch-icon.png` (rendered from the SVG).
- `tokens.ts` is the source; `tokens.css` is checked against it by the unit test, which also
  checks the contrast pairs in both themes.
- Gate GD was not run: the boards were not available in the implementing session. The
  reviewer still has to compare the screens with them.

### V4-4. Client map

**Goal.** The "client map" and "phone map" boards, on real data.

1. Layout (`apps/portal`): green header with the name and the search box; filters pane, result
   list and map side by side on desktop; on phones the map fills the screen with a "filters"
   button (with the active count), and the results in a bottom sheet with three heights.
2. Map: listing outlines from `GET /listings/shapes`, coloured by `ownerKind` from the catalog
   colours, gold outline when selected or hovered; pins (`/listings/pins`) for listings without
   a parcel. Clicking an outline or a pin opens a small card (photo, title, deal, owner,
   deadline, size, price or "by bid"). The legend uses the catalog.
3. Filters (from the catalog lists with `in_filters`): offer type, offer method, owner type,
   category, land use, governorate and area, size and price ranges, "deadline within 30 days".
   Each option shows its count; zero-count options are dimmed, not hidden. The phone version is
   the "filters on a phone" board with "show N opportunities on the map".
4. List ↔ map sync (hover and click), the URL keeps the filters and the map view, the search
   box keeps the smart search (Workers AI) with its chips.
5. E2E: filter by owner type and see the count and the outlines change; open a card; phone
   layout with the sheet.

**As built (2026-11-01), where it differs from the steps above:**

- Outlines and pins are asked for once per filter change for the whole region (`bbox` =
  `REGION_BBOX`, at most 500 outlines), like the pins, so panning makes no request. A listing
  with an outline has no price pill; below zoom 13 it shows as a dot in its owner colour.
- The search box stays in the page's own bar under the header (with the deal tabs and the
  smart-search chips), not inside the green header.
- Filters added: owner kind (with the catalog colours), offer method and "closes within 30
  days" (`deadlineBefore` = today + 30). Category, area, price, rooms and size stay; land use
  and legal class wait for their catalog lists to be marked `inFilters`.
- The map view is kept in the URL hash (`#map=zoom/lon/lat`); a filter change fits the map to
  the new pins again.
- The legend shows on desktop only; on phones the sheet would cover it.

### V4-5. Opportunity page

**Goal.** The "opportunity page" board.

1. Gallery: the listing's media in `position` order, the first photo large and four small,
   "show all photos (N)" opening a full-screen viewer (keys, swipe, captions, the drone and
   plan kinds labelled). Images from R2 at the shrunk size; `loading="lazy"` after the first.
   No photos → one map-coloured placeholder, never a broken image. Photos come from
   `MEDIA_BASE_URL` + key, but no such variable is set in `apps/api/wrangler.jsonc` and both
   `_headers` files allow `img-src 'self'` only (found in the G1 dry run): add the variable,
   pass it to the apps, and add that one origin to `img-src` in both `_headers` files.
2. "On the map": a small MapLibre map with the outline, still until tapped; "open in the full
   map" goes to `/` with the listing selected.
3. Facts from the catalog labels (size, land use, legal class, area, investment years, outline
   source with "approximate" when it is), the offer terms, and nearby places: the three nearest
   of a short list of place kinds, computed in the browser from the existing places file in
   `/data`, with straight-line distances labelled as such.
4. The side box: deadline in gold with "N days left" (or "closed" after it), announcement
   number, price or "by bid", and the contact buttons: «اتصل» (`tel:`) and «واتساب»
   (`https://wa.me/<digits>`), each first calling `POST /listings/:id/contact` to log the tap.
5. Breadcrumb from the admin areas; tags for offer type, method and availability; the owner
   line with its colour, or «ملكية خاصة» for a private owner.

**As built (2026-11-01), where it differs from the steps above:**

- `MEDIA_BASE_URL` is an empty var in `apps/api/wrangler.jsonc` until the owner creates the
  public bucket. `pnpm build:preview` reads `MEDIA_BASE_URL` from the environment, passes it
  to the apps as `VITE_MEDIA_BASE_URL` and adds its origin to `img-src` in the built
  `_headers` (the one copy the Worker serves); the source `_headers` files are unchanged.
  Without it the page shows the placeholder.
- Contact: the first tap on «اتصل» or «واتساب» calls `POST /listings/:id/contact` (logged),
  then both buttons become the `tel:` and `https://wa.me/<digits>` links. Browsers do not open
  the dialler or a new tab from the end of a request, so a second tap dials.
- The small map keeps MapLibre's cooperative gestures (a page scroll does not move it)
  instead of "still until tapped". "Open in the full map" goes to `/#map=16/lon/lat` with the
  listing's card open.
- Nearby places: the nearest hospital, school, university, mosque, pharmacy or bank from
  `/data/businesses.geojson`, the three closest of those, straight-line distances.
- "By bid" reads «حسب العروض» / "By offers", which fits auctions and tenders alike.
- The governorate names in the breadcrumb come from the locale files (`areas.SY01`,
  `areas.SY03`); the labels file has only the lower levels.

### V4-6. Listing form v4 and the agent's select-land flow

**Goal.** The team and agents can enter every v4 field; agents select or draw the land on the
map ("agent selects land" board).

1. The back office listing form gains the V4-1 fields (offer method, deadline, announcement,
   terms, investment form and years, availability, owner kind and party). The party picker
   offers only parties of the matching kind.
2. Agent flow at `/admin/listings/new` for the `agent` role, in four steps with a `Stepper`:
   - **Choose the land:** a map of published parcel outlines from a new route
     `GET /manage/parcels/selectable?bbox=` (agent and staff; outline, area, admin area,
     legal class; **no rights or parties**), or "draw a new outline" with the parcel editor's
     drawing tools. A drawn outline is saved by `POST /manage/parcels` with `source` forced to
     `agent_trace`, `approximate` true, status `draft`, visible to its author and staff only.
   - **Classify and offer:** category, subtype, deal, method, price or by bid, deadline.
   - **Photos and contact:** photos (shrunk in the browser to about 200 KB WebP, as today), the
     agent's phone and WhatsApp, and one staff-only document proving the agent's authority to
     offer the land (`media.kind = document`).
   - **Send to review:** `400 authority_missing` without the document. "Save draft" at every
     step.
3. Review queue: an agent's listing shows its outline (a new `agent_trace` parcel is reviewed
   with it), the authority document and the listing. Publish, or return with a note.
4. Tests: an agent can't read rights or parties, can't see another agent's drafts, can't
   publish; the forced source; E2E of the four steps in sample mode.

**As built (2026-11-01), where it differs from the steps above:**

- The steps are "Choose the land", "Classify and offer" (with the agent's phone and
  WhatsApp), "Photos and authority" and "Send to review". The contact moved to the second
  step because the listing contract needs it, and the listing is saved from that step on so
  photos and the document can attach to it. "Save draft" works from the second step; the
  first only picks the land.
- Selectable parcels are loaded for the whole region box (`REGION_BBOX`, at most 1000).
  Drawing uses the map's polygon tool; the outline is saved as soon as it is closed.
- The deadline is entered as a day and closes at 23:59 Damascus time (`T20:59:00Z`).
- An agent leaves the owner party empty; the reviewer adds it. The party picker shows for
  `editor` and above, filtered by owner kind.
- The review card of a listing shows its outline, a gold flag when an agent drew it, with a
  link to the parcel editor, and the authority documents. The drawn outline stays a draft
  until a supervisor or editor publishes it there; until then the clients' map shows the
  listing as a pin.
- The sample store keeps uploaded files in memory: a page reload in sample mode forgets the
  document (the E2E test moves between pages inside the app).

### V4-7. Category manager and team settings

**Goal.** The "manage categories" board, and the team's phone numbers.

1. `/admin/categories` (admin and supervisor; observer read-only): the lists on the side, the
   entries in a `DataTable` (label, code, parent, colour, mapping, in filters, usage), and a
   `SidePanel` to edit or add one. Fixed lists show a note and no "add" button. Reordering by
   drag and by keyboard (up/down buttons). Hiding a used code asks for confirmation with its
   usage count. Every change shows in the record's history.
2. A live preview in the panel: how the chip and the map legend will look with the colour.
3. `/admin/settings` (admin): team phone and WhatsApp, validated as E.164.
4. Tests: roles, fixed lists, conflict on a stale version, the confirmation, E2E of adding a
   subtype and seeing it in the clients' filters in sample mode.

**As built (2026-11-02).** The category table, bilingual side panel, preview, history and
admin-only contact forms are implemented. Observers and editors read categories; supervisors
and admins edit them. Drag handles and the up/down buttons use a new atomic
`POST /manage/catalog/:list/order` with all read versions, rather than two independent writes.
The client subtype filter now reads the edited catalog. Both sample apps share a validated
catalog snapshot on the unified origin; the two-origin Vite E2E explicitly transfers that
sample snapshot. Production uses the existing authenticated catalog API. The private design
board comparison (Gate GD) remains unverified.

### V4-8. Closed pilot

**Goal.** A pilot the owner can run on Neon with a handful of invited clients and agents.

1. Update `docs/PILOT.md` for migrations `004` and `005`, the team settings, the categories
   review and the agent flow. Each owner step stays a separate yes.
2. A pilot data guide (`docs/PILOT_DATA.md`): how the team enters a real opportunity from a
   published announcement (source, outline, owner body, terms, photos), what must never be
   entered (private owners' names in public fields, unverified deadlines).
3. Device checks, written down honestly: a real iPhone and an Android phone in Arabic and
   English, or "not run" with the reason.

**Gate G2:** the reviewer runs section 3 in full, compares every screen with its board, and
reports per packet. The owner decides the pilot.

**As built (2026-11-02).** `docs/PILOT.md` now covers migrations 004/005, categories,
team contact, the agent workflow, media configuration and v4 acceptance. `docs/PILOT_DATA.md`
sets the source and privacy requirements for real opportunities. Device checks are marked
not run where no physical device was available. No owner account, live data or deployment
was changed; G2 still requires the live/device/design review.

### V4-9. Clean-up (after the pilot, owner's yes)

Delete the hidden features' code, schemas, strings and tests (D8). A migration
`006_drop_removed.sql` that drops their tables is written but applied only after the owner's
separate approval, and only on the local database until then.

---

## 3. Checks

From the repository root (Node 22, pnpm 11):

| Check            | Command                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| Install          | `pnpm install --frozen-lockfile`                                                                                      |
| Types            | `pnpm typecheck`                                                                                                      |
| Unit tests       | `pnpm test`                                                                                                           |
| Build            | `pnpm build`                                                                                                          |
| One-Worker build | `pnpm build:preview`                                                                                                  |
| Basemap tests    | `pnpm run test:basemap`                                                                                               |
| Database tests   | `pnpm -C apps/api db:up` then `pnpm -C apps/api test:db` (Docker PostGIS on `127.0.0.1:54329`; never Neon)            |
| E2E              | `pnpm e2e`                                                                                                            |
| Handoff          | `pnpm run test:handoff` and `pnpm run format:handoff`                                                                 |
| Formatting       | `pnpm exec prettier --check <changed files>`                                                                          |
| Local Worker     | `pnpm --filter @damascus/api exec wrangler dev` after `pnpm build:preview` (when a packet changes routing or headers) |

- "Ignored build scripts": fix `allowBuilds` to match the lockfile; never allow all builds.
- No Docker daemon: start it (`dockerd &`) or report the database tests as not run.
- Playwright can't find its browser: run E2E with a throwaway config outside git that sets
  `use.launchOptions.executablePath` (in the reviewer's container `/opt/pw-browsers/chromium`).
- Browser checks: Arabic and English, 375 px, 430 px and desktop, each role, no console errors,
  and the screen next to its board.
- CI runs the handoff check, unit tests, types, build, basemap and handoff tests; not the
  database tests or E2E.

## 4. `CHANGES.md` format (one per packet)

```
# <packet id>: <title>

Base: <previous packet branch and commit>. Mode: A or B.

## What the reviewer must check first
- <the riskiest change, the thing you are least sure of>

## Contract changes
- <schemas, routes, error codes, constants, migrations; or "none">

## Files
- <path>: what changed and why

## Deleted
- <path> (or "none"); every path also in DELETE.txt

## Decisions and doubts
- <every choice this plan left open>

## Checks
- <each command from section 3: passed (with counts) / failed (with the error) / not run (why)>

## Owner actions this packet needs
- <or "none">
```

## 5. Owner decisions still open (with the recommended default)

1. **Investment forms.** Seed `usufruct_lease` (استثمار بحق الانتفاع), `bot` (بناء وتشغيل ونقل) and
   `ppp_contract` (عقد تشاركية، القانون ٥ لعام ٢٠١٦), each labelled "to confirm". The list is
   editable, so a lawyer's or the state property body's answer changes data, not code.
2. **Which parcels an agent sees.** All published outlines, without owners (default), rather
   than only parcels the team assigns to them.
3. **Who edits categories.** Admin and supervisor (default); editors read only.
4. **Contact taps logged.** Yes (default), so the team sees interest per opportunity.
5. **The team's phone and WhatsApp numbers.** The owner enters them in settings (V4-7); until
   then the buttons show only on listings with an agent's number.
6. **The name.** «GIS» until the owner chooses; then one string per locale file and the icon.
7. **Merging Phase 3.** Pull request #12 into `main`, superseding #11 (Gate G1).

An answer is recorded in `HANDOFF.md` in the next push and becomes fixed.

## 6. What the reviewer checks at every gate

1. The branch applies in order; no file outside the packet without a reason.
2. Section 3 passes, database tests and E2E included, or each gap is named.
3. Every route has the documented access level; private owners are never named outside the
   parcel editor; nothing personal in shared caches, logs or errors.
4. Migrations apply in order on an empty local database and are in `local-db.mjs`; seeds load;
   the catalog migration equals `catalogSeed`.
5. Every string in Arabic and English; RTL and phone widths; loading, empty, error and disabled
   states; the screens match their boards.
6. `CHANGES.md`, the contract document and the handoff record match the code.
7. No secrets, debug code, `any`, unexplained dependency or paid service; `allowBuilds` matches.
8. Request budget: no polling, member answers cached, built files skip the Worker.

## 7. Not in this plan

Public access, sign-up, Workers Paid, a custom domain, satellite imagery, email or SMS,
commute-time search, paid packages (platform plan section 8). Don't build or prepare them.
