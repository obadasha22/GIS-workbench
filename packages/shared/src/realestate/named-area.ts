import { z } from "zod";
import { areaGeometrySchema, dateTimeSchema, idSchema, positionSchema } from "./common";
import { bboxSchema } from "./search";

// Named areas (map plan UX-20, migration 007): developments such as Marota City, zones and
// landmarks that the team draws in the back office. The members map shows them by name, as a
// normal map shows a place, and lists them first in its place search. None are seeded.

export const NAMED_AREA_KINDS = ["development", "zone", "landmark"] as const;
export const namedAreaKindSchema = z.enum(NAMED_AREA_KINDS);
export type NamedAreaKind = z.infer<typeof namedAreaKindSchema>;

const name = z.string().trim().min(1).max(120);
export const namedAreaNameSchema = z.object({ ar: name, en: name }).strict();

// How an area is drawn on both maps (migration 008), as a GIS layer's symbology: a fill, an
// outline and the name. An area without its own style takes its kind's.
export const NAMED_AREA_OUTLINES = ["solid", "dashed", "dotted", "none"] as const;
export const namedAreaOutlineSchema = z.enum(NAMED_AREA_OUTLINES);
export type NamedAreaOutline = z.infer<typeof namedAreaOutlineSchema>;
export const NAMED_AREA_MAX_FILL = 0.6;
export const namedAreaStyleSchema = z
  .object({
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    /** Fill opacity: 0 leaves only the outline. */
    fill: z.number().min(0).max(NAMED_AREA_MAX_FILL),
    outline: namedAreaOutlineSchema,
    /** Outline width in screen pixels. */
    width: z.number().min(1).max(6),
    /** Whether the name is written on the map. */
    label: z.boolean(),
  })
  .strict();
export type NamedAreaStyle = z.infer<typeof namedAreaStyleSchema>;

/** The basemap's own place-name colour, so a plain area reads as part of the map. */
export const NAMED_AREA_PLAIN_COLOR = "#475569";
const plain: NamedAreaStyle = {
  color: NAMED_AREA_PLAIN_COLOR,
  fill: 0,
  outline: "none",
  width: 2,
  label: true,
};
/**
 * Each kind's style, for areas without their own. By the owner's choice, an area is drawn as a
 * normal map draws a place: its name only, with no fill or outline. A colour, fill or outline is
 * set per area at `/admin/areas`.
 */
export const NAMED_AREA_KIND_STYLES: Record<NamedAreaKind, NamedAreaStyle> = {
  development: plain,
  zone: plain,
  landmark: plain,
};

/** The style an area is drawn with: its own, or its kind's. */
export function namedAreaStyle(area: {
  kind: NamedAreaKind;
  style?: NamedAreaStyle | null;
}): NamedAreaStyle {
  return area.style ?? NAMED_AREA_KIND_STYLES[area.kind];
}

const namedAreaFields = z
  .object({
    name: namedAreaNameSchema,
    kind: namedAreaKindSchema,
    geometry: areaGeometrySchema,
    /** null: the kind's style. Left out of an update, the stored style stays. */
    style: namedAreaStyleSchema.nullable().optional(),
  })
  .strict();
/** `POST /manage/named-areas` (editor): the id is made by the client, as for parcels. */
export const namedAreaCreateSchema = namedAreaFields.extend({ id: idSchema }).strict();
export type NamedAreaCreate = z.infer<typeof namedAreaCreateSchema>;
/** `PUT /manage/named-areas/:id` (editor; changing `hidden` takes a supervisor). */
export const namedAreaUpdateSchema = namedAreaFields
  .extend({ hidden: z.boolean(), version: z.number().int().min(1) })
  .strict();
export type NamedAreaUpdate = z.infer<typeof namedAreaUpdateSchema>;

/** The stored area as staff see it (full outline, hidden ones included). */
export const namedAreaSchema = namedAreaFields
  .extend({
    id: idSchema,
    style: namedAreaStyleSchema.nullable(),
    hidden: z.boolean(),
    version: z.number().int().min(1),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
    createdBy: z.string(),
    updatedBy: z.string(),
  })
  .strict();
export type NamedArea = z.infer<typeof namedAreaSchema>;
export const namedAreaListSchema = z.object({ areas: z.array(namedAreaSchema) }).strict();

// The members map's copy is simplified (about 2 m), so it is not held to the drawing rules.
const loosePolygon = z.array(z.array(positionSchema).min(4)).min(1);
export const namedAreaPublicSchema = z
  .object({
    id: idSchema,
    name: namedAreaNameSchema,
    kind: namedAreaKindSchema,
    style: namedAreaStyleSchema.nullable(),
    geometry: z
      .object({ type: z.literal("MultiPolygon"), coordinates: z.array(loosePolygon).min(1) })
      .strict(),
    /** A point inside the outline, for its label. */
    label: positionSchema,
    /** Its area in square metres, from the full outline. */
    area: z.number().nonnegative(),
    bbox: bboxSchema,
  })
  .strict();
export type NamedAreaPublic = z.infer<typeof namedAreaPublicSchema>;
/** `GET /named-areas` (member): the visible areas. */
export const namedAreasSchema = z
  .object({ areas: z.array(namedAreaPublicSchema).max(2000) })
  .strict();
export type NamedAreas = z.infer<typeof namedAreasSchema>;
