# Handoff: 2026-10-22 editor bug fixes from the QA review

Branch: `fix/editor-bugs`, stacked on `feat/place-search` (`c2d112c`, pull request #5, open)
because that branch rewrites the same map, panel, style and locale files. Not pushed. Commits:
`1165fb5` (first half) and the commit that adds this record. Author/agent: Claude Code (Claude
Opus 5.5), in the owner's sessions.

## Changes

- Why: the owner's QA review (Claude Docs report "GIS gap report and plan: Damascus & Rif
  Dimashq") found 10 editor bugs, and the owner chose "Fix the 10 bugs (Recommended)" first. An
  11th was found while fixing them. The owner also chose EOX Sentinel-2 2024 imagery
  (non-commercial) and browser-only storage with higher limits; both are now a decision-log row
  in `docs/PROJECT_BRIEF.md` and are not built yet.
- The 11 bugs, each with tests:
  1. Measure distance and Measure area opened the "New feature" form with a required name. They
     now open a measure view (`WorkspacePanel`, `data-testid="measure-panel"`): a hint, the
     length or perimeter, area, dunums and hectares once finished, "Save as feature" (then the
     usual form) and Cancel. `MapWorkspace` no longer counts a measurement as unsaved work, so it
     closes without the discard question, and Cancel resets the measuring state.
  2. The drawing form showed a hard-coded English "Area: … m²" and nothing for lines. It now uses
     `MeasurementSummary` in the interface language, as does `FeatureInspector`. The unused hints
     (`map.drawHelp`, `tools.shapeHelp`, `tools.freehandHelp`, `map.adjustShape`) now show for the
     tool in use.
  3. No length or area while drawing: the live readout from `1165fb5` now has its style
     (`.gis-readout`: under the drawing toolbar, centred like it, ignores clicks).
  4. Your own features had no labels: `area-labels`, `line-labels` and `point-labels` (from
     `1165fb5`), now checked in E2E.
  5. Clicking the basemap did nothing: click-to-identify (`identify.ts`, from `1165fb5`), with a
     card naming the feature, its kind, source and coordinates.
  6. There was no Print button (`map/WorkspaceTools.tsx` with `window.print()` is imported
     nowhere), and the browser's print put the panels over the map. A "Print map" button sits in
     the panel's tools. Print styles (`index.css`, `map/workspace.css`, class `gis-no-print`)
     leave out the header, panel, toolbar, controls, toasts, inspector, readout and popups, on
     white paper in either theme. Just before printing, `MapCanvas` scales the whole map, pins
     included, to fit 180 × 150 mm (A4 and Letter in either orientation) with CSS `zoom`. Under
     the map it prints a scale bar computed for that printed size (`printScale`,
     `metresPerPixel` in `spatial.ts`, with tests) and the map credits. A north arrow follows the
     map's rotation. `MapWorkspace` prints a header with the app name, the date (`ar-SY` month
     names, `en-GB`), a legend of the visible layers that have features, and the boundary
     disclaimer. Printing does not re-frame the map: both size observers ignore the print layout,
     so the view on paper matches its scale bar (an E2E check fails without this).
  7. The floating inspector covered the toolbar's Edit, Undo and Redo at 1440 px. It now sits
     below the toolbar (`md:top-32`), and from 1024 px beside the map controls instead of over
     them (`lg:end-20`). Its height is capped to the screen. On phones the scrolling toolbar
     shows a fade on each edge that has more buttons (`ActionDock`, `data-overflow-start/end`,
     right-to-left aware).
  8. Import errors were all "Import rejected". `parseImport`'s specific errors (from `1165fb5`)
     now reach the panel with their numbers in the interface language: not a FeatureCollection,
     too many features (names the count and the 1,000 limit), unsupported geometry, nested
     attributes, outside the region (each naming the feature number). The message sits under the
     Import button and stays until dismissed or replaced.
  9. The default layer kept the language it was created in. `lib/names.ts` `layerName()` shows
     the app's own layer names ("Working layer", "Imported layer") in the interface language
     wherever layers are listed, in the inspector, the table, the print legend and the layer
     form. Names people give are untouched.
  10. Copies and buffers were named after the button ("QA point · Create buffer · Copy"). They are
      now "QA point (copy)" and "QA point · buffer 250 m" (`copyName()`, Arabic "(نسخة)" and
      "· حرم … م"). Copies stay on top of the original, as in other GIS tools.
  11. The buffer radius slider was ignored and buffers were always 100 m. The radius now lives in
      `MapWorkspace` and drives the buffer; the inspector's button says "Create a 250 m buffer".
- New locale keys in `ar.json` and `en.json`: `tools.copyName`, `bufferName`, `bufferWith`,
  `measureHelp`, `measureDone`, `keepMeasurement`, and `print.printed`, `north`, `disclaimer`.
- E2E: the new `e2e/editor.spec.ts` (measuring without a name, the Arabic drawing panel, copy and
  buffer names with the radius and labels, the inspector layout, identify, print).
  `e2e/workspace.spec.ts` expects the specific import messages and the dismiss button.
  `e2e/fixtures.ts` types `project()` on the development map handle.
