# Handoff: 2026-10-21 preview deployment of eb4cf94 and a quarterly basemap refresh

Branch: `chore/quarterly-basemap-refresh`, based on `main` (`eb4cf94`). Code commit:
`78aed15`. Author/agent: Claude Code (Claude Opus 5.5).

## Changes

- Deployment (no repository change): the owner approved in chat a deployment of `main`
  `eb4cf94` (merge of pull request #3) to the preview. Sequence:
  - Ran from a clean checkout of `main`, logged in to Wrangler with the owner's own
    Cloudflare login. That login reaches the project account
    `6516e042620840f22568ec1eaeef80e2`.
  - `pnpm build:preview` and a `--dry-run` showed the same bindings as before and no
    secrets.
  - `wrangler deploy --env preview --tag git-eb4cf94` uploaded 2,538 new or changed files
    (4,014 already present).
  - Result: Worker version `fb30bc17-9255-435e-a35c-0bf4c7f6b184`, Wrangler 4.151.1.
  - No SQL, secrets, bindings or `main` push.
- Refresh schedule (`.github/workflows/basemap-refresh.yml`): the cron runs on the 5th of
  January, April, July and October instead of every month, and the workflow is renamed
  "Quarterly basemap refresh"; it still runs on demand.
  - Why: the owner asked for the best option for repository growth. Each refresh commits
    a new ~30 MiB PMTiles archive that git cannot delta-compress, about 360 MiB a year
    when monthly and about 120 MiB a year when quarterly.
  - Rejected for now: GitHub Release assets would stop the growth, but the repository is
    private, so every machine and CI job would need a GitHub login to fetch the archive,
    and the first `pnpm dev` would download it. They are the next step if the repository
    nears 500 MiB.
  - Git LFS was not chosen because its bandwidth is metered on every clone and CI run.
- `scripts/basemap/refresh-handoff.mjs`: the generated record and pull-request texts say
  "basemap refresh" instead of "monthly basemap refresh", so on-demand runs read right.
- Docs:
  - `docs/DEPLOYMENT.md` records this deployment under "Current state". Its section
    "Monthly refresh" becomes "Quarterly refresh". Its stale archive figures are corrected:
    30.17 MiB and 456,394 AI-detected buildings, instead of 17.42 MiB and 459,448.
  - `README.md` now says "every three months" instead of "monthly".
  - `docs/PROJECT_BRIEF.md` has a new decision-log row dated 2026-10-21.
  - `HANDOFF.md` is updated.

## Verification

- On `main` `eb4cf94` before deploying: `pnpm install --frozen-lockfile`, `pnpm test`
  (shared 6, API 11, web 30), `pnpm typecheck` and `pnpm build:preview` (6,552 files)
  passed. Its tree is identical to `b920831`, which passed local E2E 14/14 for record 14.
- Live checks on https://damascus-gis-preview.double-h-design.workers.dev:
  - Files: the entry script `assets/index-B4YcmSKl.js` matched the build.
    `/basemap/tiles/index.json` returned JSON. `/basemap/tiles/14/9843/6571.pbf` returned
    200 with gzip bytes (`1f 8b`). The Noto Sans Regular `1536-1791.pbf` glyph file was
    binary, not HTML. The land-cover file's SHA-256 matched the sidecar (`956a0467…`).
  - Headless Chromium at 1280×800 and 390×844, in Arabic and English:
    - The map was ready in 3.0–4.7 s.
    - No request left the preview origin, and there were no console errors.
    - The page was as wide as the screen and the credits were on screen.
    - The canvas label followed the language.
  - Measured transfer of start-up GeoJSON (Cloudflare compression):
    - Phone: 745 KB, of which 605 KB is land cover.
    - Desktop: 935 KB, because sub-districts load at z8.
    - Record 14's local brotli estimate (476 KB on a phone) was lower than Cloudflare
      actually sends.
  - Hosted E2E (`E2E_BASE_URL` set) passed 8. The 6 that inspect the development-only map
    handle were skipped by design. It used the installed Chromium 1243 through a temporary
    config outside the repository, as in record 14.
- After the schedule change: `pnpm run test:basemap` 28/28; `pnpm run test:handoff` 9/9 and
  `pnpm run format:handoff` passed; Prettier on the edited docs and workflow is clean. The
  workflow change was not run on GitHub (its first scheduled run is 5 January 2027).

Not verified: real iPhone/Safari, Firefox, slow mobile networks; the refresh workflow on
GitHub.

## Risks and next steps

- The refresh still cannot open its pull request until an admin enables Settings > Actions
  > General > "Allow GitHub Actions to create and approve pull requests". The owner has
  > write access, not admin, so the colleague must enable it. Without it a run pushes its
  > `bot/basemap-<date>` branch (about 30 MiB) and then fails.
- Data is fresher only every three months; run the workflow by hand when OSM or Overture
  gains something important.
- Existing history (about 64 MiB packed) is unchanged; nothing was rewritten.
- Next: merge this pull request (no deployment needed); the owner checks the live preview
  on a real phone; then the next feature (place search is the suggested one).
