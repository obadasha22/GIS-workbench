# SAAE Syria GIS — Complete AI Handoff Kit (`2026-11-24`)

Welcome. This folder (`docs/ai-handoff/`) is the complete, single-source-of-truth onboarding kit for any AI agent or engineer continuing work on **`SAAE-Syria/GIS`** — the Syrian Association for Artificial Intelligence (SAAE) geospatial land, real-estate, and urban zoning platform for Damascus & Rif Dimashq (plus its National GIS Ministerial Pitch track).

It consolidates:
- The full monorepo codebase through **Record 88** (including `abd-sheikh`'s Plan 101 zoning layer Records 81–85, Obada's deployed Marota alignment Records 86–87, P0.5 local PostGIS harness, verified `pilot-v1` demo cleanup, and compact map-pins optimization).
- All **5 Antigravity working sessions** from 18–23 Nov 2026 (National GIS Ministry pitch & research, GIS Pro `/grill-me` & real `.dwg` audit, Marota City ESRI z19 calibration & 3-block extraction) plus the Codex 2026-11-23 Marota alignment & preview deployment.

---

## 1. Mandatory Reading Order (5-Minute Orientation)

Read these files in order before making any edit:

1. **`AGENTS.md`** (repo root) — non-negotiable repo rules, `.githooks/pre-push` handoff protocol, i18n/RTL rules, `$0` free-tier rule.
2. **`HANDOFF.md`** (repo root) — latest chronological milestone log (Records 1–88).
3. **`docs/ai-handoff/01-SYSTEM-ARCHITECTURE.md`** — full monorepo map, DB schema (migrations `001`–`012`), 6-role RBAC, Client Access Packages, basemap pipeline, live SAAE Cloudflare + Neon infrastructure.
4. **`docs/ai-handoff/02-GIT-BRANCHES-AND-HISTORY.md`** — exact state of `main`, `Sheikh`, `obada/full-handoff-2026-11-24`, `obada/marota-reference-match`, and stale local clones.
5. **Read only the track file relevant to your active task:**
   - Upgrading `/admin/map` into a full survey-grade browser GIS (`GP-01`..`GP-14`) → **`03-GIS-PRO-ROADMAP-AND-DWG.md`** + `docs/plans/gis-pro-plan.md` + `docs/plans/gis-pro/GP-01.md..GP-03.md`.
   - Working on Marota City / Zoning Plan 101 / CAD extraction / ESRI calibration → **`04-MAROTA-CITY-CALIBRATION-AND-VERIFICATION.md`** + `docs/zoning/RULEBOOK.md` + `marota-precision/`.
   - Working on the Ministry of Local Administration & Environment (MoLAE) pitch deck, Financial Annex, or English donor deck → **`05-MINISTRY-PITCH-AND-RESEARCH.md`** + `ministry-pitch/`.
6. **`docs/ai-handoff/06-OPERATIONS-TESTING-AND-GOTCHAS.md`** — exact Windows PowerShell / Git Bash commands, local Docker PostGIS (`127.0.0.1:55432`), Wrangler SAAE profile, Neon WebSocket driver, and every known trap.
7. **`docs/ai-handoff/07-PRIORITIZED-NEXT-STEPS.md`** — exact prioritized backlog, open owner decisions, and verification gates.

---

## 2. Hard Rules (Never Violate Without Explicit Owner Yes in That Chat)

| Rule | Exact Constraint |
| :--- | :--- |
| **`main` is protected** | Never push or merge to `main` without explicit owner yes in the current chat. Authorized `main` pushes require setting `git config --local handoff.approvedMainCommit <full-sha>` and unsetting it immediately after. |
| **Live DB (`pilot-v1`) is read-only** | Never apply SQL, migrations, or data deletes to Neon `pilot-v1` without explicit owner yes. Write SQL files and test only against local PostGIS (`gis_test` on `127.0.0.1:55432`). |
| **No deploys unprompted** | Never run `wrangler deploy` or edit Cloudflare dashboard variables without explicit owner yes. |
| **Mandatory handoff per push** | Every push MUST end in a tip commit that updates `HANDOFF.md` and adds **exactly one** new `docs/handoffs/<unique-id>.md` linked from `HANDOFF.md`, passing `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm run test:handoff`, and `pnpm run format:handoff`. Previous records in `docs/handoffs/` are **immutable**. |
| **`$0` free tier only** | Cloudflare Workers Free + Neon Postgres/PostGIS + Neon Object Storage. Strict same-origin CSP (exception: Esri World Imagery is currently allowed on `/admin` staff console only, with commercial licence still an open question). Zero Google Maps scraping or links. |
| **Arabic-first RTL + i18n** | Every UI string MUST live in `apps/*/src/i18n/locales/{ar,en}.json`. Formal Arabic first, logical CSS properties (`ms-`, `me-`, `start-`, `end-`). Code & comments in English. |
| **Never fabricate facts** | Never invent company stats, quotes, parcel numbers, or ministerial figures. Never leak internal drafts, secrets, `.dev.vars`, or tokens. |
| **Discuss non-trivial calls** | Talk through trade-offs and options concisely with Obada before major architectural, UX, or scope choices. |

