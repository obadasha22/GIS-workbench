# Handoff: 2026-11-24, GIS Pro GP-14 Clients' Map published basemap overrides, styled layers and ClientLayerPanel (record 97)

Branch: `obada/gis-wave3-portal-layers-overrides` (off `origin/main` `47f8284`, code commit `17b3797`). Author/agent: Antigravity (Worker Agent B, on behalf of Obada Shabanieh).

## Changes

- **Portal Data Layer (`apps/portal/src/data/{types.ts,api.ts,fixtures.ts,api.test.ts,fixtures.test.ts}`, `apps/portal/src/map/named-areas.ts`):**
  - Added `basemapOverrides(signal?: AbortSignal): Promise<PublishedBasemapOverride[]>` to `PortalData` and `ApiPortalData`, calling `GET /basemap-overrides` with Bearer auth and `cache: "no-store"`, validating via `publishedBasemapOverrideSchema.array()`, and returning `[]` gracefully on 404/501/502/503 or network unavailability.
  - Preserved `groups` + `layers` (`zIndex`, `style`, `minZoom`, `maxZoom`, `fieldSchema`, `extraProperties`, `MultiPolygon`/holes) via `publishedLayers()`, `loadPublishedMapLayers`, `usePublishedMapLayers`, and `useBasemapOverrides`.
  - Expanded demo fixtures (`SAMPLE_LAYER_GROUPS`, `SAMPLE_LAYERS`, `SAMPLE_BASEMAP_OVERRIDES`) with a sample project group, zoning polygon with courtyard hole + thematic hatch rules, 16 m route corridor, custom-colored buildings with opted-in `fieldSchema` properties, and sample `hide_building` + `clear_zone` overrides (never exposing internal `reason`).
- **Non-Destructive Published Basemap Overrides on `/` (`apps/portal/src/map/basemap-overrides.ts`, `apps/portal/src/map/basemap-overrides.test.ts`, `apps/portal/src/map/ResultsMap.tsx`):**
  - Snapshots original filters on all `openmaptiles` `source-layer: "building"` layers (`building-shadow`, `building`, `building-3d`) before applying overrides.
  - Composes non-destructive `hide_building` filters (`["!", ["in", ["coalesce", ["to-string", ["get", "source_id"]], ""], ["literal", ids]]]`) safely with any base filter and restores original filters cleanly when cleared.
  - Inserts `basemap-clear-zone-mask` directly above `building-3d`/`building` and below roads, labels, named areas, team layers, and listings, matching the basemap land background color (adapting via `MutationObserver` on theme changes) and emitting only `{ id }` in GeoJSON properties (never internal `reason`).
- **Upgraded Team GIS Layer Rendering on `/` (`apps/portal/src/map/portal-layers.ts`, `apps/portal/src/map/portal-layers.test.ts`, `apps/portal/src/map/ResultsMap.tsx`, `apps/portal/src/index.css`):**
  - Renders published `teamLayers` in deterministic group + layer `zIndex` order (`*-sort-key`), honoring `minZoom`/`maxZoom` reactively as the user zooms (raised `maxZoom` to `22`), `MultiPolygon`/polygon holes, `MultiLineString`, layer `style` (`fillColor`, `fillOpacity`, `outlineColor`, `outlineWidth`, `solid`/`dashed`/`dotted`/`none` outlines, custom `buildingColor`, canvas `diagonal`/`crosshatch`/`grid`/`dots` hatch patterns, attribute-driven `thematic` rules), `routes` metric right-of-way corridors + centerlines + one-way directional arrows, and per-feature `style` overrides.
  - Upgraded feature click card (`teamShapeCard` + `buildTeamFeatureCardData`) to display `name`, layer name, Karney WGS84 ellipsoidal / server `area` (and geodesic length + width for routes), building `floors`/`use`, and strictly opted-in `extraProperties` (`showToClients: true`) labeled in Arabic/English via `fieldSchema` while blocking internal notes.
- **Access-Package-Gated `ClientLayerPanel` & Bilingual i18n (`apps/portal/src/map/ClientLayerPanel.tsx`, `apps/portal/src/map/ClientLayerPanel.test.tsx`, `apps/portal/src/pages/SearchPage.tsx`, `apps/portal/src/i18n/locales/{ar,en}.json`, `apps/portal/src/i18n/locales.test.ts`):**
  - Added collapsible floating Layers button + drawer/popover on `/` showing only the server-filtered published groups & layers for the signed-in member, with group collapse + tri-state show/hide toggles, per-layer toggles, color/hatch swatches, thematic legend items, and complete hiding (`null`) when a member has 0 published layers.
  - Positioned in the responsive map tools column with mobile-safe width (`w-[min(19rem,calc(100vw-1.5rem))]`), logical CSS properties only, and automatic mobile sheet lowering to `peek` on open so it stays clear of the bottom sheet at `375 px`.
  - Added formal MSA Arabic + English keys with 100% parity verified by `locales.test.ts`.
- **Ownership boundary respected:** Changes are strictly limited to `apps/portal/src/**` (plus this handoff). `packages/**`, `apps/api/**`, `apps/web/**`, `apps/web/public/basemap/**`, `main`, Neon, and Cloudflare remain untouched.

## Verification

- `pnpm typecheck`: **passed** (0 errors across all 5 packages).
- `pnpm --filter @damascus/portal test`: **71 / 71 passed** across 14 test files (including new `basemap-overrides.test.ts`, `portal-layers.test.ts`, `ClientLayerPanel.test.tsx`, and expanded `api.test.ts`, `fixtures.test.ts`, `locales.test.ts`).
- `pnpm test`: **523 / 523 passed** across 76 test files (`packages/ui`: 4/4 in 1 file, `packages/shared`: 101/101 in 10 files, `apps/portal`: 71/71 in 14 files, `apps/api`: 136/136 in 16 files, `apps/web`: 211/211 in 35 files).
- `pnpm build`: **passed** (`apps/portal` and `apps/web` production bundles built cleanly).
- `pnpm run format:handoff && pnpm run test:handoff`: run before push (see push gate).
- **Not run:** Playwright `pnpm e2e`, live browser rendering against live Neon/Cloudflare credentials, or real-device iPhone/Android checks.

## Risks and next steps

- **Browser visual QA:** Run desktop (`1280 px`) and mobile (`375 px`) Arabic RTL + English visual verification against live/demo `/` with published `hide_building`, `clear_zone`, hatched `zoning`, `routes` corridors, and `ClientLayerPanel` toggles (plus signed-in Client Access Package filtering) before merging into `main`.
- **Backend migration prerequisite:** Live `GET /basemap-overrides` and expanded `GET /map-layers` (`groups`, `style`, `fieldSchema`, `extraProperties`) require migration `013_gis_pro.sql` on Neon `pilot-v1`; until then, `ApiPortalData.basemapOverrides()` gracefully falls back to `[]`.
