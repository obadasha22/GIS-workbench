import { describe, expect, it, vi } from "vitest";
import type { LayerSpecification, Map as MapLibreMap } from "maplibre-gl";
import {
  BASEMAP_GROUP_IDS,
  applyBasemapGroupVisibility,
  classifyBasemapLayer,
} from "./basemap-groups";

describe("basemap layer-group switches", () => {
  it("exposes all 10 required runtime basemap groups", () => {
    expect(BASEMAP_GROUP_IDS).toEqual([
      "buildings",
      "roads",
      "labels",
      "pois",
      "landuse",
      "water",
      "boundaries",
      "terrain",
      "contours",
      "drone",
    ]);
  });

  it("classifies basemap layers accurately while protecting team, zoning, and override layers", () => {
    const cases: Array<[LayerSpecification, string | null]> = [
      [{ id: "building", type: "fill", source: "openmaptiles", "source-layer": "building" }, "buildings"],
      [{ id: "building-3d", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building" }, "buildings"],
      [{ id: "road_primary", type: "line", source: "openmaptiles", "source-layer": "transportation" }, "roads"],
      [{ id: "road_label", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name" }, "labels"],
      [{ id: "poi_r1", type: "symbol", source: "openmaptiles", "source-layer": "poi" }, "pois"],
      [{ id: "overture-biz", type: "symbol", source: "businesses" }, "pois"],
      [{ id: "landuse_res", type: "fill", source: "openmaptiles", "source-layer": "landuse" }, "landuse"],
      [{ id: "landcover-baseline", type: "raster", source: "landcover-baseline" }, "landuse"],
      [{ id: "water", type: "fill", source: "openmaptiles", "source-layer": "water" }, "water"],
      [{ id: "district-lines", type: "line", source: "districts" }, "boundaries"],
      [{ id: "hillshade", type: "hillshade", source: "terrain" }, "terrain"],
      [{ id: "contour-lines", type: "line", source: "contours" }, "contours"],
      [{ id: "drone", type: "raster", source: "drone" }, "drone"],
      // Protected layers must NEVER be toggled by basemap switches:
      [{ id: "zoning-building", type: "fill", source: "zoning" }, null],
      [{ id: "areas", type: "fill", source: "shared-map-features" }, null],
      [{ id: "reference-fill", type: "fill", source: "reference-areas" }, null],
      [{ id: "coord-grid-lines", type: "line", source: "coord-grid" }, null],
      [{ id: "basemap-clear-zone-mask", type: "fill", source: "basemap-clear-zones" }, null],
    ];

    for (const [spec, expected] of cases) {
      expect(classifyBasemapLayer(spec), spec.id).toBe(expected);
    }
  });

  it("toggles matching MapLibre layers non-destructively at runtime", () => {
    const layers: LayerSpecification[] = [
      { id: "road_primary", type: "line", source: "openmaptiles", "source-layer": "transportation" },
      { id: "road_minor", type: "line", source: "openmaptiles", "source-layer": "transportation" },
      { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water" },
      { id: "zoning-pavement", type: "fill", source: "zoning" },
    ];
    const setLayoutProperty = vi.fn();
    const map = {
      getStyle: () => ({ layers }),
      getLayer: (id: string) => layers.find((l) => l.id === id),
      setLayoutProperty,
    } as unknown as MapLibreMap;

    applyBasemapGroupVisibility(map, "roads", false);
    expect(setLayoutProperty).toHaveBeenCalledWith("road_primary", "visibility", "none");
    expect(setLayoutProperty).toHaveBeenCalledWith("road_minor", "visibility", "none");
    expect(setLayoutProperty).not.toHaveBeenCalledWith("water", expect.anything(), expect.anything());
    expect(setLayoutProperty).not.toHaveBeenCalledWith(
      "zoning-pavement",
      expect.anything(),
      expect.anything(),
    );
  });
});