---

## 3. Snapshot of Live Production / Preview State (`2026-11-24`)

- **Repository:** `https://github.com/SAAE-Syria/GIS` (private; `obadasha22/GIS` redirects here).
- **Default branch (`main`) & `Sheikh`:** `a782d17` (Record 85, pushed 2026-11-23 by `abd-sheikh`).
- **Unified branch holding EVERYTHING:** `obada/full-handoff-2026-11-24` (stacks cleanly on `main` `a782d17` + deployed `obada/marota-reference-match` `7bc0e3c` + P0.5 local DB harness + pilot demo cleanup record + compact map-pins perf + GIS Pro plans + this entire `docs/ai-handoff/` kit + Record 88).
- **Live Preview URL:** `https://damascus-gis-preview.saae-syria.workers.dev`
  - **Cloudflare Account:** SAAE (`bec0f4a042e5f6ed2cde11b86bf0a105`), Worker `damascus-gis-preview`.
  - **Currently Deployed Worker Version:** `8d68c1de-165e-44f4-a3d5-18f35194ac9f` (tag `git-15ffcda`, built from `obada/marota-reference-match` `15ffcda` — includes Abd's Records 81–85 + Marota Plan 101 alignment).
- **Live Database:** Neon project `GIS` (`curly-silence-09545399`, org `SAAE-Partners`), branch `pilot-v1` (`br-red-dream-bamiiklc`).
  - Migrations `001`–`012` applied.
  - Demo data (37 listings / 192 rows / 164 objects) was **cleaned on 2026-11-17** (`8d8c227`). Real data intact (active admins, real listing + 3 photos, Marota City named area, 910 shared Marota regulatory features across 15 layers).
- **Live Media Storage:** Neon Object Storage on `pilot-v1` (`media` public-read bucket + `private-media` bucket; Cloudflare R2 is not enabled).

---

## 4. Folder Map (`docs/ai-handoff/`)

```text
docs/ai-handoff/
├── 00-START-HERE.md                             ← You are here
├── 01-SYSTEM-ARCHITECTURE.md                    ← Codebase, DB, RBAC, API, basemap, infra
├── 02-GIT-BRANCHES-AND-HISTORY.md               ← Branches, worktrees, commit lineage, stale clones
├── 03-GIS-PRO-ROADMAP-AND-DWG.md                ← GIS Pro /grill-me decisions, DWG audit, GP-01..14
├── 04-MAROTA-CITY-CALIBRATION-AND-VERIFICATION.md ← ESRI z19 Helmert fit, Plan 101 alignment, 910 records
├── 05-MINISTRY-PITCH-AND-RESEARCH.md            ← MoLAE 24-slide deck, research A–F, open decks
├── 06-OPERATIONS-TESTING-AND-GOTCHAS.md         ← Commands, hooks, Docker PostGIS, Wrangler, traps
├── 07-PRIORITIZED-NEXT-STEPS.md                 ← Ordered next tasks & owner gates
├── marota-precision/                            ← Tested Python/Node scripts, GeoJSON, verification CSV/MD
│   ├── marota_all_blocks.py
│   ├── test_marota_all_blocks.py
│   ├── extract_all3.mjs
│   ├── serve-gis.py
│   ├── marota-city-three-blocks-esri.geojson
│   ├── marota-gis-verification.md
│   └── marota-feature-review.csv
└── ministry-pitch/                              ← Research dossiers A–F, deck builder/verifier, 24-slide AR deck
    ├── research/
    │   ├── A-global-gis-designs-features.md
    │   ├── B-business-models.md
    │   ├── C-creative-deal-and-actors.md
    │   ├── D-syria-needs.md
    │   ├── E-current-system-audit.md
    │   └── F-audit-2026-11-21.md
    ├── scripts/
    │   ├── build_pitch_deck_ar.py
    │   ├── prepare_deck_assets.py
    │   └── verify_deck.py
    └── deliverables/
        ├── SAAE-Syria-National-GIS-Pitch-Deck-AR.html
        └── SAAE-Syria-National-GIS-Pitch-Deck-AR.pdf
```

---

## 5. Ready-to-Paste Onboarding Prompt for the Next AI

Copy and paste this prompt into a fresh AI session (Claude Code, Codex, Antigravity, OpenCode, etc.):

```text
You are continuing work on SAAE-Syria/GIS on branch obada/full-handoff-2026-11-24 (or main if already merged).
Before touching any file, read:
1. AGENTS.md
2. HANDOFF.md
3. docs/ai-handoff/00-START-HERE.md
4. docs/ai-handoff/01-SYSTEM-ARCHITECTURE.md
5. docs/ai-handoff/06-OPERATIONS-TESTING-AND-GOTCHAS.md
6. docs/ai-handoff/07-PRIORITIZED-NEXT-STEPS.md

Then read the specific track guide in docs/ai-handoff/ (03 for GIS Pro GP-01..14, 04 for Marota / Plan 101 zoning, or 05 for the MoLAE Ministry Pitch), check git status and git log --oneline -5, confirm our current task and branch with me, and never push to main, deploy, or run live SQL without my explicit yes in this chat.
```
