import { z } from "zod";
import kinks from "@turf/kinks";
import area from "@turf/area";

/** Maximum total vertices allowed across all rings and parts of a single GIS geometry. */
export const MAX_GEOMETRY_VERTICES = 10000;

const position = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]);
const line = z.array(position).min(2).max(MAX_GEOMETRY_VERTICES);
const ring = z.array(position).min(4).max(MAX_GEOMETRY_VERTICES);
const polygonCoordinates = z.array(ring).min(1).max(100);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const mapIdSchema = z.uuid();

export const GEOMETRY_TYPES = [
  "Point",
  "LineString",
  "Polygon",
  "MultiLineString",
  "MultiPolygon",
] as const;
export type GeometryType = (typeof GEOMETRY_TYPES)[number];

const rawGeometrySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Point"), coordinates: position }),
  z.object({ type: z.literal("LineString"), coordinates: line }),
  z.object({ type: z.literal("Polygon"), coordinates: polygonCoordinates }),
  z.object({
    type: z.literal("MultiLineString"),
    coordinates: z.array(line).min(1).max(500),
  }),
  z.object({
    type: z.literal("MultiPolygon"),
    coordinates: z.array(polygonCoordinates).min(1).max(200),
  }),
]);

type RawGeometry = z.infer<typeof rawGeometrySchema>;

/** Flattens every coordinate position in a geometry across all rings and parts. */
export function geometryPositions(geometry: RawGeometry): [number, number][] {
  switch (geometry.type) {
    case "Point":
      return [geometry.coordinates];
    case "LineString":
      return geometry.coordinates;
    case "Polygon":
      return geometry.coordinates.flat();
    case "MultiLineString":
      return geometry.coordinates.flat();
    case "MultiPolygon":
      return geometry.coordinates.flatMap((polygon) => polygon.flat());
  }
}

/** Counts the total number of coordinate vertices across all rings and parts of a geometry. */
export function countGeometryVertices(geometry: RawGeometry): number {
  switch (geometry.type) {
    case "Point":
      return 1;
    case "LineString":
      return geometry.coordinates.length;
    case "Polygon":
      return geometry.coordinates.reduce((sum, r) => sum + r.length, 0);
    case "MultiLineString":
      return geometry.coordinates.reduce((sum, l) => sum + l.length, 0);
    case "MultiPolygon":
      return geometry.coordinates.reduce(
        (polySum, polygon) => polySum + polygon.reduce((ringSum, r) => ringSum + r.length, 0),
        0,
      );
  }
}

function isValidRing(vertices: [number, number][]): boolean {
  if (vertices.length < 4) return false;
  const first = vertices[0]!;
  const last = vertices[vertices.length - 1]!;
  if (first[0] !== last[0] || first[1] !== last[1]) return false;
  return new Set(vertices.slice(0, -1).map((p) => p.join(","))).size === vertices.length - 1;
}

function isValidPolygon(rings: [number, number][][]): boolean {
  if (!rings.every(isValidRing)) return false;
  const outerFeature = {
    type: "Feature" as const,
    geometry: { type: "Polygon" as const, coordinates: [rings[0]!] },
    properties: {},
  };
  if (area(outerFeature) < 0.1 || kinks(outerFeature).features.length > 0) return false;
  if (rings.length === 1) return true;
  const fullFeature = {
    type: "Feature" as const,
    geometry: { type: "Polygon" as const, coordinates: rings },
    properties: {},
  };
  if (area(fullFeature) < 0.1 || kinks(fullFeature).features.length > 0) return false;
  return rings.slice(1).every((hole) => {
    const holeFeature = {
      type: "Feature" as const,
      geometry: { type: "Polygon" as const, coordinates: [hole] },
      properties: {},
    };
    return kinks(holeFeature).features.length === 0;
  });
}

export const geometrySchema = rawGeometrySchema.superRefine((geometry, ctx) => {
  if (countGeometryVertices(geometry) > MAX_GEOMETRY_VERTICES) {
    ctx.addIssue({ code: "custom", message: "invalid_geometry" });
    return;
  }
  if (geometry.type === "Polygon" && !isValidPolygon(geometry.coordinates)) {
    ctx.addIssue({ code: "custom", message: "invalid_geometry" });
  } else if (
    geometry.type === "MultiPolygon" &&
    !geometry.coordinates.every((polygon) => isValidPolygon(polygon))
  ) {
    ctx.addIssue({ code: "custom", message: "invalid_geometry" });
  }
});

