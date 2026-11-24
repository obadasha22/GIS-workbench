import { describe, expect, it } from "vitest";
import {
  MAX_GEOMETRY_VERTICES,
  basemapOverrideInputSchema,
  batchFeatureMutationSchema,
  batchImportInputSchema,
  buildingFloors,
  buildingUse,
  countGeometryVertices,
  crsSourceSchema,
  duplicateLayerInputSchema,
  featureInputSchema,
  featureStyleSchema,
  fieldSchemaItemSchema,
  geometryPositions,
  geometrySchema,
  gisHistoryEntrySchema,
  layerCatalogItemSchema,
  layerGroupInputSchema,
  layerInputSchema,
  layerMetadataSchema,
  layerStyleSchema,
  mapSchema,
  publishedBasemapOverrideSchema,
  publishedLayersSchema,
  reviewStatusSchema,
  validatePropertiesAgainstFieldSchema,
} from "./map";

const OUTER_RING: [number, number][] = [
  [36.2, 33.4],
  [36.4, 33.4],
  [36.4, 33.6],
  [36.2, 33.6],
  [36.2, 33.4],
];

const INNER_HOLE: [number, number][] = [
  [36.25, 33.45],
  [36.35, 33.45],
  [36.35, 33.55],
  [36.25, 33.55],
  [36.25, 33.45],
];

const SECOND_POLYGON_RING: [number, number][] = [
  [36.5, 33.4],
  [36.6, 33.4],
  [36.6, 33.5],
  [36.5, 33.5],
  [36.5, 33.4],
];

describe("shared map geometry and attributes", () => {
  it("accepts points, lines, polygons with holes, MultiLineString and MultiPolygon", () => {
    const valid = [
      { type: "Point", coordinates: [36.3, 33.5] },
      {
        type: "LineString",
        coordinates: [
          [36.3, 33.5],
          [36.4, 33.6],
        ],
      },
      {
        type: "Polygon",
        coordinates: [
          [
            [36, 33],
            [37, 33],
            [37, 34],
            [36, 33],
          ],
        ],
      },
      {
        type: "Polygon",
        coordinates: [OUTER_RING, INNER_HOLE],
      },
      {
        type: "MultiLineString",
        coordinates: [
          [
            [36.2, 33.5],
            [36.3, 33.5],
          ],
          [
            [36.3, 33.5],
            [36.35, 33.55],
          ],
        ],
      },
      {
        type: "MultiPolygon",
        coordinates: [[OUTER_RING, INNER_HOLE], [SECOND_POLYGON_RING]],
      },
    ];
    for (const geometry of valid) {
      expect(geometrySchema.safeParse(geometry).success).toBe(true);
    }

    const multiPoly = geometrySchema.parse({
      type: "MultiPolygon",
      coordinates: [[OUTER_RING, INNER_HOLE], [SECOND_POLYGON_RING]],
    });
    expect(countGeometryVertices(multiPoly)).toBe(15);
    expect(geometryPositions(multiPoly)).toHaveLength(15);
  });

  it("rejects non-finite, out-of-range, unclosed, intersecting and excessive geometry", () => {
    const overLimitLine = Array.from({ length: MAX_GEOMETRY_VERTICES + 1 }, (_, i) => [
      36 + i * 0.00001,
      33.5,
    ]);
    const overLimitMultiLine = [
      Array.from({ length: 5001 }, (_, i) => [36 + i * 0.00001, 33.5]),
      Array.from({ length: 5000 }, (_, i) => [36.1 + i * 0.00001, 33.6]),
    ];
    for (const geometry of [
      { type: "Point", coordinates: [Infinity, 33] },
      { type: "Point", coordinates: [181, 33] },
      { type: "LineString", coordinates: [[36, 33]] },
      { type: "LineString", coordinates: overLimitLine },
      { type: "MultiLineString", coordinates: overLimitMultiLine },
      {
        type: "Polygon",
        coordinates: [
          [
            [36, 33],
            [37, 33],
            [37, 34],
            [36, 34],
          ],
        ],
      },
      {
        type: "Polygon",
        coordinates: [
          [
            [36, 33],
            [37, 34],
            [36, 34],
            [37, 33],
            [36, 33],
          ],
        ],
      },
      {
        type: "MultiPolygon",
        coordinates: [
          [OUTER_RING],
          [
            [
              [36, 33],
              [37, 34],
              [36, 34],
              [37, 33],
              [36, 33],
            ],
          ],
        ],
      },
    ])
      expect(geometrySchema.safeParse(geometry).success).toBe(false);
  });

  it("preserves scalar GIS attributes, and rejects nested data explicitly", () => {
    const input = {
      layerId: "fdb33491-e418-437a-af74-7ad5b6f0399b",
      geometry: { type: "Point", coordinates: [36.3, 33.5] },
      properties: { name: "دمشق", capacity: 15, verified: false, notes: "<script>text</script>" },
      version: 0,
    };
    expect(featureInputSchema.parse(input).properties).toEqual(input.properties);
    expect(
      featureInputSchema.safeParse({ ...input, properties: { nested: { bad: true } } }).success,
    ).toBe(false);
    expect(featureInputSchema.safeParse({ ...input, version: -1 }).success).toBe(false);
  });
});

