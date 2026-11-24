# Marota City GIS verification

The reviewed export contains 910 shared map records. Each record matched the DWG-derived
import by CAD handle, source layer, feature type, geometry and, where present, boundary
segment. The largest difference between the matched exported and imported geometries was
7.2 mm in UTM zone 37N. This measures the import and export round trip.

## Differences reviewed

| Area | Finding | Default map |
| --- | --- | --- |
| R246 | CAD handles 110F86 and 110F8E describe the same ring. | Show 110F86. Compare exposes both records. |
| R244 | CAD handle 112581 repeats the 11253C outline with a colour override and a 0.29 m translation. After translation, the outlines differ by about 9 mm at most in the live export. | Show 11253C, which inherits the CAD layer colour. Compare exposes both records. |
| M58 and M60 | The CAD has overlapping residential and commercial footprints. | Keep both source uses and their record details. |
| G237/K230, G235/G236 and K229/N226 | Each school site has two distinct building footprints, for six in all. | Keep all six and use the six original CAD text positions. |

The review CSV records the 58 same-type overlaps larger than 1 m². It preserves both
live record IDs and their DWG references.

## Imagery alignment

| Independent check | CAD handle | Approximate difference |
| --- | --- | --- |
| North roundabout centre | 7E3D | 5.5 m, with the observed island southeast of the CAD centre |
| Southeast roundabout centre | ACC24 | 3.6 m, with the observed island southwest of the CAD centre |

I measured the island centres by visual inspection of cached Esri World Imagery at zoom 17,
approximately one metre per pixel on the ground. The two checks are outside the four pilot
points used for the 0.52 m fit. They support keeping the DWG geometry and documenting the
local imagery offsets. District-wide survey accuracy requires independent surveyed control.
[Esri World Imagery](https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer)