/**
 * What a team map layer holds (migrations 009 & 013). Buildings draw as 3D blocks, as tall as
 * their floors; areas, routes, zoning, and other shapes draw with their configured symbology.
 */
export const MAP_LAYER_KINDS = ["general", "buildings", "areas", "routes", "zoning"] as const;
export const mapLayerKindSchema = z.enum(MAP_LAYER_KINDS);
export type MapLayerKind = z.infer<typeof mapLayerKindSchema>;

/** Coordinate reference system provenance for imported or drafted layers. */
export const CRS_SOURCES = [
  "EPSG:4326",
  "EPSG:32637",
  "EPSG:22770",
  "EPSG:22780",
  "local",
] as const;
export const crsSourceSchema = z.enum(CRS_SOURCES);
export type CrsSource = z.infer<typeof crsSourceSchema>;

/** Fill hatch patterns for polygons and zoning overlays. */
export const HATCH_PATTERNS = ["none", "diagonal", "crosshatch", "grid", "dots"] as const;
export type HatchPattern = (typeof HATCH_PATTERNS)[number];

/** Stroke styles for polygon outlines and linear features. */
export const OUTLINE_STYLES = ["solid", "dashed", "dotted", "none"] as const;
export type OutlineStyle = (typeof OUTLINE_STYLES)[number];

/** Traffic flow direction for planned street corridors and routes. */
export const ROAD_DIRECTIONS = ["twoway", "oneway"] as const;
export type RoadDirection = (typeof ROAD_DIRECTIONS)[number];

/** Per-feature symbology overrides; all fields optional so `{}` is valid. */
export const featureStyleSchema = z
  .object({
    color: hexColor.optional(),
    fillOpacity: z.number().min(0).max(1).optional(),
    outlineColor: hexColor.optional(),
    outlineWidth: z.number().min(0).max(12).optional(),
    outlineStyle: z.enum(OUTLINE_STYLES).optional(),
    hatch: z.enum(HATCH_PATTERNS).optional(),
    roadWidthMeters: z.number().min(1).max(200).optional(),
    direction: z.enum(ROAD_DIRECTIONS).optional(),
    labelVisible: z.boolean().optional(),
  })
  .strict();
export type FeatureStyle = z.infer<typeof featureStyleSchema>;

/** Attribute-driven thematic styling rule for a layer. */
export const thematicRuleSchema = z
  .object({
    value: z.string().min(1).max(120),
    label: z.string().max(120).optional(),
    color: hexColor,
    fillOpacity: z.number().min(0).max(1).optional(),
    hatch: z.enum(HATCH_PATTERNS).optional(),
  })
  .strict();
export type ThematicRule = z.infer<typeof thematicRuleSchema>;

/** Layer-level symbology and thematic classification rules. */
export const layerStyleSchema = featureStyleSchema
  .extend({
    useCustomBuildingColor: z.boolean().optional(),
    labelField: z.string().max(64).optional(),
    colorBy: z.string().max(64).optional(),
    rules: z.array(thematicRuleSchema).max(64).optional(),
  })
  .strict();
export type LayerStyle = z.infer<typeof layerStyleSchema>;

/** Supported typed field definitions for layer attribute schemas (migration 013). */
export const FIELD_SCHEMA_TYPES = [
  "text",
  "number",
  "integer",
  "boolean",
  "date",
  "select",
] as const;
export type FieldSchemaType = (typeof FIELD_SCHEMA_TYPES)[number];

