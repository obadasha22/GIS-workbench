# Handoff: 2026-11-23, match the Marota supplement to plan 101

Branch: `obada/marota-reference-match` from `a782d17`. Author: Codex.

## Changes

- The team map now uses the existing plan 101 for places it already covers. The shared map
  store normalizes the Marota Esri-calibrated supplement to the plan's `EPSG:22780` control
  and `[-33.5, 27.5]` metre shift. It recognizes the historical CAD source and registration
  fields. Reading the map issues no writes. Saving a feature through the team editor stores
  its displayed position with updated registration provenance.
- The separate staff-only plan data are untouched. When its zoning switch is on, the map
  suppresses 45 overlapping supplemental features across its three available islands. This
  includes the alternative Y197 drawing, where the authoritative plan keeps its derived
  parcel. The third island's kerb extends around adjacent parking and remains visible.
- The parks switch gives plan 101 priority over 135 matching supplemental green polygons.
  The unmatched 5 m² piece stays visible. Turning the source switches off restores the
  relevant supplemental features at their aligned coordinates. All source records remain
  available in the data panel and export.

## Verification

- Confirmed in the signed-in preview that toggling its zoning layer removes the red/orange
  shapes in the reported overlap. The other display toggles were restored after inspection.
- Compared both source geometries in EPSG:32637. The 19 matched footprints moved by
  approximately 9.8–10.9 m and now agree within 1 cm. Y197's derived parcel is handled
  independently. Across all imported vertices, the client transform is within 0.6 mm of
  the full forward/inverse projection. All 796 polygons and 114 lines remain valid.
  These are between-source comparisons.
- Local Chromium and iPhone 13–sized WebKit passed against a mock of the staff API loaded
  with the live export. Both toggles restored the aligned supplement, six school footprints
  and a sample non-CAD drawing remained visible, and neither browser logged console errors
  or issued writes. Physical iPhone and hosted verification of the new build are pending.
- `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm run test:handoff`, and
  `pnpm run format:handoff` passed.

## Risks and next steps

- Plan 101 still carries its existing draft status and surveyed ground control is outstanding.
- This branch includes the third island already on `origin/main` at record 85. That island
  had its own pending deployment. Confirm the exact target and scope before a preview
  deployment, then verify the signed-in map at SA183, H31 and B143. No deployment, live
  SQL, data deletion, or push was performed.
