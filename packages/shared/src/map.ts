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

export const layerInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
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
    version: z.number().int().min(0),
  })
  .strict();
export const layerSchema = layerInputSchema.extend({ id: z.uuid(), updatedAt: z.string() });
export const featureSchema = featureInputSchema.extend({ id: z.uuid(), updatedAt: z.string() });
export const mapSchema = z.object({
  role: z.enum(["editor", "viewer"]),
  layers: z.array(layerSchema).max(100),
  features: z.array(featureSchema).max(1000),
});
export type Geometry = z.infer<typeof geometrySchema>;
export type Layer = z.infer<typeof layerSchema>;
export type MapFeature = z.infer<typeof featureSchema>;
export type MapData = z.infer<typeof mapSchema>;
export type FeatureInput = z.infer<typeof featureInputSchema>;
export type LayerInput = z.infer<typeof layerInputSchema>;
