# 07 — Prioritized Next Steps & Open Owner Gates

This is the exact ordered backlog as of `2026-11-24` (after `obada/full-handoff-2026-11-24`, Record 88). Confirm priorities with Obada before starting any gated item.

---

## Priority 0 — Housekeeping & Sync Approval (Owner Yes Needed)
1. **Merge `obada/full-handoff-2026-11-24` into `main` (needs explicit owner yes):**
   - Currently `main` is at `a782d17` (Record 85), while the live preview already runs `15ffcda` (Record 86, from `obada/marota-reference-match`) and `obada/full-handoff-2026-11-24` cleanly unifies Records 86–87 + P0.5 local DB harness + `pilot-v1` demo cleanup record + compact map-pins (`1b774cb`) + GIS Pro plans + `docs/ai-handoff/` + Record 88.
   - Check `git fetch origin` first to see if `abd-sheikh` pushed any new island after `a782d17`.
2. **Optional Preview Deploy of `obada/map-pins` (`1b774cb`) (needs explicit owner yes):**
   - Live preview currently runs `15ffcda` (does not yet have the compact 10-value pin rows `1.21 MB → 580 KB` & 30 s focus throttle). Deploy only when Obada asks.

---

## Priority 1 — Security & Private Media (`P1` from `HANDOFF.md` / `GIS-p05`)
- **Status:** Not started; needs owner go-ahead.
- **Scope:**
  1. Bypass shared Cloudflare edge cache for every member-personalized catalogue answer (`Cache-Control: private, no-store`, strip `X-Client-Cache-Control`) so Client Access Package filtering can never leak across members.
  2. Authenticated private delivery for new protected media (authority documents / private uploads in Neon `private-media` bucket).
  3. Dry-run-only remediation script for any legacy public assets (no destructive deletes without explicit approval).
- **Verification:** Local Docker PostGIS DB tests (`127.0.0.1:55432`) + unit tests + `pnpm typecheck` + `pnpm build`.

---

## Priority 2 — GIS Pro Upgrade (`GP-01` → `GP-14`, Full-Control Survey-Grade Browser GIS)
- **Status:** Master plan (`docs/plans/gis-pro-plan.md`) and Wave 1 coder briefs (`docs/plans/gis-pro/GP-01.md..GP-03.md`) are committed and ready.
- **Two quick brief updates required BEFORE launching `GP-01` & `GP-02`:**
  1. In `GP-01.md`: `apps/api/scripts/local-db.mjs` is ALREADY updated to auto-discover migrations via `migrations.mjs` (from `ea7918c`) — tell the coder to add `013_gis_pro.sql` and keep `migrations.mjs` intact.
  2. In `GP-02.md`: Update the Marota Plan 101 reference test vector to **`EPSG:22780`** (proven by ESRI z19 calibration & Abd's `RULEBOOK.md`) alongside `EPSG:22770` support.
- **Execution Loop:** Branch from `obada/full-handoff-2026-11-24` (or `main` once merged), run Wave 1 (`GP-01` → `GP-02` → `GP-03`) via Freebuff (`DeepSeek v4.1 Flash`) or Codex/Claude, review the diff + run full gates + Docker PostGIS tests across `001`–`013`, then author Wave 2 briefs (`GP-04`..`GP-06`, carefully preserving Abd's `zoning.ts` & `marota-supplement.ts`).

---

## Priority 3 — Marota City / Zoning Plan 101 Continuation
- **Coordinate with Abd (`abd-sheikh`):**
  - Abd's `zoning-plan-101.json` currently has 3 islands (`SA183–SA186`, `SA178–SA182 / H30–H33 / Y197`, `B143–B144 / H34–H37`).
  - Obada's `docs/ai-handoff/marota-precision/marota_all_blocks.py` already has exact DWG handles for 3 **other** Marota blocks (`east-H14-M57`, `lower-H5-M87`, `upper-H9-S159` — 25 parcels incl. `S158`/`S159`).
  - Decide with Obada & Abd whether to promote those 3 blocks into `zoning-plan-101.json` (using `docs/zoning/RULEBOOK.md`) or wait until official surveyed ground control points arrive from the architect.
- **Open QA items:**
  - Verify signed-in `/admin/map` and `/` on a real physical iPhone (Safari) and Android device (including GPS corner tracker, Marota Plan 101 toggles, and invitation link flow).
  - Resolve Esri World Imagery commercial/production licensing before ever considering satellite imagery outside `/admin`.

---

## Priority 4 — SAAE Syria National GIS Ministerial Pitch Follow-Ups
- **Primary deliverable DONE & VERIFIED:** `docs/ai-handoff/ministry-pitch/deliverables/SAAE-Syria-National-GIS-Pitch-Deck-AR.html` & `.pdf` (24 slides, Arabic RTL).
- **Open items (awaiting Obada's call):**
  1. **Confidential Financial Annex** (matching Syrian Sovereign Editorial style, using `ministry-pitch/research/B-business-models.md` — `<$250k` Phase 1 FFP, `$30k–$60k/gov/yr` SLA, 3-year self-financing revenue math).
  2. **24-Slide English Donor Mirror Deck** (LTR, `Georgia` + `Segoe UI`, English SAAE screenshots) for Creative Associates / international donors.
  3. **5-Minute Live Demo Script** synchronized with Slide 24 for `https://damascus-gis-preview.saae-syria.workers.dev`.
  4. **Pre-meeting readiness:** Test sign-in on `damascus-gis-preview.saae-syria.workers.dev` and test projector readability in the Ministry room.

---

## Priority 5 — Production Readiness Leftovers (From Earlier Records)
- **UX-13 (Cloudflare Turnstile):** Code ready; activates once owner sets `TURNSTILE_SECRET` & `VITE_TURNSTILE_SITE_KEY`.
- **UX-16 (Automated DB Backup):** Activates once GitHub repository secrets are configured.
- **Quarterly Basemap Refresh PR:** Requires enabling "Allow GitHub Actions to create and approve pull requests" in repo settings.
- **V4-9 Legacy Table Cleanup:** Deferred until after pilot acceptance + explicit owner yes.
