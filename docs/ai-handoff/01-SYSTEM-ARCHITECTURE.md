# 01 — System Architecture & Infrastructure (`SAAE-Syria/GIS`)

## 1. Product Identity & Scope
- **Name:** «GIS» / «أطلس دمشق العقاري» (Damascus Property Atlas) — Back office: Atlas Console. Branded under **SAAE** (Syrian Association for Artificial Intelligence), with emerald green & gold palette (`#13503C`, Cairo font self-hosted in `packages/ui`).
- **Geographic Scope (Current Live Platform):** Union of **Damascus + Rif Dimashq** governorates (OCHA COD-AB boundaries). Map camera, geometry saves, imports, and GPS positions are strictly clipped inside this union. *(National 14-governorate expansion is documented for the MoLAE pitch in `05-MINISTRY-PITCH-AND-RESEARCH.md`.)*
- **Platform Access Model:** **Closed platform** (Plan v3/v4). Only the landing page / sign-in / request-access screens are public (`noindex`, `robots.txt`). Every catalogue, map, and back-office API requires an authenticated, approved user.
- **Six Roles:** `admin`, `supervisor`, `editor`, `observer`, `agent`, `member`.
  - No email verification codes (owner decision 2026-11-03): Neon Auth "Verify at Sign-up" is off; new accounts stay `pending` until an admin approves them or they arrive via an invitation link.
  - Invitation link = key (no email match required); lost/expired links get "New link". Promoting a user to `admin` requires a second, different admin (migration `012`).

---

## 2. Monorepo Structure (`pnpm@11.10.0` Workspace)

```text
SAAE-Syria/GIS/
├── apps/
│   ├── api/        ← Single Cloudflare Worker (Hono): serves /, /admin, /api/v1/*, /api/auth/*, /healthz, daily cron
│   ├── portal/     ← Clients' & Members' Web App (React + Vite + MapLibre), served at /
│   └── web/        ← Staff Back Office & Team Map Console (React + Vite + MapLibre + TerraDraw), served at /admin
├── packages/
│   ├── shared/     ← Zod contracts (realestate/*, map.ts, zoning.ts, catalog/*, search.ts, fixtures/, data/zoning-plan-101.json)
│   └── ui/         ← SAAE green-and-gold design tokens, self-hosted Cairo font, shared React components
├── scripts/
│   ├── build-preview.mjs    ← Builds unified Worker dist (/ + /admin + basemap tiles + media URL)
│   ├── basemap/             ← PMTiles unpackers, Overture/OSM building merge, landcover, terrain, drone, place search, file-budget tests
│   ├── demo/                ← Removable pilot demo seed & cleanup scripts (IDs 00000000-0000-4000-8000-*)
│   ├── check-handoff.mjs    ← Pre-push & CI handoff validator
│   └── install-hooks.mjs    ← Installs .githooks/pre-push
├── e2e/                     ← Playwright E2E suites (including e2e/zoning.spec.ts)
├── docs/
│   ├── PROJECT_BRIEF.md     ← Original SAAE brief
│   ├── PLATFORM_PLAN.md     ← Plan v4 product specification
│   ├── PILOT.md             ← Closed pilot runbook + §5 local Docker PostGIS port guide
│   ├── PILOT_DATA.md        ← Strict rule: never mix demo samples with real listings
│   ├── api/realestate.md    ← Canonical REST API contract
│   ├── zoning/RULEBOOK.md   ← Staff CAD → Zoning Plan extraction & acceptance rulebook
│   ├── plans/               ← v4-plan, ux-production-plan, ux-map-plan, client-access-plan, gis-pro-plan + GP-01..03
│   ├── handoffs/            ← Immutable chronological records 01–88
│   └── ai-handoff/          ← This complete AI onboarding kit
└── prototypes/damascus-gis/ ← Legacy standalone reference app — DO NOT replace platform code with it
```

---

## 3. Single-Worker Architecture (`apps/api`)

