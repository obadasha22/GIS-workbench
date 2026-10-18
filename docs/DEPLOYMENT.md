# Hosted GIS preview

## Deployed Syria workspace

The owner's latest request removes frontend sign-in, expands the viewport to
Syria only and exposes the core GIS editor. Branch `feat/syria-open-gis` implements
this with browser-local storage, no frontend Auth/API requests and bundled country
and governorate boundaries. `build:preview` no longer requires Auth configuration.

The owner authorized deployment and a feature-branch push in chat on 2026-10-18.
The URL below now serves the Syria workspace. Worker version:
`ce2bf81d-ac7d-47d4-bda5-c7821296b1ee`. Deployment used Wrangler 4.151.1,
the existing account/environment and strict remote-configuration checks.
No live SQL or main push was performed for this update.
The Worker API keeps its previous JWT/membership protection and remains unactivated.
Local edits are not sent to Neon or shared with teammates. Existing hosted source
and local browser storage are separate; export/import GeoJSON to transfer work.

Use the `preview` environment only for any approved deployment; never push main.
Keep all boundary GeoJSON and provenance files in `apps/web/public/data` when
packaging. The runtime adds no new external service beyond the existing basemaps.
The following describes the earlier hosted/API preparation and is retained for
future protected collaboration; its login/UI instructions are superseded above.

The owner selected Cloudflare + Neon, without Docker or locally hosted services.

- Preview: https://damascus-gis-preview.double-h-design.workers.dev
- Worker: `damascus-gis-preview`, explicitly targeted by Wrangler's `preview` environment.
- Cloudflare account: `6516e042620840f22568ec1eaeef80e2` (the owner's personal account).
- The React build and Hono API share one origin. Static routes use SPA fallback;
  `/api/*` and health routes always reach the Worker.
- The public landing page contains only the basemap. It does not wait for Neon
  authentication, expose member layers, or provide anonymous write access.
- The login flow uses the existing GIS Neon Auth endpoint on `dev`. This preview
  origin was added to that branch's trusted domains. No production Auth changes.

## Build and deployment

The root `build:preview` script builds with the public Auth URL from
`apps/web/.env.example` and uses the hosted origin for the API. It does not need
or embed database credentials, or start a local server. `deploy:preview` runs
that build and deploys the explicitly named preview Worker.

Deployment requires owner authorization. Main is never pushed automatically.
Regenerate Worker types after configuration changes. Run the repository checks
and use Wrangler's dry-run before deployment. Hosted Playwright checks use the
`E2E_BASE_URL` environment variable and never start the local web server when it
is set. Live account-creating E2E requires separate approval and `E2E_LIVE_AUTH=1`.

## Shared editing is not activated yet

The API intentionally returns `setup_required` while `DATABASE_URL` is absent.
The preview has no database binding or approved editor/viewer IDs. A signed-in
user can see the map but cannot save until storage and access are configured.

The prepared `apps/api/migrations/001_shared_map.sql` enables PostGIS if missing
and creates a private `gis` schema with layers, features, spatial/foreign-key
indexes and append-only version snapshots. It grants no public access. It does
not alter auth tables, overwrite existing project data or touch production.

Before activation, obtain explicit approval for remote SQL, test the migration
and save/conflict behavior on an isolated Neon branch, then apply it to the GIS
`dev` database if approved. Configure a least-privilege Worker-only database role
and place its pooled connection string in the preview Worker's `DATABASE_URL`
secret. Do not put the connection string in a Vite variable, repository, issue
or build output. Add approved Neon Auth user IDs to `GIS_EDITOR_IDS` and
`GIS_VIEWER_IDS` and review the deployed settings. Membership defaults to deny.

Refresh fetches team changes; this is not realtime collaboration or offline sync.
The first editor supports points, lines and simple polygons, at most 500 vertices
per feature, 100 layers and 1,000 features in one loaded snapshot. Oversized
snapshots fail explicitly instead of silently hiding data. The SQL migration and
real PostGIS writes have not yet been executed or verified.

## Scope and remaining work

The existing public basemap still depends on OpenFreeMap/OSM and internet access.
Official administrative boundaries, imagery licensing, parcel ownership,
attachments, deletion workflows and offline sync remain outside this preview.
The assigned boundary task is https://github.com/obadasha22/GIS/issues/1.
Real iPhone/Safari and authenticated multi-user saves need separate verification.
