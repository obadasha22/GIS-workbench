# Handoff: 2026-11-25, GIS Brandkit v1.0 UI foundation in packages/ui (record 99)

Branch: `obada/gis-brandkit-foundation` (off consolidated Wave 3 `733aa62`). Author/agent: Antigravity (Main Boss, on behalf of Obada Shabanieh).

## Changes

- **Bundled GIS Brandkit v1.0 assets in `packages/ui` (zero external CDN requests, strict same-origin CSP intact):**
  - Copied self-hosted `Tajawal` WOFF2 fonts (`Regular 400`, `Medium 500`, `Bold 700`, `ExtraBold 800`) + `OFL-Tajawal.txt` into `packages/ui/src/assets/fonts/` and created `packages/ui/src/fonts.css`. Replaced all `@fontsource/cairo/*` imports in `packages/ui/src/base.css` with Tajawal only (Lexend is intentionally excluded from web code).
  - Copied all 8 official Brandkit v1.0 SVG logos (`horizontal`, `stacked`, `symbol`, `wordmark`, light + `_on-dark` variants) into `packages/ui/src/assets/brand/`, added `packages/ui/src/assets.d.ts` and `packages/ui/src/brand.ts`, and exported `<GisLogo />` + upgraded `BrandMark` in `packages/ui/src/components.tsx`.
- **Replaced UI design tokens & shared component primitives with Brandkit v1.0:**
  - Updated `packages/ui/src/tokens.ts` and `packages/ui/src/tokens.css` with all 4 brand colour scales (`blue`, `teal`, `green`, `slate` 50–900), light (`#F5F7FA` Mist / `#FFFFFF` / `#14305E` Summit Navy / `#037E87` Teal) and dark navy (`#0E1828` → `#172338` → `#1F2D45`, no shadows, `#38AEB7` Teal, soft off-white text) palettes, Brandkit semantic aliases (`--gis-bg-*`, `--gis-text-*`, `--gis-border*`), and Tajawal type scale roles (`.gis-display` through `.gis-small`, `>= 14 px` floor). Preserved `OWNER_COLORS` for live catalog compatibility.
  - Added `packages/ui/src/theme.ts` (`storedTheme`, `applyTheme` syncing both `.dark` and `[data-theme="dark"]`) and re-exported it from `apps/web/src/lib/theme.ts`.
  - Added `packages/ui/src/format.ts` (`formatGisNumber`, `formatGisCompact`, `formatGisDate`, Western digits `ar-SY-u-nu-latn` / `en-GB`).
  - Added Brandkit Style B icon rules in `packages/ui/src/base.css` (`.lucide, .gis-icon { stroke-linecap: square; stroke-linejoin: miter; }` + `[dir="rtl"] .gis-icon-rtl { transform: scaleX(-1); }`).
  - Updated `packages/ui/src/components.css` (Summit Navy `.gis-header` with `1 px` `--gis-header-line`, `--gis-primary-hover`, `--gis-surface-raised`, `15 px / 700` buttons, `16 px / 500` inputs, `>= 14 px` labels/chips/tables, zero dark-mode drop shadows).
  - Extended Tailwind `@theme inline` and `@custom-variant dark` in `apps/portal/src/index.css` and `apps/web/src/index.css` so both apps consume all new tokens cleanly.
  - Updated interim favicons (`apps/web/public/favicon.svg`, `apps/portal/public/favicon.svg`, and `180×180` Summit Navy `apple-touch-icon.png` with `GIS_symbol_on-dark.svg`).
- **Tests updated:** Expanded `packages/ui/src/tokens.test.ts` (brand scales + full light/dark WCAG AA checks) and added `packages/ui/src/theme-format.test.ts`.
- **Protected boundaries untouched:** `apps/api/**`, `packages/shared/**`, `apps/web/public/basemap/**`, `apps/web/src/map/zoning.ts`, `apps/web/src/map/marota-supplement.ts`, and `SAAE-Syria/GIS` `main` (`47f8284`).

## Verification

- `pnpm typecheck`: **passed** (0 errors across all 5 packages).
- `pnpm -r --workspace-concurrency=1 --if-present test`: **549 / 549 passed** across 81 test files (`packages/ui`: 8/8 including full Brandkit v1.0 scale parity and light/dark WCAG AA contrast verification; `packages/shared`: 101/10; `apps/api`: 136/16; `apps/portal`: 71/14; `apps/web`: 233/39).
- `pnpm run test:basemap`: **61 / 61 passed**.
- `pnpm build`: **passed** (`apps/portal` and `apps/web` bundle only self-hosted Tajawal WOFF2 + SVG logos; zero Cairo assets emitted).
- `pnpm run format:handoff` and `pnpm run test:handoff`: **passed** before push.
- **Not run:** Full per-page UI redesign inside `apps/portal/src/**` and `apps/web/src/**` (Phase 2), Playwright E2E, or live preview deploy.

## Risks and next steps

- **Phase 2 (parallel, zero file overlap on top of this commit):**
  - **Agent A (`apps/portal/**`):** Full Portal UI redesign (Landing page, Summit Navy Header + Light/Dark toggle, Search/Filters/Cards/Detail/Auth/ClientLayerPanel, map cluster/highlight colors, `>= 14 px` Tajawal pass, RTL directional icon mirroring, dark mode).
  - **Agent B (`apps/web/**`):** Full Back-Office & Team Map UI redesign (unified Summit Navy Header + Light/Dark toggle, `AdminLayout`, all Admin pages, `MapWorkspace`/`LayerTree`/`StyleEditor`/`FeatureInspector`/`CoordStatusBar`/`AttributeTable`, navy-slate `map-theme.ts` dark overlays, remove hardcoded `#1C6B4C`/emerald/amber classes, Tajawal legibility pass + `375 px` mobile check).
- **Cleanup follow-up:** `@fontsource/cairo` is no longer imported anywhere and can be removed from `packages/ui/package.json` when convenient.