const scalarPropertyValue = z.union([
  z.string().max(10000),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

/** One typed attribute column definition on a GIS layer. */
export const fieldSchemaItemSchema = z
  .object({
    key: z.string().trim().min(1).max(64),
    labelAr: z.string().trim().min(1).max(120),
    labelEn: z.string().trim().min(1).max(120),
    type: z.enum(FIELD_SCHEMA_TYPES),
    required: z.boolean().optional(),
    options: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
    showToClients: z.boolean().default(false),
    defaultValue: scalarPropertyValue.optional(),
  })
  .strict()
  .superRefine((field, ctx) => {
    if (field.type === "select" && (!field.options || field.options.length === 0)) {
      ctx.addIssue({ code: "custom", path: ["options"], message: "options_required" });
    }
  });
export type FieldSchemaItem = z.infer<typeof fieldSchemaItemSchema>;

export const fieldSchemaListSchema = z
  .array(fieldSchemaItemSchema)
  .max(50)
  .refine((items) => new Set(items.map((item) => item.key)).size === items.length, {
    message: "duplicate_field_key",
  });

/**
 * Validates feature properties against a layer's `fieldSchema` when `strictSchema` is enabled.
 * Returns the list of field keys that failed required or type checks (empty array means valid).
 */
export function validatePropertiesAgainstFieldSchema(
  props: Record<string, unknown>,
  fieldSchema: readonly FieldSchemaItem[],
): string[] {
  const invalid: string[] = [];
  for (const field of fieldSchema) {
    const val = props[field.key];
    const empty = val === undefined || val === null || val === "";
    if (empty) {
      if (field.required) invalid.push(field.key);
      continue;
    }
    switch (field.type) {
      case "text":
        if (typeof val !== "string") invalid.push(field.key);
        break;
      case "number":
        if (typeof val !== "number" || !Number.isFinite(val)) invalid.push(field.key);
        break;
      case "integer":
        if (typeof val !== "number" || !Number.isInteger(val)) invalid.push(field.key);
        break;
      case "boolean":
        if (typeof val !== "boolean") invalid.push(field.key);
        break;
      case "date":
        if (typeof val !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(val)) invalid.push(field.key);
        break;
      case "select":
        if (typeof val !== "string" || !field.options?.includes(val)) invalid.push(field.key);
        break;
    }
  }
  return invalid;
}

/** ISO-lite provenance and topology metadata stored on a GIS layer. */
export const layerMetadataSchema = z
  .object({
    source: z.string().max(240).optional(),
    captureDate: z.string().max(40).optional(),
    accuracyMeters: z.number().min(0).max(10000).optional(),
    notes: z.string().max(2000).optional(),
    allowedGeometries: z.array(z.enum(GEOMETRY_TYPES)).min(1).max(5).optional(),
    preventOverlap: z.boolean().optional(),
  })
  .strict();
export type LayerMetadata = z.infer<typeof layerMetadataSchema>;

/** Supervisor review lifecycle for team map layers. */
export const REVIEW_STATUSES = [
  "draft",
  "in_review",
  "approved",
  "changes_requested",
] as const;
export const reviewStatusSchema = z.enum(REVIEW_STATUSES);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;

/** A building's use, kept as the `use` property of a shape in a buildings layer. */
export const BUILDING_USES = [
  "residential",
  "commercial",
  "mixed",
  "office",
  "public",
  "industrial",
  "other",
] as const;
export type BuildingUse = (typeof BUILDING_USES)[number];
export const BUILDING_MAX_FLOORS = 100;
/** Metres per floor, for a building's 3D height. */
export const FLOOR_HEIGHT_METRES = 3;

/** A building's floors from its `floors` property: a whole number from 1 to 100, else null. */
export function buildingFloors(properties: Record<string, unknown>): number | null {
  const floors = Number(properties.floors);
  return Number.isInteger(floors) && floors >= 1 && floors <= BUILDING_MAX_FLOORS ? floors : null;
}

/** A building's use from its `use` property, if it is one of `BUILDING_USES`. */
export function buildingUse(properties: Record<string, unknown>): BuildingUse | null {
  return (BUILDING_USES as readonly unknown[]).includes(properties.use)
    ? (properties.use as BuildingUse)
    : null;
}

/** Project folder grouping layers in the layer tree (migration 013). */
export const layerGroupInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    projectId: z.uuid().nullable().optional(),
    zIndex: z.number().int().min(-10000).max(10000).default(0),
    published: z.boolean().default(false),
    version: z.number().int().min(0),
  })
  .strict();
export const layerGroupSchema = layerGroupInputSchema.extend({
  id: z.uuid(),
  updatedAt: z.string(),
});
export type LayerGroupInput = z.infer<typeof layerGroupInputSchema>;
export type LayerGroup = z.infer<typeof layerGroupSchema>;

const layerInputBaseSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    color: hexColor,
    /** Earlier layers, saved before migration 009, are general. */
    kind: mapLayerKindSchema.default("general"),
    /** Shown on the members' map; switching it takes a supervisor. */
    published: z.boolean().default(false),
    groupId: z.uuid().nullable().optional(),
    zIndex: z.number().int().min(-10000).max(10000).default(0),
    style: layerStyleSchema.default({}),
    crsSource: crsSourceSchema.nullable().optional(),
    description: z.string().max(1000).nullable().optional(),
    fieldSchema: fieldSchemaListSchema.default([]),
    metadata: layerMetadataSchema.default({}),
    locked: z.boolean().default(false),
    strictSchema: z.boolean().default(false),
    minZoom: z.number().int().min(0).max(22).nullable().optional(),
    maxZoom: z.number().int().min(0).max(22).nullable().optional(),
    reviewStatus: reviewStatusSchema.default("draft"),
    reviewNote: z.string().max(500).nullable().optional(),
    version: z.number().int().min(0),
  })
  .strict();

function refineLayerZoomRange(
  value: { minZoom?: number | null; maxZoom?: number | null },
  ctx: z.RefinementCtx,
) {
  if (
    value.minZoom !== null &&
    value.minZoom !== undefined &&
    value.maxZoom !== null &&
    value.maxZoom !== undefined &&
    value.minZoom > value.maxZoom
  ) {
    ctx.addIssue({ code: "custom", path: ["maxZoom"], message: "invalid_zoom_range" });
  }
}

export const layerInputSchema = layerInputBaseSchema.superRefine(refineLayerZoomRange);

const properties = z
  .record(z.string().max(100), scalarPropertyValue)
  .refine((value) => Object.keys(value).length <= 100);

export const featureInputSchema = z
  .object({
    layerId: z.uuid(),
    geometry: geometrySchema,
    properties,
    /**
     * Shown on the members' map on its own (migration 010); switching it takes a supervisor.
     * Left out, a saved shape keeps its state and a new one is not shown.
     */
    published: z.boolean().optional(),
    style: featureStyleSchema.nullable().optional(),
    basemapSourceId: z.string().min(1).max(128).nullable().optional(),
    linkedParcelId: z.uuid().nullable().optional(),
    version: z.number().int().min(0),
  })
  .strict();

export const layerSchema = layerInputBaseSchema
  .extend({ id: z.uuid(), updatedAt: z.string() })
  .superRefine(refineLayerZoomRange);
export const featureSchema = featureInputSchema.extend({ id: z.uuid(), updatedAt: z.string() });

/** Lightweight layer catalog row returned by `GET /manage/map/layers`. */
export const layerCatalogItemSchema = layerInputBaseSchema
  .extend({
    id: z.uuid(),
    updatedAt: z.string(),
    updatedBy: z.string(),
    featureCount: z.number().int().min(0),
    accessPackageIds: z.array(z.uuid()),
  })
  .superRefine(refineLayerZoomRange);
export type LayerCatalogItem = z.infer<typeof layerCatalogItemSchema>;

export const layerCatalogSchema = z
  .object({
    role: z.enum(["editor", "viewer"]),
    canPublish: z.boolean(),
    groups: z.array(layerGroupSchema).max(200),
    layers: z.array(layerCatalogItemSchema).max(500),
  })
  .strict();
export type LayerCatalog = z.infer<typeof layerCatalogSchema>;

/** Non-destructive basemap override kinds and target layers (migration 013). */
export const OVERRIDE_KINDS = ["hide_building", "hide_road", "clear_zone"] as const;
export type OverrideKind = (typeof OVERRIDE_KINDS)[number];
export const OVERRIDE_TARGETS = ["building", "transportation", "all"] as const;
export type OverrideTarget = (typeof OVERRIDE_TARGETS)[number];

const basemapOverrideBaseSchema = z
  .object({
    kind: z.enum(OVERRIDE_KINDS),
    sourceId: z.string().min(1).max(128).nullable().optional(),
    targetLayer: z.enum(OVERRIDE_TARGETS).default("building"),
    geometry: geometrySchema,
    replacedByFeatureId: z.uuid().nullable().optional(),
    published: z.boolean().default(false),
    reason: z.string().max(300).nullable().optional(),
    version: z.number().int().min(0),
  })
  .strict();

