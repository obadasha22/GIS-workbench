# Current SAAE GIS System (`SAAE-Syria/GIS`) — Technical Audit & Gap Analysis vs. Full National Ministry GIS

**Audited Repository:** `C:\Users\LENOVO\.gemini\antigravity\scratch\GIS` (mirror of private `SAAE-Syria/GIS`, commit `3a7fcd1`, Record 80, pushed 6 Nov 2026).  
**Live Preview:** `https://damascus-gis-preview.saae-syria.workers.dev` (SAAE Cloudflare account `bec0f4a042e5f6ed2cde11b86bf0a105`, running Record 78 `72bbdeb3`, backed by Neon Postgres/PostGIS branch `pilot-v1` `br-red-dream-bamiiklc` with migrations `001`–`012` and removable demo data from Record 80).

---

## 1. Architecture & Stack Inventory (What Exists Today)

| Layer | Implemented Technology in `SAAE-Syria/GIS` (`3a7fcd1`) | Evidence / Paths |
| :--- | :--- | :--- |
| **Monorepo & Build** | `pnpm` workspace with 3 packages: `apps/web` (GIS editor + `/admin` Atlas Console back office), `apps/portal` (members map & real-estate portal at `/`), `apps/api` (Cloudflare Worker API serving unified SPA assets + `/api/v1`), and `packages/shared` (Zod contracts, bilingual catalog, LADM/LBCS/RESO standards, Arabic search folding). | `pnpm-workspace.yaml`, `package.json`, `apps/api/wrangler.jsonc` |
| **Database & Spatial Engine** | **Neon Serverless PostgreSQL + PostGIS** (`SRID 4326`), 12 applied SQL migrations (`001_shared_map.sql` through `012_access_simple.sql`), two isolated schemas (`gis` and `realestate`) with `REVOKE ALL FROM PUBLIC`, spatial GiST indexes, advisory transaction locks preventing overlapping parcels (`ST_Intersection > 1 m²`), and append-only triggers on audit tables. | `apps/api/migrations/001..012_*.sql` |
| **Authentication & 6-Role RBAC** | **Neon Auth (`better_auth`)** JWT verification + 6 roles (`admin`, `supervisor`, `editor`, `observer`, `agent`, `member`), account status (`pending`, `active`, `suspended`, `closed`), dual-admin approval for admin invitations (`012_access_simple.sql`), and per-client **Access Packages** (`011_access_packages.sql`) restricting visible categories, subtypes, deal types, team layers, prices, and contact details server-side. | `apps/api/src/auth.ts`, `apps/api/src/v1/access.ts`, `003_access.sql`, `011_access_packages.sql`, `012_access_simple.sql` |
| **Media & Document Storage** | **Neon Object Storage** (S3-compatible adapter `apps/api/src/v1/s3-bucket.ts`) with two buckets: public `media` (with automated 480px ~25KB WebP thumbnails cached for 1 year, Record 76) and `private-media` for staff-only parcel documents and ID verification uploads. | `apps/api/src/v1/s3-bucket.ts`, `002_realestate.sql` |
| **Self-Hosted Vector & Raster Basemap** | **MapLibre GL JS** reading self-hosted `PMTiles` unpacked to static assets (`basemap://` protocol, zero external requests, strict same-origin CSP): OpenStreetMap + **456,394 Microsoft/Overture AI building footprints** + **139,369 OSM buildings** (deduplicated, with 2.5D/3D building extrusion), **ESA WorldCover 10m landcover** (`landcover.pmtiles`), **Tilezen SRTM/GMTED shaded relief & contours** (`terrain.pmtiles`), **Douma 2.9cm drone orthomosaic** (`drone.pmtiles`, z16–21), **OCHA COD-AB boundaries** (adm1/2/3 + 100 neighbourhoods), **5,477 GeoNames places**, and **15,501 searchable Arabic/English places**. *(Note: EOX 10m satellite and WorldPop layers were built in `026-basemap` and hidden/removed in Plan v3 `p3/2-no-satellite`, but the build scripts remain in `scripts/basemap/`).* | `apps/web/src/map/`, `scripts/basemap/`, `HANDOFF.md` |

---

## 2. Database Schema & Standards Already Built (`001`–`012`)

1. **ISO 19152 LADM + APA LBCS + RESO Standards Mapping (`packages/shared/src/catalog/standards.ts` & `005_catalog.sql`):**
   - Already maps **Parcels (`realestate.parcels`)**, **Parties (`realestate.parties`)**, **Rights (`realestate.rights` in 2,400 classic Syrian shares / قيراط)**, **Building Units (`realestate.building_units`)**, and **Legal Classes (`mulk`, `amiri`, `matruka_murfaqa`, `matruka_mahmiya`, `khaliya_mubaha`, `waqf`)** directly to **ISO 19152 LADM** (`LA_Party`, `LA_SpatialUnit`, `LA_RRR`, `LA_AdministrativeSource`), **LBCS**, and **RESO**.
   - Already seeds **10 Syrian State Bodies** in `catalog_items` (`ministry_local_administration`, `cadastral_directorate`, `general_housing_establishment`, `ministry_finance`, `ministry_agriculture`, `ministry_public_works_housing`, `ministry_awqaf`, `ministry_defence`, `damascus_governorate`, `rif_dimashq_governorate`) and **7 Syrian Title Document types** (`طابو أخضر`, `طابو أسهم`, `حكم محكمة`, `وكالة كاتب عدل`, `عقد بيع`, `تخصيص جمعية أو مؤسسة إسكان`, `غير ذلك`).
