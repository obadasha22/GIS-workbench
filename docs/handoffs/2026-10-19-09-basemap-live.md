# Handoff: Verified live Damascus/Rif deployment

Date: 2026-10-19 (Asia/Damascus).
Branch: `release/gis-basemap-live-20261019`. Author/agent: Codex.

## Changes

- The owner requested publication of Yousef's changes to main and verification
  that they went live. GitHub already had PR #2 merged at `ef853e5`, with passing
  CI. Created an isolated release worktree from that commit; preserved the other
  active worktrees and changed no application code or dependency versions.
- Deployed that exact application commit to the existing `damascus-gis-preview`
  Worker in account `6516e042620840f22568ec1eaeef80e2`, environment `preview`.
  Wrangler 4.151.1 dry run and strict deployment passed. The previous active
  version was `ce2bf81d-ac7d-47d4-bda5-c7821296b1ee`; the new active version is
  `4db5e695-e948-4c79-93da-44891b260538`, tagged `git-ef853e5`.
- Uploaded 6,458 new/changed static assets; Cloudflare reused 86 assets. No new
  services, secrets, database bindings, grants or SQL were needed.
- Updated README, deployment status and this summary to replace the obsolete
  statement that the live URL still serves the earlier Syria workspace.

## Verification

- Frozen-lockfile install completed and passed the package runner's supply-chain
  policy checks after initial registry timeouts. All 40 unit tests passed
  (6 shared, 11 API, 23 web); typecheck and production preview build passed.
  The existing large-JavaScript-bundle warning remains. No basemap regeneration,
  Java or Docker was needed; the build unpacked the committed 5,757 tiles.
- All 12 local Playwright tests passed on desktop and iPhone 13 emulation using
  the installed Chromium, including camera bounds, bilingual labels, failed-load
  retry, persistence, drawing and import. All nine handoff tests passed.
- Live HTTP checks passed: root HTML and the hashed entry script matched local
  production output exactly, as did style JSON, tile index, sample z14 tile,
  Arabic glyph PBF with an encoded font name, and both governorate boundary files.
  The sample tile starts with gzip magic bytes rather than HTML. Health returned
  200 and the protected unconfigured map API retained its expected 503 response.
- Hosted browser suite passed all 8 runnable cases on desktop/mobile Chromium,
  including console-error checks, persistence, import, drawing and failed-load
  retry. Four cases (two map-handle inspection specs across two devices) skip
  intentionally on hosted production builds; all ran locally. The existing
  cross-origin request guard passed. Manual browser inspection also confirmed the
  Arabic map finished rendering with the regional outline and enabled tools.
  Real iPhone/Safari, WebKit and Firefox were not tested.

## Risks and next steps

- Browser storage remains local and unencrypted; shared saving and the database
  migration remain inactive. No new data/security risks were identified from
  this deployment. Existing Liberty road-shield and missing-icon warnings remain.
- Boundaries are humanitarian COD-AB geometry rather than cadastral/legal data.
  Vertex validation does not guarantee entire segments stay inside concave edges.
- This final documentation-only commit records the already deployed application
  commit. Use the owner's exact-commit local main approval for the main push and
  remove that approval immediately after the attempt. Check CI after publishing.
- Future application changes need fresh validation, handoff and deployment
  authorization. Do not expose protected shared data or run live SQL implicitly.