function refineBasemapOverride(
  value: z.infer<typeof basemapOverrideBaseSchema>,
  ctx: z.RefinementCtx,
) {
  if (value.kind === "hide_building" && !value.sourceId) {
    ctx.addIssue({
      code: "custom",
      path: ["sourceId"],
      message: "source_id_required",
    });
  }
  if (
    value.kind === "clear_zone" &&
    value.geometry.type !== "Polygon" &&
    value.geometry.type !== "MultiPolygon"
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["geometry"],
      message: "polygon_required",
    });
  }
  if (countGeometryVertices(value.geometry) > 5000) {
    ctx.addIssue({
      code: "custom",
      path: ["geometry"],
      message: "invalid_geometry",
    });
  }
}

export const basemapOverrideInputSchema = basemapOverrideBaseSchema.superRefine(
  refineBasemapOverride,
);
export const basemapOverrideSchema = basemapOverrideBaseSchema
  .extend({ id: z.uuid(), updatedAt: z.string() })
  .superRefine(refineBasemapOverride);
export const publishedBasemapOverrideSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(OVERRIDE_KINDS),
    sourceId: z.string().min(1).max(128).nullable().optional(),
    targetLayer: z.enum(OVERRIDE_TARGETS),
    geometry: geometrySchema,
  })
  .strict();
export type BasemapOverrideInput = z.infer<typeof basemapOverrideInputSchema>;
export type BasemapOverride = z.infer<typeof basemapOverrideSchema>;
export type PublishedBasemapOverride = z.infer<typeof publishedBasemapOverrideSchema>;

export const mapSchema = z.object({
  role: z.enum(["editor", "viewer"]),
  /** The shared team map only: whether this user may show a layer on the members' map. */
  canPublish: z.boolean().optional(),
  groups: z.array(layerGroupSchema).max(200).default([]),
  layers: z.array(layerSchema).max(500),
  features: z.array(featureSchema).max(25000),
  overrides: z.array(basemapOverrideSchema).max(5000).default([]),
  featureCounts: z.record(z.string(), z.number().int().min(0)).optional(),
  totalFeatures: z.number().int().min(0).optional(),
  truncated: z.boolean().optional(),
});

/** Paginated feature query response returned by `GET /manage/map/features`. */
export const featuresPageSchema = z
  .object({
    features: z.array(featureSchema).max(2000),
    total: z.number().int().min(0),
    nextCursor: z.string().nullable(),
    truncated: z.boolean(),
  })
  .strict();
export type FeaturesPage = z.infer<typeof featuresPageSchema>;

/** Atomic batch feature mutation payload for `PATCH /manage/map/features/batch`. */
const batchIds = z
  .array(z.uuid())
  .min(1)
  .max(500)
  .refine((ids) => new Set(ids).size === ids.length, { message: "duplicate_id" });

export const batchFeatureMutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("move_layer"), ids: batchIds, layerId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal("update_properties"),
      ids: batchIds,
      set: properties.optional(),
      unset: z.array(z.string().min(1).max(100)).max(50).optional(),
    })
    .strict()
    .refine(
      (value) =>
        (value.set && Object.keys(value.set).length > 0) ||
        (value.unset && value.unset.length > 0),
      { message: "empty_patch" },
    ),
  z
    .object({ action: z.literal("set_published"), ids: batchIds, published: z.boolean() })
    .strict(),
  z.object({ action: z.literal("delete"), ids: batchIds }).strict(),
]);
export type BatchFeatureMutation = z.infer<typeof batchFeatureMutationSchema>;

/** Layer duplication payload for `POST /manage/map/layers/:id/duplicate`. */
export const duplicateLayerInputSchema = z
  .object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(100).optional(),
    copyFeatures: z.boolean().default(false),
  })
  .strict();
export type DuplicateLayerInput = z.infer<typeof duplicateLayerInputSchema>;

/** Audit history entries stored in `gis.history` and returned by `GET /manage/map/history`. */
export const GIS_HISTORY_ENTITY_TYPES = [
  "layer",
  "feature",
  "layer_group",
  "basemap_override",
] as const;
export type GisHistoryEntityType = (typeof GIS_HISTORY_ENTITY_TYPES)[number];

