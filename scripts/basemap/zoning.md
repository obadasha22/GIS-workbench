# Zoning plans (not built yet)

No municipal zoning plan (مخطط تنظيمي) has been shared with the project yet, so the map has no
zoning layer. This note records how one would be added once a council shares a plan, so the
work can start without new decisions.

1. **Permission first.** Get the council's written permission to publish the plan, and the
   licence it is shared under. Without it the plan stays out of the repository and the map.
2. **Georeference the scan.** In QGIS (free), open _Layer → Georeferencer_, load the scan and
   place at least six ground control points spread over the sheet on features that have not
   moved: road junctions, mosque minarets, building corners. Take their positions from the
   map's own satellite or drone view. Use a polynomial 1 transformation (thin plate spline only
   for a warped paper scan), save as GeoTIFF in EPSG:3857 and keep the residuals under 5 m.
   Record the control points file next to the build input.
3. **Cut and tile it like a drone set.** A zoning plan is a raster over a small area, so it
   follows `scripts/basemap/drone.md`: a footprint ring, tiles to z18 (plans are not sharper
   than about 50 cm), a committed archive under `apps/web/basemap/` and a hidden raster layer
   with partial opacity that the map layers menu switches. The layer must say "approximate"
   in its name: a georeferenced scan is not a legal boundary.
4. **Credit and date.** The attribution names the council and the plan's approval date, and
   the layer's name carries the date, because plans change.

The same steps apply to other scanned maps the team may receive, such as cadastral sheets.
