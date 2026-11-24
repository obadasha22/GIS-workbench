import {
  geodesicGeometryMetrics,
  type GeoJsonMultiPolygon,
  type GeoJsonPolygon,
  type PublishedFeature,
  type PublishedLayer,
  type PublishedLayerGroup,
} from "@damascus/shared";
import { describe, expect, it } from "vitest";
import {
  buildPortalTeamData,
  buildRouteCorridorPolygon,
  buildTeamFeatureCardData,
  hatchPatternId,
  isLayerVisibleAtZoom,
  resolveTeamFeatureStyle,
} from "./portal-layers";

const GROUP_LOW: PublishedLayerGroup = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "Base Master Plan",
  projectId: null,
  zIndex: 0,
};

const GROUP_HIGH: PublishedLayerGroup = {
  id: "10000000-0000-4000-8000-000000000002",
  name: "Phase 2 Overlay",
  projectId: null,
  zIndex: 5,
};

const POLY_WITH_HOLE: GeoJsonPolygon = {
  type: "Polygon",
  coordinates: [
    [
      [36.25, 33.5],
      [36.252, 33.5],
      [36.252, 33.502],
      [36.25, 33.502],
      [36.25, 33.5],
    ],
    [
      [36.2506, 33.5006],
      [36.2514, 33.5006],
      [36.2514, 33.5014],
      [36.2506, 33.5014],
      [36.2506, 33.5006],
    ],
  ],
};

const MULTI_POLY: GeoJsonMultiPolygon = {
  type: "MultiPolygon",
  coordinates: [
    [
      [
        [36.245, 33.499],
        [36.246, 33.499],
        [36.246, 33.5],
        [36.245, 33.5],
        [36.245, 33.499],
      ],
    ],
    [
      [
        [36.247, 33.499],
        [36.248, 33.499],
        [36.248, 33.5],
        [36.247, 33.5],
        [36.247, 33.499],
      ],
    ],
  ],
};

