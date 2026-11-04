import { z } from "zod";
import kinks from "@turf/kinks";
import area from "@turf/area";

const position = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]);
const ring = z.array(position).min(4).max(500);
export const mapIdSchema = z.uuid();
export const geometrySchema = z
  .discriminatedUnion("type", [
    z.object({ type: z.literal("Point"), coordinates: position }),
    z.object({ type: z.literal("LineString"), coordinates: z.array(position).min(2).max(500) }),
    z.object({ type: z.literal("Polygon"), coordinates: z.array(ring).length(1) }),
  ])
  .superRefine((geometry, ctx) => {
    if (geometry.type !== "Polygon") return;
    const vertices = geometry.coordinates[0]!;
    const first = vertices[0]!;
    const last = vertices[vertices.length - 1]!;
    const feature = { type: "Feature" as const, geometry, properties: {} };
    if (
      first[0] !== last[0] ||
      first[1] !== last[1] ||
      new Set(vertices.slice(0, -1).map((p) => p.join(","))).size !== vertices.length - 1 ||
      area(feature) < 0.1 ||
      kinks(feature).features.length > 0
    ) {
      ctx.addIssue({ code: "custom", message: "invalid_geometry" });
    }
  });

/**
 * What a team map layer holds (migration 009). Buildings draw as 3D blocks, as tall as their
 * floors; areas and other shapes draw flat.
 */
export const MAP_LAYER_KINDS = ["general", "buildings", "areas"] as const;
export const mapLayerKindSchema = z.enum(MAP_LAYER_KINDS);
export type MapLayerKind = z.infer<typeof mapLayerKindSchema>;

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

export const layerInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    /** Earlier layers, saved before migration 009, are general. */
    kind: mapLayerKindSchema.default("general"),
    /** Shown on the members' map; switching it takes a supervisor. */
    published: z.boolean().default(false),
    version: z.number().int().min(0),
  })
  .strict();
const properties = z
  .record(
    z.string().max(100),
    z.union([z.string().max(10000), z.number().finite(), z.boolean(), z.null()]),
  )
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
    version: z.number().int().min(0),
  })
  .strict();
export const layerSchema = layerInputSchema.extend({ id: z.uuid(), updatedAt: z.string() });
export const featureSchema = featureInputSchema.extend({ id: z.uuid(), updatedAt: z.string() });
export const mapSchema = z.object({
  role: z.enum(["editor", "viewer"]),
  /** The shared team map only: whether this user may show a layer on the members' map. */
  canPublish: z.boolean().optional(),
  layers: z.array(layerSchema).max(100),
  features: z.array(featureSchema).max(1000),
});

/**
 * `GET /map-layers`: the team layers shown on the members' map. A shape carries only its name,
 * its area and, in a buildings layer, its floors and use; its notes and other properties stay with
 * the team.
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
  })
  .strict();
export const publishedLayerSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1).max(100),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    kind: mapLayerKindSchema,
    features: z.array(publishedFeatureSchema).max(1000),
  })
  .strict();
export const publishedLayersSchema = z
  .object({ layers: z.array(publishedLayerSchema).max(100) })
  .strict();
export type PublishedFeature = z.infer<typeof publishedFeatureSchema>;
export type PublishedLayer = z.infer<typeof publishedLayerSchema>;
export type PublishedLayers = z.infer<typeof publishedLayersSchema>;

export type Geometry = z.infer<typeof geometrySchema>;
export type Layer = z.infer<typeof layerSchema>;
export type MapFeature = z.infer<typeof featureSchema>;
export type MapData = z.infer<typeof mapSchema>;
export type FeatureInput = z.infer<typeof featureInputSchema>;
export type LayerInput = z.infer<typeof layerInputSchema>;
