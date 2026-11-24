# 05 — SAAE Syria National GIS Ministerial Pitch & Reconciled Research

*Sources: Antigravity Chats `9f1b90aa-b96d-49e3-920b-29bdb8d53079` (2026-11-18..21) and `34114f41-deed-4729-9493-a34a2d15fd8b` (2026-11-21). All deliverables, scripts, and research dossiers `A`–`F` are preserved in `docs/ai-handoff/ministry-pitch/`.*

---

## 1. Strategic Mission
Prepare an executive ministerial pitch for **Syria's Ministry of Local Administration and Environment (MoLAE — وزارة الإدارة المحلية والبيئة)** branding the platform under **SAAE** as **«أطلس سوريا · المنصة الجيومكانية الوطنية»** — designed to win a **Green Light / MoU for a 90-day Phase 1 Damascus pilot** while proving full national scalability across all 14 governorates and diplomatically uniting the Ministry's existing digitization initiatives.

---

## 2. All 9 Locked Strategic & Editorial Decisions (Do Not Reopen)

1. **Meeting Goal:** Win a **Green Light / MoU for a 90-day Phase 1 Damascus pilot** while demonstrating national scalability and unifying existing Ministry tracks.
2. **Format & Language:** **24-slide Arabic RTL Executive Live Deck** (`1280×720px`, 16:9 widescreen) — crisp, projector-ready, non-technical, zero software jargon.
3. **Unified Capability Framing (CRITICAL):** Present existing Damascus capabilities and national GIS capabilities **seamlessly as one unified platform** with **zero "not built yet / future / missing" (`غير مبني` / `غير موجود`) disclaimers**. Prove immediate readiness via live Damascus screenshots, Douma 2.9 cm drone imagery, and real 14-governorate + 100 Damascus neighborhood vector cartography; place governorate expansion cleanly on the 3-Phase Rollout Roadmap.
4. **Diplomatic Integration Stack (Zero Criticism, Zero Overlap):** Respectfully position SAAE as the sovereign geospatial brain uniting all 4 complementary Ministry tracks:
   - **Creative Associates (2 Nov 2026):** 5 regional archiving centers + Damascus central data center (document scanning/OCR, zero GIS).
   - **Saudi Ejad Tech (`إيجاد تيك`, 16 Sep 2026):** administrative ERP across `~1,470` administrative units (`470` core active) + `14` GDCA branches (tabular ERP, zero GIS), supporting «صفر ورقيات» & `معاملاتي` / `أنجز`.
   - **Türksat (`توركسات`) & Turkish Land Registry (TKGM / TAKBİS / MEGSİS, 2026 MoU):** cadastral/survey modernization workflows.
   - **UN-Habitat / GORS / MoCIT `Digital Syria`:** spatial baseline & open datasets.
5. **Business Model & Pricing Visibility:** Show the 3-Horizon Self-Financing Business Model + Foreign Cost Benchmarks (`$0` annual foreign software licensing vs. `$1M–$3M+/yr` / `$5M–$15M+` 5-yr foreign vendor lock-in). **NEVER put SAAE dollar fees on the main slide deck** — keep Phase 1 `<$250k` US FAR SAT FFP milestones, Governorate SLA tiers (`$30k–$60k/gov/yr`), and 3-year revenue math strictly for a separate **Confidential Financial Annex** (source math is in `ministry-pitch/research/B-business-models.md`).
6. **Verified Global & Regional Evidence:** Reconciled across primary sources (`ministry-pitch/research/F-audit-2026-11-21.md`):
   - **Amman (`GIZ SoWas` / GAM):** `−31%` yearly collection cost (`$88 → $61`/ton), `−65%` fuel in Zahran pilot, `41,000+` containers / `22` districts.
   - **Georgia (`NAPR`):** `39 → 9` days (DB 2007) → `1–4` days, 100% self-funded, `2.09M` free-surveyed parcels, `1.47M` new owners, `>95%` map coverage (Dec 2025).
   - **Rwanda (`LTR / LAIS`):** `10.4–11.4M` parcels at `~$7` (`$5–$7`)/parcel (`£50M / $67.5M` shared donor pool), `10×` transactions, bribery index `12` vs `60` in Uganda; operational rule: link claims to map on Day 1 (`IGC 2019`).
   - **Kampala (`KCCA`):** `×2.4` property tax (`24 → 58B UGX` = `47%` own revenue), `340k` addresses / `7,500` roads; warning: `37%` unpaid in 2024 ("the map finds, collection must follow").
   - **Uganda Warning (`UgNLIS` / WB `ICR00211` 2025):** `$199.8M` programme, `397k` parcels marked, only `135k` titles issued by Aug 2025 ("Scanning is not reform").
   - **Ukraine (`DREAM` + `RDNA5`):** `12,596+` projects / `~$42.5B` across `1,286` hromadas (`87%`), feeding `$588B` RDNA5 (Feb 2026).
   - **Saudi Arabia (`Balady` / `RER` / `Furas`) & Dubai (`Law 6/2001` / `Makani`), Freetown (`×3` collected / `×5` potential), Denmark (`€62M` vs `€2M`), Kosovo (`2000`).**
   - **Syria Macro Facts:** World Bank `$216B` reconstruction (`$82B` infra 38%, `$75B` housing 35% / `>31%` stock damaged, `$59B` non-res 27%; `$108B` direct damage); SANA `23` of `159` city councils funded (`14.5%`); MoLAE `996k` digitized property files & e-registration live since 24 Mar 2026 in 4 governorates; Ministerial Decision No. `1000`; Law `33/2017` & MoJ Decision `2064/2025`; «سوريا بلا مخيمات» (`60,000` homes, `$1.8B`); GCF `WATER-RES` (`$27.7M`); `12` MoLAE Directorates mapped cleanly to `7` dashboard sections.
