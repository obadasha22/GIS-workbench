import { z } from "zod";
import { areaGeometrySchema, dateTimeSchema, idSchema, positionSchema } from "./common";
import { bboxSchema } from "./search";

// Named areas (map plan UX-20, migration 007): developments such as Marota City, zones and
// landmarks that the team draws in the back office. The members map shows them as labelled
// outlines and lists them first in its place search. None are seeded.

export const NAMED_AREA_KINDS = ["development", "zone", "landmark"] as const;
export const namedAreaKindSchema = z.enum(NAMED_AREA_KINDS);
export type NamedAreaKind = z.infer<typeof namedAreaKindSchema>;

const name = z.string().trim().min(1).max(120);
export const namedAreaNameSchema = z.object({ ar: name, en: name }).strict();

const namedAreaFields = z
  .object({ name: namedAreaNameSchema, kind: namedAreaKindSchema, geometry: areaGeometrySchema })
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
    geometry: z
      .object({ type: z.literal("MultiPolygon"), coordinates: z.array(loosePolygon).min(1) })
      .strict(),
    /** A point inside the outline, for its label. */
    label: positionSchema,
    bbox: bboxSchema,
  })
  .strict();
export type NamedAreaPublic = z.infer<typeof namedAreaPublicSchema>;
/** `GET /named-areas` (member): the visible areas. */
export const namedAreasSchema = z
  .object({ areas: z.array(namedAreaPublicSchema).max(2000) })
  .strict();
export type NamedAreas = z.infer<typeof namedAreasSchema>;