2. **Public/Private Deal & Tender Engine (`004_v4_model.sql`):**
   - Already supports **`sale`, `rent`, `investment`, `partnership` (PPP), and `project`**, offer methods (**`direct`, `auction` مزايدة علنية, `tender` مناقصة** with `offer_deadline` and `announcement_ref`), investment forms (**`usufruct_lease`, `bot`, `ppp_contract` Law 5/2016**), and owner kinds (**`state`, `municipality`, `waqf`, `cooperative`, `private`**).
3. **Named Areas & Team Map Layers (`007`–`010`):**
   - Team-drawn **Named Areas** (`development`, `zone`, `landmark` — e.g., Marota City) with custom fill/outline/label styles (`008`), plus **Team Map Layers** (`general`, `buildings` extruded in 3D by floor count, `areas`) that can be selectively published to the client map (`009`, `010`).
4. **Tamper-Proof Append-Only Audit Logs (`001`, `002`, `003`, `006`):**
   - Every write records a full JSON snapshot in `gis.history` or `realestate.history` (protected by `append_only()` triggers).
   - Every view of a private owner's name requires a written reason and is logged in `realestate.owner_name_views`.
   - Every contact reveal is logged in `realestate.contact_reveals` with staff follow-up tracking (`followed_up_at`, `followed_up_by`).

---

## 3. Exact Gap Matrix: Current Damascus System vs. Full National Ministry GIS

| Capability Area | In Current SAAE Repo (`3a7fcd1`)? | What Is Missing to Become a Full National Ministry GIS |
| :--- | :--- | :--- |
| **1. Geographic Scope & Basemap** | **Partial (2 of 14 Governorates)** | Basemap tiles (`PMTiles`) and `realestate.region` clip are currently scoped to Damascus + Rif Dimashq (though `origin/feat/syria-open-gis` and the Oct 2026 research folder hold all 14 governorates, 62 districts, 272 sub-districts, 8,007 communities, 17,427 Overture places, and 8,123 OSM venues). Needs nationwide Planetiler PMTiles build (~150–250 MB for all Syria). |
| **2. Cadastral Coordinate System (`EPSG:22780`)** | **Missing (Currently `EPSG:4326` only)** | Needs projection + local GCP rubber-sheeting calibration for **Deir ez Zor / Levant Stereographic (`EPSG:22780`)** and **Syria Lambert (`EPSG:22770`)** so GDCA AutoCAD/paper sheets align within <0.5m of satellite/drone imagery. |
| **3. Multi-Registry & Damaged Folio Restitution** | **Partial (LADM 2,400 shares + 7 deed types built)** | Needs explicit multi-layer tenure status per parcel (Permanent `طابو أخضر` vs. Municipal `سجل مؤقت` vs. Housing Est. vs. Customary claim) + Law 33/2017 Damaged Folio Reconstruction workflow + MoJ Decision 2064/2025 Usurpation Freeze flag (`إشارة غصب بيّن`). |
| **4. Parcel Lineage (Split / Merge / Readjustment)** | **Partial (`status = retired` exists)** | Needs a parent-child `parcel_lineage` graph table tracking cadastral subdivisions (`إفراز`) and Law 23/2015 urban readjustment mergers while preserving historical parcel states. |
| **5. Executive 7-Section Ministry Dashboard & KPIs** | **Missing (Current UI is listing/map search)** | Needs the top-level **Ministry Executive Dashboard** (7 work-area tabs: Investment, Property/Land, Rebuilding/Zoning, Return/Camps, Services, Environment, Local Councils) with national -> governorate -> district -> neighborhood drill-down and live totals/charts. |
| **6. Municipal Projects, Budgets & 311 Services** | **Partial (`projects` table is real-estate focused)** | Needs a dedicated `municipal.projects` & `municipal.budgets` schema for the 159 city councils / 1,470 admin units (tracking contractor, % done, budget vs. spent, donor source, and 311 citizen service tickets). |
| **7. War-Damage & "Syria Without Camps" Field App** | **Partial (GPS Corner Tracker exists in `/admin`)** | Needs offline-first PWA field survey forms (IndexedDB + delta sync) pre-loaded with building footprints and UNOSAT priors to finish the 9 missing governorates of the MoLAE–UN-Habitat damage survey and triage the 60,000 homes. |
| **8. OGC Standard Web Services & ERP Integration** | **Missing (Custom `/api/v1` REST only)** | Needs standard **`OGC API - Features`**, **`OGC API - Tiles`**, and **WMS/WFS** endpoints + `.dwg`/`.dxf`/`.gpkg` connectors so QGIS, ArcGIS Pro, GORS, and the **Ejad Tech ERP** connect natively. |
| **9. Multi-Tenant Governorate Jurisdiction Scoping** | **Partial (6 roles + access packages exist)** | Needs **Geo-RBAC jurisdiction scoping** (`user.admin_area_pcode`) so an editor or supervisor in Aleppo or Hama can only edit records inside their assigned governorate/municipality while central MoLAE sees all 14. |
| **10. Sovereign / On-Premises Deployment Option** | **Missing (Cloudflare Worker + Neon Cloud only)** | While Cloudflare + Neon costs $0 for the pilot, a full national ministry system must support **sovereign deployment** inside the new Damascus Central Data Center (Docker/Kubernetes: Node/Hono API + PostgreSQL/PostGIS + MinIO S3 + Martin/PMTiles) with encrypted off-site backups. |