7. **Visual Identity ("Syrian Sovereign Editorial" — ZERO Neon):** Warm Alabaster `#FAF8F4`, Crisp Ivory `#FFFFFF`, Deep Damascus Petrol-Forest `#113434` / `#0B2223`, SAAE Emerald `#13503C`, Antique Brass `#9C7A3C` / `#C9AB72`, Olive Sage `#1B5E46`, Damascene Terracotta `#9A422B`, Prussian Slate `#29435C`. Local `Dubai` Arabic font, zero `letter-spacing` on Arabic, strict RTL + `<span class="ltr">` isolation.
8. **SAAE-Only Screenshots (Strict Trap Avoidance):** **NEVER** use old purple-button screenshots from `scratch/GIS` (`double-h-design`). Only use SAAE emerald `#13503C` screenshots, real 2.9 cm Douma drone tiles from `drone.pmtiles`, and official `syria-ADM1` + `damascus-rif-neighbourhoods` vector paths. Strip all dev labels (`Sample admin 1`, `Test area`).
9. **Zero Technical / Draft Leaks:** Automated audit (`verify_deck.py`) MUST pass with **0 hits** for forbidden tokens (`double-h-design`, `PostGIS`, `PMTiles`, `MapLibre`, `Cloudflare`, `Neon`, `SQL`, `EPSG`, `WebP`, `غير مبني`, `غير موجود`, `Draft for the founder`, `[Founder to decide]`, `Say it was built with AI tools`, `500,000` unconfirmed claim, or SAAE fee quotes).

---

## 3. Preserved Deliverables & Scripts (`docs/ai-handoff/ministry-pitch/`)

- **Final Verified 24-Slide Arabic Deck (`2026-11-21`):**
  - `deliverables/SAAE-Syria-National-GIS-Pitch-Deck-AR.html` (`1.51 MB`, 100% offline self-contained; presenter mode `P`, speaker notes `N`, slide grid `G`, timer `T`, blank curtain `B`, fullscreen `F`, RTL arrows).
  - `deliverables/SAAE-Syria-National-GIS-Pitch-Deck-AR.pdf` (`1.85 MB`, exact 24 widescreen `960×540 pt` 16:9 pages).
  - Verified by `verify_deck.py`: 24/24 slides, 24/24 PDF pages, 0 forbidden words, 0 overflow, 0 console/page errors, all 24 PNGs visually inspected.
- **Research Dossiers (`research/`):** `A-global-gis-designs-features.md`, `B-business-models.md`, `C-creative-deal-and-actors.md`, `D-syria-needs.md`, `E-current-system-audit.md`, `F-audit-2026-11-21.md`.
- **Scripts (`scripts/`):** `build_pitch_deck_ar.py`, `prepare_deck_assets.py`, `verify_deck.py`. *(Note: the scripts currently reference the original Antigravity brain directory paths for raw screenshot inputs; if rebuilding from scratch, update `OUT_DIR` / asset paths at the top of `build_pitch_deck_ar.py` first.)*

---

## 4. Open Next Deliverables on This Track (Awaiting Owner Direction)
1. **Confidential Financial Annex** (AR or EN, Syrian Sovereign Editorial style): Phase 1 `<$250k` US FAR SAT FFP milestones, Governorate SLA tiers (`$30k–$60k/gov/yr`), Multi-Donor module pricing, and 3-year self-financing revenue model from `research/B-business-models.md`.
2. **24-Slide English Donor Mirror Deck** (LTR, `Georgia` + `Segoe UI`, English SAAE screenshots) for Creative Associates / international donors.
3. **5-Minute Live Demo Script** synchronized with Slide 24 for `https://damascus-gis-preview.saae-syria.workers.dev` + pre-meeting sign-in check + physical projector test.
