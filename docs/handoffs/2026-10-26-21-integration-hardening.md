# Handoff: 2026-10-26 integration branch, security headers, glued search names, dark airfields

Branch: `obada/integration`, local and not pushed. Author/agent: Claude Code (Claude Opus 5.5),
in the owner's session. Work happened in a separate worktree (`../GIS-integration`); the main
checkout with the uncommitted `fix/editor-bugs` work was read but not changed.

## Changes

- Integration: `obada/integration` starts from `obada/fix-undo-seed` (`41cb7f3`) and merges
  `fix/editor-bugs` (`1165fb5`, in `fa91db8`). `ceefa50` adds the second half of the editor
  fixes, which had been left uncommitted in the main checkout: the same patch, plus
  `apps/web/src/lib/names.ts` with its test, `e2e/editor.spec.ts` and the record
  `2026-10-22-17-editor-bug-fixes.md`. `HANDOFF.md` conflicts were resolved keeping every bullet.
- Search: some OSM and Overture names glue an Arabic and a Latin name without a space (14
  entries), so a hospital could appear twice. `unglue()` in `scripts/basemap/search-index.mjs`
  splits such a name into its Arabic and English parts (or just adds the space when the parts do
  not pair up), and `build-search.mjs` applies it before merging. The rebuilt
  `apps/web/public/data/search-index.json` has 15,501 places (was 15,502), 512 merged and no
  glued names left.
- Dark map: airfields (Mezzeh, Damascus International) stayed near-white on the dark basemap.
  `scripts/basemap/style-quality.mjs` adds `aeroway_fill`, `aeroway_runway` and
  `aeroway_taxiway` to the dark palette; `apps/web/public/basemap/style.json` was regenerated
  with `node scripts/basemap/apply-style-quality.mjs` (9 added lines).
- Security headers: `apps/web/public/_headers` gains a `/*` block with a same-origin Content
  Security Policy (`script-src 'self'`, `style-src 'self' 'unsafe-inline'` for MapLibre and
  inline styles, `img-src`/`worker-src` with `blob:` and `data:` for MapLibre workers and
  sprites, `frame-ancestors 'none'`), `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy` (geolocation for the GPS button only) and `X-Frame-Options`.
- API: the public `/healthz/db` answered with the database name and version; it now runs
  `select 1` and returns only `{ ok, db }`.
- Cleanup: `apps/web/src/map/WorkspaceTools.tsx` was not imported anywhere and was removed.

## Verification

- `pnpm test`: shared 12, API 11, web 68 passed. `pnpm typecheck` passed. `pnpm build`
  passed.
- Basemap and search script tests (`node --test scripts/basemap/*.test.mjs`): 50/50, including
  the new "glued Arabic and Latin names come apart, so their twin merges". The two Qatif
  hospital entries are now one, with `en` "Qatif National Hospital".
- Local desktop and mobile Chromium E2E (`pnpm e2e`): 28/28 on `ceefa50`, before this commit.
  Not re-run after it; the changes here touch no interface code.
- Content Security Policy: the production build served by `vite preview`, with the `_headers`
  values injected into every response through Playwright, loaded the map, tiles, terrain,
  land cover and the search index with no blocked request. The only report is Zod's feature
  check (`new Function("")`), which Zod catches and falls back from; `unsafe-eval` was
  deliberately not added.
- Dark map: the airfields render dark in headless Chromium at desktop width.
- `pnpm run test:handoff` and `pnpm run format:handoff` passed with this record and
  `HANDOFF.md` in place.
- Not run: the real Cloudflare `_headers` handling (only emulated), `/healthz/db` against a
  real database, real iPhone Safari, Firefox and WebKit.

## Risks and next steps

- When Neon Auth sign-in is wired into the web app, `connect-src` in `_headers` must gain the
  auth origin, or sign-in requests will be blocked.
- The headers apply only once deployed; the preview Worker still serves `main` without them.
- `obada/integration` carries five branches' worth of work (`feat/place-search`,
  `feat/overture-places`, `obada/map-overhaul`, `obada/fix-undo-seed`, `fix/editor-bugs`); merging
  it is equivalent to merging all of them. The owner decides whether it is pushed and how it
  reaches `main`.
- A DeepSeek work package (interface tasks) was prepared from `ceefa50` outside the repository;
  its result is to be reviewed on its own branch before it joins this one.
- No new data or deployment risks.
