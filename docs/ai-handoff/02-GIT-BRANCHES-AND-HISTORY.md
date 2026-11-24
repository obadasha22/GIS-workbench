# 02 — Git Branches, Commit Lineage & Local Clones Map

Because multiple AI tools (Claude Code, Codex, Antigravity, Freebuff/DeepSeek, Kimi) and teammates (`abd-sheikh`, `yousef sabbagh`) have worked on `SAAE-Syria/GIS`, knowing which branch holds what is essential to avoid regressions or dropped commits.

---

## 1. Canonical Branch State (`2026-11-24`)

| Branch | Where | Base / Tip | Status & Contents |
| :--- | :--- | :--- | :--- |
| **`main`** | GitHub `origin/main` | `a782d17` (Record 85, 2026-11-23) | Production default branch. Holds Records 1–80 (`3a7fcd1`) + Abd's Records 81–85 (Plan 101 zoning layer, clear zone, parks, 3rd island `B143–B144/H34–H37`, Esri satellite switch on `/admin`, `docs/zoning/RULEBOOK.md`). |
| **`Sheikh`** | GitHub `origin/Sheikh` | `a782d17` (Record 85) | Identical to `main`. Abd's active working branch for Plan 101 islands. **Do not push to or rewrite `Sheikh`.** |
| **`obada/marota-reference-match`** | GitHub + local `2026-11-23/.../GIS-marota-reference` | `7bc0e3c` (Records 86–87, on top of `a782d17`) | **Currently deployed on live preview (`8d68c1de`, tag `git-15ffcda`).** Aligns Obada's 910 Marota Esri-calibrated shared features to Plan 101's `EPSG:22780` + `[-33.5, 27.5]` m frame and suppresses overlaps when Plan 101 / Parks toggles are on. |
| **`obada/full-handoff-2026-11-24`** | GitHub + local `work/GIS-handoff` | **Recommended active branch (Record 88)** | Cleanly integrates EVERYTHING on top of `origin/main` (`a782d17`):<br>1. `obada/marota-reference-match` (`15ffcda` + `7bc0e3c`, Records 86–87)<br>2. P0.5 local PostGIS harness (`ea7918c` cherry-picked)<br>3. Verified `pilot-v1` demo cleanup record (`8d8c227`)<br>4. Compact 10-value map pins + 30 s focus throttle (`1b774cb` cherry-picked)<br>5. GIS Pro Master Plan + Wave 1 briefs (`docs/plans/gis-pro-plan.md`, `docs/plans/gis-pro/GP-01..03.md`)<br>6. Full `docs/ai-handoff/` folder (docs `00`–`07`, `marota-precision/`, `ministry-pitch/` research `A`–`F` + scripts + 24-slide HTML/PDF)<br>7. Fresh `HANDOFF.md` + Record 88 (`docs/handoffs/2026-11-24-88-full-project-sync-and-ai-handoff.md`) |

---

## 2. Historical / Superseded Local Branches (Now Gathered — Do Not Re-Apply Blindly)

All useful work from these branches has already been gathered into `obada/full-handoff-2026-11-24`:

| Old Local Branch / Worktree | Tip | What It Held | Disposition |
| :--- | :--- | :--- | :--- |
| `obada/atlas-v2-exclusion` (`work/GIS-p05`) | `8d8c227` (off `3a7fcd1`) | P0.5 local PostGIS harness (`ea7918c`) + `pilot-v1` demo cleanup (`8d8c227`) + uncommitted `HANDOFF.md` | **Gathered** into `obada/full-handoff-2026-11-24`. |
| `obada/map-pins` (`work/GIS-map-pins`) | `b2f7ac1` (off `4c117d5`) | Compact 10-value pin rows + 30 s focus throttle (`1b774cb`) + old Record 79 deploy doc (`b2f7ac1`) | Code commit `1b774cb` **gathered** cleanly into `obada/full-handoff-2026-11-24` (zero conflicts, all tests pass). Stale `b2f7ac1` omitted because live preview is now at Record 87. |
| `obada/gis-pro` (`work/GIS-pro`) | `3a7fcd1` + untracked plans | `docs/plans/gis-pro-plan.md`, `docs/plans/gis-pro/GP-01..03.md`, `marota-block-H14-M57.geojson` | Plans & Wave 1 briefs **gathered** into `obada/full-handoff-2026-11-24`. Start future `GP-01` work off `obada/full-handoff-2026-11-24` (or `main` once merged), **not** off old `3a7fcd1`! |
| `obada/marota-dwg-cleanup` (`2026-11-23/.../GIS-marota`) | `ba2386a` (off `3a7fcd1`) | Earlier 2026-11-23 DWG-first Marota view + Compare toggle (`marota-plan.ts`, `marota-plan-data.json`) built before syncing with Abd's Plan 101 on `main` | **Superseded** by `obada/marota-reference-match` (`7bc0e3c`) which sits cleanly on top of Abd's Plan 101. Kept locally for reference only (note: its `R244`/`R246`/school/roundabout audit findings are preserved in `docs/ai-handoff/marota-precision/marota-gis-verification.md` and `marota-feature-review.csv`). |
| `p3/g1-fixes` (`.gemini/antigravity/scratch/GIS`) | `3bbf569` + old dirty edits | Pre-Phase-3-merge checkout from 2026-11-01 | **STALE — DO NOT TOUCH OR MERGE.** Contains old purple-button screenshots in `test-results/` and `docs/evidence/` from the personal Double H era. |
| `obada/demo-data`, `obada/access-simple`, `obada/admin-simple`, `codex/named-area-display` | `3a7fcd1` / `08947d1` / `4c117d5` / `63a0f59` | Already merged into `main` (Records 64–80) | Historical worktrees only. |

---

## 3. How to Merge `obada/full-handoff-2026-11-24` into `main` (When Owner Approves)

Because `obada/full-handoff-2026-11-24` is a clean fast-forward descendant of `origin/main` (`a782d17`) and its tip commit adds **exactly one** new handoff record (`2026-11-24-88-full-project-sync-and-ai-handoff.md`) linked from `HANDOFF.md`, merging it into `main` (ONLY after explicit owner yes in chat!) is a clean fast-forward:

1. Check `git fetch origin` first to confirm `abd-sheikh` hasn't pushed a Record 86+ to `origin/main` in the meantime.
2. If `origin/main` is still `a782d17`, fast-forward `main` to `obada/full-handoff-2026-11-24`, set `git config --local handoff.approvedMainCommit <tip-sha>`, push `main`, and immediately `git config --local --unset handoff.approvedMainCommit`.
3. If `origin/main` moved ahead (e.g., Abd added a 4th island to `zoning-plan-101.json`), merge `origin/main` into your branch, resolve `HANDOFF.md` cleanly, add a fresh tip handoff record (e.g. Record 89), re-run all checks, and then push with explicit owner approval. (See `docs/ai-handoff/06-OPERATIONS-TESTING-AND-GOTCHAS.md` for why GitHub's web "Merge" button can fail CI's 1-record-per-tip rule!)