One Cloudflare Worker (`apps/api/wrangler.jsonc`) serves everything from the same origin:
- **`/`** → `apps/portal` static SPA assets + SPA fallback
- **`/admin/*`** → `apps/web` static SPA assets + SPA fallback (`/admin/map` = shared team GIS workspace)
- **`/api/auth/*`** → Same-origin proxy to Neon Auth (`better_auth`), rewriting cookies and enforcing bounded input/timeout
- **`/api/v1/*`** → Full REST API (`apps/api/src/v1/app.ts`):
  - **Access & Auth:** `GET /me`, invitations, access requests, role/status management, `GET /catalog`, Client Access Packages (`/manage/access-packages`, per-client overrides & expiry enforced server-side).
  - **Member Portal (`/`):** `GET /listings` (search + facet counts), `GET /listings/map` (compact 10-value pin rows `listingPinRowSchema` — `1.21 MB → 580 KB` at 5,000 pins), `GET /listings/shapes`, `GET /listings/:id`, `GET /projects/:id`, `GET /parcels/:id`, `GET /named-areas`, `GET /map-layers` (published team layers/features), `POST /contact-reveals` (logged call/WhatsApp), Workers AI smart query parser (`q` with deterministic fallback).
  - **Staff Back Office (`/admin`):** `/manage/parcels`, `/manage/parties` (owners + 2,400 Syrian shares validation), `/manage/listings` (direct/auction/tender offers, deadlines, partnership deals, authority documents), `/manage/projects`, `/manage/review` (approve/return workflow), `/manage/catalog`, `/manage/settings`, `/manage/named-areas`, `/manage/media` (WebP + 480 px thumbnails in Neon Object Storage), `/manage/map/*` (shared team layers & features), **`GET /manage/zoning`** (staff-only Plan 101 zoning data; returns 403 unauthenticated).
- **`/healthz`** & **`/healthz/db`** → Health checks (DB name/version stripped).
- **Daily Cron (`0 3 * * *`)** → Expires listings/approvals and handles scheduled housekeeping.

---

## 4. Database Schema & Migrations (`apps/api/migrations/`)

All 12 migrations are applied on live Neon `pilot-v1` and verified on local Docker PostGIS 17.5/3.5 (`apps/api/scripts/migrations.mjs` + `local-db.mjs`):

| Migration | Purpose |
| :--- | :--- |
| `001_shared_map.sql` | `gis.layers`, `gis.features` (SRID 4326, GiST indexed), `gis.history` |
| `002_realestate.sql` | Full real-estate domain: `parcels`, `parties`, `rights` (2,400 shares), `building_units`, `listings`, `media`, `projects`, `project_parcels`, `inquiries`, `contact_reveals`, `audit` |
| `003_access_control.sql` | 6-role RBAC, account status (`pending`/`active`/`suspended`/`rejected`), invitations, access requests |
| `004_v4_model.sql` | Offer types (direct/auction/tender + deadline), partnership deals, owner kind/party, agent-drawn parcels, `realestate.settings` |
| `005_catalog.sql` | DB-backed bilingual code lists (`realestate.catalog_items`) editable in back office |
| `006_ux_production.sql` | UX production support (contact logs, Turnstile/security metadata, etc.) |
| `007_named_areas.sql` | `realestate.named_areas` (team-drawn development/district polygons like Marota City) |
| `008_named_area_style.sql` | Per-area display style JSONB (color, fill, outline, name-only vs boundary-and-name) |
| `009_team_layers.sql` | Team-map layer `kind` (`general`/`buildings`/`areas`), `published`, soft delete |
| `010_shape_published.sql` | Per-feature `published` flag (show a single shape on `/` without publishing its whole layer) |
| `011_access_packages.sql` | Client Access Packages (property types, deal types, team layers, prices, contact visibility, expiry) |
| `012_access_simple.sql` | Link-as-key invitations, dual-admin promotion guard, single-screen access request re-submission |
| *(Planned `013_gis_pro.sql`)* | *Not created yet — specified in `docs/plans/gis-pro/GP-01.md` (`gis.layer_groups`, `gis.basemap_overrides`, MultiPolygon/MultiLineString, styles, 10,000-vertex cap).* |

---

## 5. Self-Hosted Basemap & Layers Pipeline

