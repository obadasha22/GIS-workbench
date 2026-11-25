# Handoff — 2026-11-25 Marota DWG and satellite alignment

Branch `obada/marota-ground-check`. Author Codex.

## Changes

- Extend the team map's Plan 101 clear zones to visible, source-tagged Marota CAD plot and island
  polygons. The existing zoning and satellite switches govern the masks. The masks follow the
  basemap theme and prevent identifying covered basemap features through opaque plan areas.
- The browser builds masks from the already registered geometry. The source DWG, saved features,
  API, database and basemap archives were left intact.
- Keep the layer controls above the drawing toolbar on mobile so the satellite toggle stays
  reachable in WebKit.

## Verification

- Extracted parcel `2D5CD7` directly from the supplied DWG and matched the nearby numbering text
  `1BA9F1` for FA225. Its four CAD vertices enclose 34,889.201 m². The current map registration
  matches that geometry within 0.001 m in EPSG:32637. The historical import places the centroid
  8.51 m away from the current registered position.
- All 265 imported plot polygons were included in the overlay review. The basemap comparison
  found 38 building IDs with overlaps over 1 m². The imagery shows some standing buildings and
  some excavations among the intersecting footprints.
- Esri metadata reports a 31 May 2025 Vantor image at 0.31 m resolution and 8.47 m positional
  accuracy. Three roundabout centres showed a consistent 4.0–4.5 m difference from the raw imagery.
  The district review shifts only the image 3.6 m west and 2.4 m south.
- Passed all 690 workspace tests, workspace type checking, production bundle builds and nine
  handoff-hook tests.
- Local desktop Chromium and iPhone 13-sized Chromium and WebKit loaded all 245 eligible CAD
  masks, verified the zoning and satellite switches, preserved FA225 coordinates and recorded
  zero console errors or write requests. The browsers used the saved map fixture and captured
  Esri tiles.

## Risks and next steps

- Surveyed control would be required to certify absolute parcel positions. The imagery documents
  visible conditions on its acquisition date.
- A physical iPhone and the hosted map remain outside this local verification.
- This is a local branch. Deployment requires owner approval.