describe("team map layers and admin foundation (migrations 009 & 013)", () => {
  it("reads a minimal pre-009/013 layer payload with backward-compatible defaults", () => {
    expect(layerInputSchema.parse({ name: "Survey", color: "#27645a", version: 1 })).toEqual({
      name: "Survey",
      color: "#27645a",
      kind: "general",
      published: false,
      zIndex: 0,
      style: {},
      fieldSchema: [],
      metadata: {},
      locked: false,
      strictSchema: false,
      reviewStatus: "draft",
      version: 1,
    });
    expect(
      layerInputSchema.safeParse({ name: "Routes", color: "#27645a", kind: "routes", version: 0 })
        .success,
    ).toBe(true);
    expect(
      layerInputSchema.safeParse({ name: "Plan 101", color: "#27645a", kind: "zoning", version: 0 })
        .success,
    ).toBe(true);
    expect(
      layerInputSchema.safeParse({ name: "B", color: "#27645a", kind: "roads", version: 0 })
        .success,
    ).toBe(false);
    // Zoom range validation
    expect(
      layerInputSchema.safeParse({
        name: "Zoomed",
        color: "#27645a",
        minZoom: 14,
        maxZoom: 12,
        version: 0,
      }).success,
    ).toBe(false);
    expect(
      layerInputSchema.safeParse({
        name: "Zoomed",
        color: "#27645a",
        minZoom: 12,
        maxZoom: 20,
        version: 0,
      }).success,
    ).toBe(true);
  });

  it("validates CRS sources, review statuses and building floor/use helpers", () => {
    for (const crs of ["EPSG:4326", "EPSG:32637", "EPSG:22770", "EPSG:22780", "local"])
      expect(crsSourceSchema.safeParse(crs).success).toBe(true);
    expect(crsSourceSchema.safeParse("EPSG:3857").success).toBe(false);

    for (const status of ["draft", "in_review", "approved", "changes_requested"])
      expect(reviewStatusSchema.safeParse(status).success).toBe(true);
    expect(reviewStatusSchema.safeParse("published").success).toBe(false);

    expect(buildingFloors({ floors: 7 })).toBe(7);
    expect(buildingFloors({ floors: "7" })).toBe(7);
    for (const floors of [0, 2.5, 101, "many", null, undefined])
      expect(buildingFloors({ floors })).toBeNull();
    expect(buildingUse({ use: "commercial" })).toBe("commercial");
    expect(buildingUse({ use: "castle" })).toBeNull();
  });

  it("validates fieldSchemaItemSchema, strict schema checks, and layerMetadataSchema", () => {
    const zoningField = fieldSchemaItemSchema.parse({
      key: "zoning_code",
      labelAr: "الرمز التنظيمي",
      labelEn: "Zoning Code",
      type: "select",
      required: true,
      options: ["S", "H", "B"],
      showToClients: true,
    });
    expect(zoningField.showToClients).toBe(true);

    // Select fields must provide at least one option
    expect(
      fieldSchemaItemSchema.safeParse({
        key: "bad_select",
        labelAr: "قائمة",
        labelEn: "List",
        type: "select",
      }).success,
    ).toBe(false);

    const floorsField = fieldSchemaItemSchema.parse({
      key: "max_floors",
      labelAr: "عدد الطوابق الأقصى",
      labelEn: "Max Floors",
      type: "integer",
      required: true,
    });
    expect(floorsField.showToClients).toBe(false);

    expect(
      validatePropertiesAgainstFieldSchema(
        { zoning_code: "S", max_floors: 8 },
        [zoningField, floorsField],
      ),
    ).toEqual([]);
    expect(
      validatePropertiesAgainstFieldSchema(
        { zoning_code: "X", max_floors: 8.5 },
        [zoningField, floorsField],
      ),
    ).toEqual(["zoning_code", "max_floors"]);
    expect(
      validatePropertiesAgainstFieldSchema({ zoning_code: "H" }, [zoningField, floorsField]),
    ).toEqual(["max_floors"]);

    // Duplicate field keys rejected on layerInputSchema
    expect(
      layerInputSchema.safeParse({
        name: "Dup",
        color: "#27645a",
        fieldSchema: [floorsField, floorsField],
        version: 0,
      }).success,
    ).toBe(false);

    expect(
      layerMetadataSchema.parse({
        source: "Damascus Governorate Plan 101",
        captureDate: "2026-11-22",
        accuracyMeters: 0.5,
        allowedGeometries: ["Polygon", "MultiPolygon"],
        preventOverlap: true,
      }),
    ).toMatchObject({ preventOverlap: true, accuracyMeters: 0.5 });
  });

  it("validates featureStyleSchema and layerStyleSchema with hatches, corridors and thematic rules", () => {
    expect(featureStyleSchema.parse({})).toEqual({});
    expect(
      featureStyleSchema.parse({
        color: "#1c6b4c",
        fillOpacity: 0.4,
        outlineColor: "#0f3d2e",
        outlineWidth: 2.5,
        outlineStyle: "dashed",
        hatch: "diagonal",
        roadWidthMeters: 24,
        direction: "oneway",
        labelVisible: true,
      }),
    ).toMatchObject({ roadWidthMeters: 24, direction: "oneway", hatch: "diagonal" });
    expect(featureStyleSchema.safeParse({ roadWidthMeters: 0.5 }).success).toBe(false);
    expect(featureStyleSchema.safeParse({ roadWidthMeters: 250 }).success).toBe(false);

    const parsedLayerStyle = layerStyleSchema.parse({
      hatch: "crosshatch",
      useCustomBuildingColor: true,
      labelField: "plot_code",
      colorBy: "zoning_code",
      rules: [
        { value: "S", label: "Residential", color: "#eab308", fillOpacity: 0.5, hatch: "grid" },
        { value: "H", color: "#2563eb", hatch: "dots" },
      ],
    });
    expect(parsedLayerStyle.rules).toHaveLength(2);
    expect(layerStyleSchema.safeParse({ unknownField: 1 }).success).toBe(false);
  });

  it("validates layer groups, basemap overrides, catalog items, batch mutations, history and imports", () => {
    const groupId = "11111111-1111-4111-8111-111111111111";
    const layerId = "22222222-2222-4222-8222-222222222222";
    const featureId = "33333333-3333-4333-8333-333333333333";
    const overrideId = "44444444-4444-4444-8444-444444444444";
    const pkgId = "55555555-5555-4555-8555-555555555555";

    expect(layerGroupInputSchema.parse({ name: "Marota Plan 101", version: 0 })).toEqual({
      name: "Marota Plan 101",
      zIndex: 0,
      published: false,
      version: 0,
    });

    // hide_building requires sourceId
    expect(
      basemapOverrideInputSchema.safeParse({
        kind: "hide_building",
        geometry: { type: "Point", coordinates: [36.26, 33.5] },
        version: 0,
      }).success,
    ).toBe(false);
    expect(
      basemapOverrideInputSchema.safeParse({
        kind: "hide_building",
        sourceId: "osm-way-12345",
        geometry: { type: "Polygon", coordinates: [OUTER_RING] },
        version: 0,
      }).success,
    ).toBe(true);

    // clear_zone requires Polygon or MultiPolygon
    expect(
      basemapOverrideInputSchema.safeParse({
        kind: "clear_zone",
        targetLayer: "all",
        geometry: {
          type: "LineString",
          coordinates: [
            [36.2, 33.5],
            [36.3, 33.5],
          ],
        },
        version: 0,
      }).success,
    ).toBe(false);
    expect(
      basemapOverrideInputSchema.safeParse({
        kind: "clear_zone",
        targetLayer: "all",
        geometry: { type: "MultiPolygon", coordinates: [[OUTER_RING], [SECOND_POLYGON_RING]] },
        reason: "Marota redevelopment block",
        version: 0,
      }).success,
    ).toBe(true);

    expect(
      publishedBasemapOverrideSchema.safeParse({
        id: overrideId,
        kind: "hide_road",
        sourceId: null,
        targetLayer: "transportation",
        geometry: {
          type: "LineString",
          coordinates: [
            [36.2, 33.5],
            [36.3, 33.5],
          ],
        },
      }).success,
    ).toBe(true);

    expect(
      layerCatalogItemSchema.parse({
        id: layerId,
        name: "Plots",
        color: "#27645a",
        kind: "zoning",
        version: 1,
        updatedAt: "2026-11-24T12:00:00.000Z",
        updatedBy: "editor-1",
        featureCount: 42,
        accessPackageIds: [pkgId],
      }),
    ).toMatchObject({ featureCount: 42, locked: false, reviewStatus: "draft" });

    // Batch feature mutations
    expect(
      batchFeatureMutationSchema.safeParse({
        action: "move_layer",
        ids: [featureId],
        layerId,
      }).success,
    ).toBe(true);
    expect(
      batchFeatureMutationSchema.safeParse({
        action: "update_properties",
        ids: [featureId],
        set: { zoning_code: "S" },
        unset: ["old_key"],
      }).success,
    ).toBe(true);
    expect(
      batchFeatureMutationSchema.safeParse({
        action: "update_properties",
        ids: [featureId],
      }).success,
    ).toBe(false);
    expect(
      batchFeatureMutationSchema.safeParse({
        action: "delete",
        ids: [featureId, featureId],
      }).success,
    ).toBe(false);

    expect(duplicateLayerInputSchema.parse({})).toEqual({ copyFeatures: false });
    expect(
      gisHistoryEntrySchema.parse({
        id: 1,
        entityType: "layer",
        entityId: layerId,
        version: 2,
        snapshot: { name: "Plots", deleted: false },
        actorId: "supervisor-1",
        createdAt: "2026-11-24T12:00:00.000Z",
      }),
    ).toMatchObject({ entityType: "layer", version: 2 });

    // Backward-compatible defaults on mapSchema and publishedLayersSchema
    expect(mapSchema.parse({ role: "editor", layers: [], features: [] })).toEqual({
      role: "editor",
      groups: [],
      layers: [],
      features: [],
      overrides: [],
    });
    expect(publishedLayersSchema.parse({ layers: [] })).toEqual({
      groups: [],
      layers: [],
    });

    const batch = batchImportInputSchema.parse({
      group: { id: groupId, name: "Plan 101", version: 0 },
      layers: [
        {
          id: layerId,
          name: "Plots",
          color: "#27645a",
          kind: "zoning",
          groupId,
          crsSource: "EPSG:22780",
          version: 0,
        },
      ],
      features: [
        {
          id: featureId,
          layerId,
          geometry: { type: "Polygon", coordinates: [OUTER_RING, INNER_HOLE] },
          properties: { name: "S115" },
          style: { hatch: "diagonal" },
          basemapSourceId: "overture-1",
          version: 0,
        },
      ],
    });
    expect(batch.layers).toHaveLength(1);
    expect(batch.features).toHaveLength(1);
  });
});