- Place data count (approved by the owner as a one-off; downloaded to the session's scratchpad,
  nothing committed or added to the map). Clipped to the COD-AB union and compared with the
  basemap's z14 OSM points of interest: 9,918 in all, Damascus 5,316, Rif Dimashq 4,602.
  - Overture Maps places, release `2026-10-21.0`: 11,514 in the bounding box, 6,476 inside the
    region (Damascus 4,365, Rif Dimashq 2,111). 99.7% come from Meta; the licence is
    CDLA-Permissive-2.0. 3,641 have Arabic names. Confidence: 1,020 at 0.8 or more, 2,388 from
    0.6 to 0.8, 2,168 from 0.4 to 0.6, 900 below 0.4. Top groups: food and drink 1,311, shopping
    1,030, services 896, health care 559, education 529, cultural and historic 470. 2,451 have no
    OSM point of interest within 50 m (1,443 none within 100 m); of those, 1,330 have a
    confidence of 0.6 or more and 253 of 0.8 or more, and 1,564 are in Rif Dimashq.
  - OCHA populated places on HDX (`syr_pplp_adm4_unocha_20180226`, updated 2018-03-09): 5,713 for
    Syria, 244 inside the region (Damascus 2, Rif Dimashq 242). 223 have a same-named entry
    within 3 km in the committed place search index (220 of them from OSM), and 17 of the other
    21 lie within 1 km of a named settlement there. The licence is "Humanitarian use only", not
    an open licence.

## Verification

All on this machine, against the Vite dev server on port 5173 (shared with the owner's other
session in this folder):

- `pnpm test`: shared 12, API 11, web 55 (new: `lib/names.test.ts`, the print scale tests in
  `spatial.test.ts`; `1165fb5` added the identify and import-error tests). `pnpm typecheck` was
  clean.
- `pnpm e2e`: 26/26 (desktop and mobile Chromium), the 16 earlier tests and 10 new ones. The
  print test was also run with the print guard removed, and it failed as it should.
- Browser check with a headless Playwright Chromium script, in Arabic and English, at 1440×900
  and at 390×844 (phone emulation, touch, device scale 3):
  - Measure distance showed "Distance 121 m" over the map and in the panel, with no name field.
    Cancel closed it without a question.
  - A rectangle showed the tool's hint, then the adjust hint. Its perimeter, area, dunums and
    hectares were in Arabic in the Arabic interface, with no Latin "Area:".
  - At 1440 px the inspector sat 10 px below the toolbar and clear of the map controls in both
    directions. On phones the toolbar reported and showed its end-edge fade, on the left in
    Arabic.
  - Print media with the `beforeprint` event: only the header, the map, the scale bar and the
    credits showed, in both languages. The legend named the default layer in the interface
    language, and the Arabic date read "٢٢ تشرين الأول ٢٠٢٦". From the dark theme the page was
    white with dark text. A zoom-14 view kept its zoom and centre, with a 1 km bar.
  - The page had no errors in the console.
- `pnpm build` passed; `apps/web/dist` has 6,553 files, as before.
- `pnpm run test:handoff` and `pnpm run format:handoff` passed with this record and `HANDOFF.md`
  in place. Prettier was clean on the changed files.

Not verified: a real print to paper or PDF through a browser's print dialog (only print media
emulation and the `beforeprint` event); printing in Firefox and Safari; real iPhone/Safari; screen
readers beyond the accessible names; any deployment.

## Risks and next steps

- The print layout depends on CSS `zoom` (Chrome and Edge, Safari, Firefox 126 and later). A
  browser without it would print the map at screen size, possibly cut off, and the scale bar
  would not match.
- The printed map is fitted to 180 × 150 mm; a long legend (many visible layers) can push the map
  onto a second page.
- Measurements are not saved or undoable. Starting another drawing tool replaces a measurement
  without asking, by design.
- Between 768 and 1023 px the inspector can still overlap the edge of the side panel and the map
  controls, as before.
- Arabic numbers: `Intl` with "ar" gives Latin digits in Chromium while the Arabic strings use
  Arabic-Indic digits, so one line can mix both (unchanged by this work). The printed date uses
  `ar-SY` and so Arabic-Indic digits. Choosing one style everywhere is an owner decision.
- `apps/web/src/map/WorkspaceTools.tsx` is still dead code; remove it in a later cleanup.
- Place data: Overture places could add about 1,300 to 2,450 points of interest that OSM lacks,
  mostly in Rif Dimashq, but most come from Meta with varied confidence and need review before
  any use. The OCHA populated places add little (21 names not in the index by name) and their
  "Humanitarian use only" licence does not fit the platform without OCHA's permission. Nothing
  was added; it needs an owner decision.
- Next: owner review. With the owner's approval, push `fix/editor-bugs` and open a pull request
  with base `feat/place-search`, or wait until pull request #5 merges. Then the EOX 2024 imagery
  layer and browser storage with higher limits (IndexedDB), as decided.
