import type { GeoJsonPolygon, PublishedBasemapOverride } from "@damascus/shared";
import type { FilterSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import {
  CLEAR_ZONE_SOURCE_ID,
  DEFAULT_DARK_LAND_COLOR,
  DEFAULT_LIGHT_LAND_COLOR,
  applyPublishedBasemapOverrides,
  clearZonesCollection,
  composeHideBuildingsFilter,
  findClearZoneBeforeLayerId,
  hiddenBuildingSourceIds,
  resolveBasemapLandColor,
  snapshotBaseBuildingFilters,
} from "./basemap-overrides";

const SAMPLE_POLY: GeoJsonPolygon = {
  type: "Polygon",
  coordinates: [
    [
      [36.2456, 33.4996],
      [36.246, 33.4996],
      [36.246, 33.4999],
      [36.2456, 33.4999],
      [36.2456, 33.4996],
    ],
  ],
};

const SAMPLE_LAYERS: LayerSpecification[] = [
  { id: "background", type: "background", paint: { "background-color": "#efe9df" } },
  {
    id: "building-shadow",
    type: "fill",
    source: "openmaptiles",
    "source-layer": "building",
    filter: ["==", ["geometry-type"], "Polygon"],
  },
  {
    id: "building",
    type: "fill",
    source: "openmaptiles",
    "source-layer": "building",
  },
  {
    id: "building-3d",
    type: "fill-extrusion",
    source: "openmaptiles",
    "source-layer": "building",
    filter: ["!=", ["get", "hide_3d"], true],
  },
  {
    id: "road-label",
    type: "symbol",
    source: "openmaptiles",
    "source-layer": "transportation_name",
  },
];

describe("portal basemap overrides", () => {
  it("snapshots original filters only on openmaptiles building layers", () => {
    const snap = snapshotBaseBuildingFilters(SAMPLE_LAYERS);
    expect([...snap.keys()]).toEqual(["building-shadow", "building", "building-3d"]);
    expect(snap.get("building-shadow")).toEqual(["==", ["geometry-type"], "Polygon"]);
    expect(snap.get("building")).toBeUndefined();
    expect(snap.get("building-3d")).toEqual(["!=", ["get", "hide_3d"], true]);
  });

  it("composes non-destructive hide_building filters safely with and without base filters", () => {
    const base: FilterSpecification = ["!=", ["get", "hide_3d"], true];
    expect(composeHideBuildingsFilter(base, [])).toEqual(base);
    expect(composeHideBuildingsFilter(undefined, [])).toBeUndefined();

    const noBase = composeHideBuildingsFilter(undefined, [" b-1 ", "b-2", "b-1", ""]);
    expect(noBase).toEqual([
      "!",
      ["in", ["coalesce", ["to-string", ["get", "source_id"]], ""], ["literal", ["b-1", "b-2"]]],
    ]);

    const withBase = composeHideBuildingsFilter(base, ["b-1"]);
    expect(withBase).toEqual([
      "all",
      base,
      ["!", ["in", ["coalesce", ["to-string", ["get", "source_id"]], ""], ["literal", ["b-1"]]]],
    ]);
  });

  it("extracts hidden building source IDs and emits clear_zone polygons without internal reason", () => {
    const overrides: PublishedBasemapOverride[] = [
      {
        id: "30000000-0000-4000-8000-000000000201",
        kind: "hide_building",
        sourceId: "osm-11",
        targetLayer: "building",
        geometry: SAMPLE_POLY,
      },
      {
        id: "30000000-0000-4000-8000-000000000202",
        kind: "clear_zone",
        sourceId: null,
        targetLayer: "building",
        geometry: SAMPLE_POLY,
        // Even if an extra internal field were present at runtime, it must never leak.
        ...({ reason: "Internal demolition note" } as Record<string, unknown>),
      } as PublishedBasemapOverride,
    ];

    expect(hiddenBuildingSourceIds(overrides)).toEqual(["osm-11"]);
    const clearZones = clearZonesCollection(overrides);
    expect(clearZones.features).toHaveLength(1);
    expect(clearZones.features[0]?.properties).toEqual({
      id: "30000000-0000-4000-8000-000000000202",
    });
    expect(JSON.stringify(clearZones)).not.toContain("Internal demolition note");
    expect(JSON.stringify(clearZones)).not.toContain("reason");
  });

  it("places the clear-zone mask directly above building-3d and below road labels", () => {
    expect(findClearZoneBeforeLayerId(SAMPLE_LAYERS)).toBe("road-label");
  });

  it("resolves land color from background layer or theme fallback", () => {
    const style = {
      version: 8,
      sources: {},
      layers: SAMPLE_LAYERS,
    } as StyleSpecification;
    expect(resolveBasemapLandColor(style, false)).toBe("#efe9df");

    const emptyStyle = { version: 8, sources: {}, layers: [] } as StyleSpecification;
    expect(resolveBasemapLandColor(emptyStyle, false)).toBe(DEFAULT_LIGHT_LAND_COLOR);
    expect(resolveBasemapLandColor(emptyStyle, true)).toBe(DEFAULT_DARK_LAND_COLOR);
  });

  it("applies overrides to all building layers and restores original filters when cleared", () => {
    const snap = snapshotBaseBuildingFilters(SAMPLE_LAYERS);
    const filters = new Map<string, FilterSpecification | null | undefined>();
    const setData = vi.fn();
    const mockMap = {
      getLayer: (id: string) => SAMPLE_LAYERS.find((l) => l.id === id),
      setFilter: (id: string, filter?: FilterSpecification | null) => filters.set(id, filter),
      getSource: (id: string) => (id === CLEAR_ZONE_SOURCE_ID ? { setData } : undefined),
    };

    const overrides: PublishedBasemapOverride[] = [
      {
        id: "30000000-0000-4000-8000-000000000201",
        kind: "hide_building",
        sourceId: "osm-42",
        targetLayer: "building",
        geometry: SAMPLE_POLY,
      },
      {
        id: "30000000-0000-4000-8000-000000000202",
        kind: "clear_zone",
        sourceId: null,
        targetLayer: "building",
        geometry: SAMPLE_POLY,
      },
    ];

    applyPublishedBasemapOverrides(mockMap, snap, overrides);
    expect(filters.get("building")).toEqual([
      "!",
      ["in", ["coalesce", ["to-string", ["get", "source_id"]], ""], ["literal", ["osm-42"]]],
    ]);
    expect(filters.get("building-3d")).toEqual([
      "all",
      ["!=", ["get", "hide_3d"], true],
      ["!", ["in", ["coalesce", ["to-string", ["get", "source_id"]], ""], ["literal", ["osm-42"]]]],
    ]);
    expect(setData).toHaveBeenCalledTimes(1);
    expect(setData.mock.calls[0]?.[0].features).toHaveLength(1);

    // Clearing overrides restores original filters cleanly
    applyPublishedBasemapOverrides(mockMap, snap, []);
    expect(filters.get("building")).toBeNull();
    expect(filters.get("building-3d")).toEqual(["!=", ["get", "hide_3d"], true]);
    expect(filters.get("building-shadow")).toEqual(["==", ["geometry-type"], "Polygon"]);
    expect(setData.mock.calls[1]?.[0].features).toHaveLength(0);
  });
});
