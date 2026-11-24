# 06 — Operations, Testing, Hooks & Known Gotchas

---

## 1. Environment & Shell Rules (Windows 11)
- **Package manager:** `pnpm@11.10.0`.
- **PowerShell 5.1:** Does **NOT** support `&&`. Use `;` or `; if ($?) { ... }`. Never use `Get-Content`/`Set-Content` on Arabic/UTF-8 files (PowerShell 5.1 mangles Arabic/arrows — always use proper file tools or Python with `encoding="utf-8"`).
- **Git Bash local dev:** Run Vite with `MSYS_NO_PATHCONV=1 VITE_BASE="/"` so `/basemap/style.json` does not 404.
- **Commands handed to Obada:** Always run from a fresh shell in `$HOME` — use `git -C "<path>" ...` or `cd "<path>"; ...` on one line, never bare `npm` or `wrangler deploy`.

---

## 2. Standard Verification Commands

Run from the worktree root (e.g. `pnpm --dir "<worktree>" ...`):

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm run test:handoff
pnpm run format:handoff
```

- **Important:** `vitest` does **NOT** type-check test files! Always run `pnpm typecheck` **after** the final edit and before writing your handoff record.
- **Basemap file budget test:** Included in `pnpm test` (`scripts/basemap/file-budget.test.mjs`) to ensure the Worker stays under Cloudflare's 20,000-file static asset limit.
- **E2E tests:** `pnpm e2e` (Playwright, includes `e2e/zoning.spec.ts`).
- **Marota Python precision unit tests** (requires `shapely` + `pyproj` and `marota-all3-raw.json` beside `marota_all_blocks.py`):
  ```powershell
  python -m unittest discover -s docs/ai-handoff/marota-precision -p "test_*.py" -v
  ```

---

## 3. Database Testing (Local Docker PostGIS — P0.5 Guarded Harness)

- **Port `5432` to Neon is blocked/reset** on Obada's Damascus network. Any script touching Neon MUST use the WebSocket driver (`@neondatabase/serverless` Client with `neonConfig.webSocketConstructor = WebSocket`).
- **Local Docker PostGIS (`GIS-p05` harness, now in `obada/full-handoff-2026-11-24`):**
  - Default port `54329` is reserved by Windows Hyper-V/WinNAT on this machine; local Docker PostGIS listens on **`127.0.0.1:55432`** (`GIS_TEST_DB_PORT=55432`, documented in `docs/PILOT.md` §5).
  - `apps/api/scripts/test-db-target.mjs` enforces **fail-closed loopback + `gis_test` database only** (rejects query parameters/fragments and non-loopback hosts, never echoes credentials).
  - `apps/api/scripts/migrations.mjs` automatically discovers and applies all `apps/api/migrations/*.sql` in order (`001`–`012`+).
  - Run DB tests:
    ```powershell
    $env:GIS_TEST_DB_PORT='55432'; pnpm -C apps/api db:up; if ($?) { pnpm -C apps/api test:db }
    ```
  - **Fallback if Docker Desktop has stale sockets:** PGlite + PostGIS harness (see `apps/api/vitest.db.config.ts`).

---

## 4. Mandatory Push & Handoff Hook Protocol (`.githooks/pre-push` & CI)

Enforced locally by `.githooks/pre-push` (via `scripts/check-handoff.mjs`) and on GitHub Actions CI:

1. **Working tree must be 100% clean** (zero modified or untracked files — even `.claude/` or `.freebuff/` fails the hook!).
2. **Tip commit MUST update `HANDOFF.md`** and **add exactly ONE new `docs/handoffs/<unique-id>.md`** linked from `HANDOFF.md` using `(<path>)`.
3. **Required non-empty headings** in the new handoff file (copy `docs/HANDOFF_TEMPLATE.md`):
   - `## Changes`
   - `## Verification`
   - `## Risks and next steps`
4. **Previous `docs/handoffs/*.md` files are IMMUTABLE** — never edit or delete an earlier record!
5. **Formatting:** Run `pnpm run format:handoff` (Prettier) and `pnpm run test:handoff` BEFORE committing.
6. **Pushing to `main` (ONLY after explicit owner yes in chat):**
   - Never use GitHub's web "Merge" button on a multi-record branch (a merge commit bringing in 2+ handoff records fails CI's "exactly one new record in tip commit" rule). Instead, merge locally and add a single fresh tip record commit (or fast-forward when the tip already adds 1 record).
   - Set one-time local approval: `git config --local handoff.approvedMainCommit <exact-40-char-sha>`
   - Push `main`, then **immediately** unset: `git config --local --unset handoff.approvedMainCommit`.

---

## 5. Preview Build & Deploy Commands (ONLY After Explicit Owner Yes!)

Never run these without explicit owner approval in the current chat:

```powershell
# 1. Build unified Worker dist (/ + /admin + public Neon media URL)
$env:MEDIA_BASE_URL='https://br-red-dream-bamiiklc.storage.c-8.eu-central-1.aws.neon.tech/media'; pnpm build:preview

# 2. Deploy to SAAE Cloudflare Worker (NEVER personal Double H account!)
$env:XDG_CONFIG_HOME='C:\Users\LENOVO\.wrangler-saae'; pnpm -C apps/api exec wrangler deploy --env preview --keep-vars
```

- Always pass `--keep-vars` so Worker bindings, secrets, and the `0 3 * * *` cron trigger are preserved.
- Never edit variables in the Cloudflare dashboard (editing dashboard vars once published a stale bundle with 404 JS chunks).

---

## 6. Critical Traps Already Hit (Never Repeat!)

1. **Wrong Cloudflare account:** Default Wrangler login = personal Double H (`6516e042...`). GIS MUST use SAAE (`bec0f4a042e5f6ed2cde11b86bf0a105`) via `XDG_CONFIG_HOME` → `.wrangler-saae`.
2. **Wrong clone screenshots:** `.gemini/antigravity/scratch/GIS` has obsolete purple-button Double H screenshots — never use them for SAAE.
3. **Don't clobber Abd (`abd-sheikh`):** Always `git fetch origin` before starting or merging. Abd pushes Plan 101 islands directly to `Sheikh` / `main`.
4. **Demo vs real data (`docs/PILOT_DATA.md`):** Never mix demo records (`00000000-0000-4000-8000-*`) with real data on `pilot-v1`. Demo data was cleaned on 2026-11-17.
5. **Esri licence boundary:** Esri World Imagery is allowed under `/admin` staff console CSP only — never add it to `/` public/client portal until licensing is settled.
6. **Secrets hygiene:** Never read, print, or commit `apps/api/.dev.vars`, `.env*`, or `~/.claude/.credentials.json`.
7. **Arabic RTL & mobile QA:** Always check 375–430 px mobile width (iPhone Safari matters; avoid CSS scroll-driven animations), zero `letter-spacing` on Arabic, `<span class="ltr">` isolation on Latin/URLs/numbers inside Arabic prose, and clean console logs.
8. **Avoid reading giant generated files into AI context:** Never read `apps/web/public/basemap/style.json`, `apps/web/public/data/search-index.json`, `pnpm-lock.yaml`, `packages/shared/data/zoning-plan-101.json` in full, or raw base64 session exports.