export const gisHistoryEntrySchema = z
  .object({
    id: z.number().int().positive(),
    entityType: z.enum(GIS_HISTORY_ENTITY_TYPES),
    entityId: z.uuid(),
    version: z.number().int().positive(),
    snapshot: z.record(z.string(), z.unknown()),
    actorId: z.string(),
    createdAt: z.string(),
  })
  .strict();
export type GisHistoryEntry = z.infer<typeof gisHistoryEntrySchema>;

/**
 * `GET /map-layers`: the team layers shown on the members' map. A shape carries its name, its
 * area, in a buildings layer its floors and use, and any `fieldSchema` attributes explicitly
 * marked `showToClients: true` under `extraProperties`; internal notes and non-opted-in fields
 * stay with the team.
 */
export const publishedFeatureSchema = z
  .object({
    id: z.uuid(),
    geometry: geometrySchema,
    name: z.string().max(10000),
    floors: z.number().int().min(1).max(BUILDING_MAX_FLOORS).nullable(),
    use: z.enum(BUILDING_USES).nullable(),
    /** A shape's area in square metres; null for a point or a line. */
    area: z.number().nonnegative().nullable(),
    style: featureStyleSchema.nullable().optional(),
    extraProperties: properties.optional(),
  })
  .strict();
export const publishedLayerSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1).max(100),
    color: hexColor,
    kind: mapLayerKindSchema,
    groupId: z.uuid().nullable().optional(),
    zIndex: z.number().int().default(0),
    style: layerStyleSchema.default({}),
    minZoom: z.number().int().min(0).max(22).nullable().optional(),
    maxZoom: z.number().int().min(0).max(22).nullable().optional(),
    fieldSchema: fieldSchemaListSchema.optional(),
    features: z.array(publishedFeatureSchema).max(25000),
  })
  .strict();
export const publishedLayerGroupSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1).max(120),
    projectId: z.uuid().nullable().optional(),
    zIndex: z.number().int().default(0),
  })
  .strict();
export const publishedLayersSchema = z
  .object({
    groups: z.array(publishedLayerGroupSchema).max(200).default([]),
    layers: z.array(publishedLayerSchema).max(500),
  })
  .strict();

/** Chunked batch import payload used by `POST /manage/map/import` (GP-03). */
export const batchImportInputSchema = z
  .object({
    group: layerGroupInputSchema.extend({ id: z.uuid() }).optional(),
    layers: z
      .array(layerInputBaseSchema.extend({ id: z.uuid() }).superRefine(refineLayerZoomRange))
      .max(200)
      .default([]),
    features: z.array(featureInputSchema.extend({ id: z.uuid() })).max(500).default([]),
  })
  .strict();
export type BatchImportInput = z.infer<typeof batchImportInputSchema>;

type OptionalKeys<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
type NewLayerDefaultKeys =
  | "zIndex"
  | "style"
  | "fieldSchema"
  | "metadata"
  | "locked"
  | "strictSchema"
  | "reviewStatus";

export type PublishedFeature = z.infer<typeof publishedFeatureSchema>;
export type PublishedLayerGroup = z.infer<typeof publishedLayerGroupSchema>;
export type PublishedLayer = OptionalKeys<
  z.infer<typeof publishedLayerSchema>,
  "zIndex" | "style"
>;
export type PublishedLayers = Omit<z.infer<typeof publishedLayersSchema>, "groups" | "layers"> & {
  groups?: PublishedLayerGroup[];
  layers: PublishedLayer[];
};

export type Geometry = z.infer<typeof geometrySchema>;
export type Layer = OptionalKeys<z.infer<typeof layerSchema>, NewLayerDefaultKeys>;
export type MapFeature = z.infer<typeof featureSchema>;
export type MapData = Omit<z.infer<typeof mapSchema>, "groups" | "overrides" | "layers"> & {
  groups?: LayerGroup[];
  layers: Layer[];
  overrides?: BasemapOverride[];
};
export type FeatureInput = z.infer<typeof featureInputSchema>;
export type LayerInput = OptionalKeys<z.infer<typeof layerInputSchema>, NewLayerDefaultKeys>;