The basemap is committed as PMTiles archives, unpacked at dev/build time into static files under `apps/web/public/basemap/`, and served through MapLibre's same-origin `basemap://` protocol (enforced by `scripts/basemap/file-budget.test.mjs` to stay under Cloudflare Workers' 20,000-file asset cap):

- **Buildings (`z13–z14`, drawn through street zoom):** `595,763` total footprints — `139,369` OSM + `456,394` Overture Maps / Microsoft AI footprints (`source`, `source_id`, `height_known`, `height_source`; OSM wins on overlap; duplicate suppression across tile seams).
- **Land Cover (`landcover.pmtiles`, 1.11 MiB, z6–z11):** ESA WorldCover 2021 v200 (CC BY 4.0) 10 m WebP raster tiles.
- **Terrain & Contours (`terrain.pmtiles`, 7.09 MiB, z5–z11):** Tilezen Terrain Tiles (SRTM/GMTED/ETOPO1) + on-demand `maplibre-contour`.
- **Aerial Drone (`drone.pmtiles`, z16–z21):** Douma Local Council 2.9 cm drone orthomosaic (OpenAerialMap, CC BY 4.0).
- **Boundaries & Search Index (`search-index.json`, 15,501 places):** OCHA COD-AB (2 governorates, 10 districts, 37 sub-districts, 100 Damascus neighborhoods) + 5,477 GeoNames + OSM places + 1,399 Overture businesses (`businesses.geojson`, merged with OSM, Arabic/Latin split normalization in `packages/shared/src/search.ts`).
- **Zoning Plan 101 & Esri Satellite (Records 81–87, `/admin` staff only):**
  - `packages/shared/data/zoning-plan-101.json` served via `GET /api/v1/manage/zoning`.
  - Draws above basemap roads/buildings over a clear-zone mask (`apps/web/src/map/zoning.ts`), with separate "Parks and gardens" toggle and staff-only Esri World Imagery switch (`apps/web/public/_headers` CSP updated for `/admin` only).
  - `apps/web/src/lib/marota-registration.ts` + `apps/web/src/map/marota-supplement.ts` normalize the 910 Marota Esri-calibrated shared records to Plan 101's registration and suppress overlaps when Plan 101 toggles are on.
- **Credits & Branding:** Always lead with `© SAAE`, folded behind the `"i"` control on phones; licensed OSM/Overture/ESA credits preserved as legally required; never show `"Source: OpenStreetMap"` on cards.

---

## 6. Live Infrastructure Summary (`$0` Tier)

| Resource | Exact Identifier / Details |
| :--- | :--- |
| **GitHub Repo** | `https://github.com/SAAE-Syria/GIS` (private; `obadasha22/GIS` redirects here) |
| **Cloudflare Account** | SAAE (`Saae.syria@gmail.com's Account`), Account ID `bec0f4a042e5f6ed2cde11b86bf0a105` |
| **Wrangler Profile** | Isolated from personal Double H login via `XDG_CONFIG_HOME` pointing to `.wrangler-saae` |
| **Preview Worker** | `damascus-gis-preview` → `https://damascus-gis-preview.saae-syria.workers.dev` |
| **Active Worker Version** | `8d68c1de-165e-44f4-a3d5-18f35194ac9f` (`git-15ffcda`, deployed 2026-11-23) |
| **Neon Project** | `GIS` (`curly-silence-09545399`, org `SAAE-Partners`) |
| **Neon Pilot Branch** | `pilot-v1` (`br-red-dream-bamiiklc`), migrations `001`–`012` applied, Neon Auth enabled |
| **Neon Object Storage** | Buckets `media` (public-read) & `private-media` on `pilot-v1` via `apps/api/src/v1/s3-bucket.ts`; public URL `https://br-red-dream-bamiiklc.storage.c-8.eu-central-1.aws.neon.tech/media` |
| **Pilot Admin Account** | `obadasha33@gmail.com` (active admin on `pilot-v1`) |
| **Removed/Unused** | Old personal Double H Worker `damascus-gis-preview.double-h-design.workers.dev` is obsolete — **NEVER deploy to or screenshot from Double H account** (`6516e042...`). |