describe("portal team GIS layers", () => {
  it("renders layers in deterministic zIndex order honoring minZoom/maxZoom and hiddenLayerIds", () => {
    const zoning: PublishedLayer = {
      id: "20000000-0000-4000-8000-000000000001",
      name: "Zoning",
      color: "#0f766e",
      kind: "zoning",
      groupId: GROUP_LOW.id,
      zIndex: 10,
      minZoom: 12,
      maxZoom: 18,
      style: {
        fillOpacity: 0.25,
        outlineStyle: "dashed",
        hatch: "diagonal",
        colorBy: "zone",
        rules: [{ value: "R1", color: "#2563eb", fillOpacity: 0.3, hatch: "crosshatch" }],
      },
      features: [
        {
          id: "20000000-0000-4000-8000-000000000011",
          geometry: POLY_WITH_HOLE,
          name: "Plot R1",
          floors: null,
          use: null,
          area: 34_000,
          extraProperties: { zone: "R1" },
        },
      ],
    };

    const buildings: PublishedLayer = {
      id: "20000000-0000-4000-8000-000000000002",
      name: "Towers",
      color: "#b45309",
      kind: "buildings",
      groupId: GROUP_HIGH.id,
      zIndex: 1,
      style: { useCustomBuildingColor: true, color: "#9a3412", outlineColor: "#431407" },
      features: [
        {
          id: "20000000-0000-4000-8000-000000000012",
          geometry: MULTI_POLY,
          name: "Twin Towers",
          floors: 15,
          use: "mixed",
          area: 18_500,
        },
      ],
    };

    // At z11, zoning (minZoom 12) and buildings (default minZoom 14) are both hidden
    expect(isLayerVisibleAtZoom(zoning, 11)).toBe(false);
    expect(isLayerVisibleAtZoom(buildings, 13)).toBe(false);
    expect(isLayerVisibleAtZoom(zoning, 19)).toBe(false);

    // At z15, both render with GROUP_LOW before GROUP_HIGH
    const built = buildPortalTeamData([buildings, zoning], [GROUP_HIGH, GROUP_LOW], { zoom: 15 });
    expect(built.main.features.map((f) => f.properties?.id)).toEqual([
      "20000000-0000-4000-8000-000000000011",
      "20000000-0000-4000-8000-000000000012",
    ]);

    const zoningProps = built.main.features[0]?.properties;
    expect(zoningProps?.color).toBe("#2563eb");
    expect(zoningProps?.outlineStyle).toBe("dashed");
    expect(zoningProps?.hatchImage).toBe(hatchPatternId("crosshatch", "#2563eb"));
    expect(built.requiredHatches).toEqual([{ hatch: "crosshatch", color: "#2563eb" }]);

    const buildingProps = built.main.features[1]?.properties;
    expect(buildingProps?.height).toBe(45);
    expect(buildingProps?.buildingColor).toBe("#9a3412");
    expect(buildingProps?.buildingOutline).toBe("#431407");
    expect(built.main.features[1]?.geometry.type).toBe("MultiPolygon");

    // Hiding a layer omits it completely
    const hidden = buildPortalTeamData([buildings, zoning], [GROUP_HIGH, GROUP_LOW], {
      zoom: 15,
      hiddenLayerIds: new Set([zoning.id]),
    });
    expect(hidden.main.features).toHaveLength(1);
    expect(hidden.main.features[0]?.properties?.id).toBe("20000000-0000-4000-8000-000000000012");
  });

  it("applies per-feature style overrides over thematic rules and layer style", () => {
    const layer: PublishedLayer = {
      id: "20000000-0000-4000-8000-000000000003",
      name: "Styled layer",
      color: "#0f766e",
      kind: "areas",
      style: {
        color: "#0f766e",
        fillOpacity: 0.2,
        outlineWidth: 1.5,
        outlineStyle: "solid",
        hatch: "grid",
        colorBy: "status",
        rules: [{ value: "open", color: "#16a34a", fillOpacity: 0.35, hatch: "dots" }],
      },
      features: [],
    };
    const feature: PublishedFeature = {
      id: "20000000-0000-4000-8000-000000000013",
      geometry: POLY_WITH_HOLE,
      name: "Override plot",
      floors: null,
      use: null,
      area: 1000,
      extraProperties: { status: "open" },
      style: {
        color: "#dc2626",
        fillOpacity: 0.5,
        outlineStyle: "dotted",
        outlineWidth: 3,
        hatch: "diagonal",
        labelVisible: false,
      },
    };
    const resolved = resolveTeamFeatureStyle(layer, feature);
    expect(resolved.fillColor).toBe("#dc2626");
    expect(resolved.fillOpacity).toBe(0.5);
    expect(resolved.outlineStyle).toBe("dotted");
    expect(resolved.outlineWidth).toBe(3);
    expect(resolved.hatch).toBe("diagonal");
    expect(resolved.label).toBe("");
  });

  it("builds metric route corridor polygons for LineString and MultiLineString with oneway flag", () => {
    const routeLayer: PublishedLayer = {
      id: "20000000-0000-4000-8000-000000000004",
      name: "Planned streets",
      color: "#334155",
      kind: "routes",
      style: { roadWidthMeters: 20, direction: "oneway" },
      features: [
        {
          id: "20000000-0000-4000-8000-000000000014",
          geometry: {
            type: "MultiLineString",
            coordinates: [
              [
                [36.25, 33.5],
                [36.251, 33.5],
              ],
              [
                [36.251, 33.5],
                [36.251, 33.501],
              ],
            ],
          },
          name: "Ring Road",
          floors: null,
          use: null,
          area: null,
        },
      ],
    };

    const built = buildPortalTeamData([routeLayer], [], { zoom: 15 });
    expect(built.corridors.features).toHaveLength(2);
    expect(built.routeLines.features).toHaveLength(1);
    expect(built.hasOnewayRoutes).toBe(true);

    // Verify metric corridor area ≈ length * width (within 2% tolerance)
    const straight = buildRouteCorridorPolygon(
      [
        [36.25, 33.5],
        [36.251, 33.5],
      ],
      20,
    );
    expect(straight).not.toBeNull();
    const lineMetrics = geodesicGeometryMetrics({
      type: "LineString",
      coordinates: [
        [36.25, 33.5],
        [36.251, 33.5],
      ],
    });
    const polyMetrics = geodesicGeometryMetrics(straight!);
    expect(polyMetrics.areaSqM).toBeCloseTo(lineMetrics.lengthMeters * 20, -2);
  });

  it("builds feature click card with Karney area and ONLY opted-in fieldSchema properties (never notes)", () => {
    const layer: PublishedLayer = {
      id: "20000000-0000-4000-8000-000000000005",
      name: "المخطط التنظيمي",
      color: "#0f766e",
      kind: "zoning",
      fieldSchema: [
        {
          key: "zone_code",
          labelAr: "رمز التنظيم",
          labelEn: "Zoning code",
          type: "text",
          showToClients: true,
        },
        {
          key: "secret_owner",
          labelAr: "مالك داخلي",
          labelEn: "Internal owner",
          type: "text",
          showToClients: false,
        },
        {
          key: "notes",
          labelAr: "ملاحظات",
          labelEn: "Notes",
          type: "text",
          showToClients: true,
        },
      ],
      features: [],
    };

    const feature: PublishedFeature = {
      id: "20000000-0000-4000-8000-000000000015",
      geometry: POLY_WITH_HOLE,
      name: "مقسم 104",
      floors: null,
      use: null,
      area: null, // forces Karney WGS84 ellipsoidal computation including hole subtraction
      extraProperties: {
        zone_code: "R1",
        secret_owner: "Hidden Name",
        notes: "Private team memo",
        unlisted_key: "Must not render",
      },
    };

    const arCard = buildTeamFeatureCardData(layer, feature, "ar");
    expect(arCard.title).toBe("مقسم 104");
    expect(arCard.layerName).toBe("المخطط التنظيمي");
    // Polygon with hole ~ 185m x 222m minus ~ 74m x 89m ≈ 34,000+ m²
    expect(arCard.areaSqM).toBeGreaterThan(30_000);
    expect(arCard.areaSqM).toBeLessThan(40_000);
    expect(arCard.attributes).toEqual([
      { key: "zone_code", label: "رمز التنظيم", value: "R1", type: "text" },
    ]);

    const enCard = buildTeamFeatureCardData(layer, feature, "en");
    expect(enCard.attributes[0]?.label).toBe("Zoning code");
  });
});
