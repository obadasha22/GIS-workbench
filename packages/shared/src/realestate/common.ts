import { z } from "zod";
import kinks from "@turf/kinks";
import area from "@turf/area";

// Building blocks shared by every real-estate record. Ids are UUIDs made on the device (so
// records can be created offline); users are Neon Auth subject ids. Timestamps are UTC ISO
// strings ending in Z, dates are YYYY-MM-DD.
export const idSchema = z.uuid();
export const userIdSchema = z.string().min(1).max(128);
export const dateTimeSchema = z.iso.datetime();
export const dateSchema = z.iso.date();

/** Optional field: may be left out or null, and is stored and returned as null. */
export function orNull<T extends z.ZodType>(schema: T) {
  return schema.nullable().default(null);
}

// Rounded outward from the Damascus + Rif Dimashq union. A cheap first check that also catches
// swapped coordinates; the API checks the exact union in PostGIS.
export const REGION_BBOX = [35.8, 32.6, 39.2, 34.3] as const;
export const lonSchema = z.number().min(REGION_BBOX[0]).max(REGION_BBOX[2]);
export const latSchema = z.number().min(REGION_BBOX[1]).max(REGION_BBOX[3]);
export const positionSchema = z.tuple([lonSchema, latSchema]);
export type Position = z.infer<typeof positionSchema>;
export const pointSchema = z
  .object({ type: z.literal("Point"), coordinates: positionSchema })
  .strict();
export type Point = z.infer<typeof pointSchema>;

const ring = z.array(positionSchema).min(4).max(500);
const polygonRings = z.array(ring).min(1).max(10);
/** Smallest accepted parcel or footprint, in square metres. */
export const MIN_AREA_M2 = 1;
// Parcels and project footprints: closed rings without repeated vertices, no self-intersection.
export const areaGeometrySchema = z
  .discriminatedUnion("type", [
    z.object({ type: z.literal("Polygon"), coordinates: polygonRings }).strict(),
    z
      .object({
        type: z.literal("MultiPolygon"),
        coordinates: z.array(polygonRings).min(1).max(20),
      })
      .strict(),
  ])
  .superRefine((geometry, ctx) => {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    const rings = polygons.flat();
    const feature = { type: "Feature" as const, geometry, properties: {} };
    if (
      rings.reduce((sum, r) => sum + r.length, 0) > 2000 ||
      rings.some((r) => {
        const first = r[0]!;
        const last = r[r.length - 1]!;
        const unique = new Set(r.slice(0, -1).map((p) => p.join(","))).size;
        return first[0] !== last[0] || first[1] !== last[1] || unique !== r.length - 1;
      }) ||
      area(feature) < MIN_AREA_M2 ||
      kinks(feature).features.length > 0
    ) {
      ctx.addIssue({ code: "custom", message: "invalid_geometry" });
    }
  });
export type AreaGeometry = z.infer<typeof areaGeometrySchema>;

/** Area in square metres (up to 1,000 km²). */
export const areaM2Schema = z.number().positive().max(1e9);

const text = (max: number) => z.string().trim().min(1).max(max);
/** Arabic is required, English optional. */
export function localizedText(max: number) {
  return z.object({ ar: text(max), en: text(max).optional() }).strict();
}
export type LocalizedText = z.infer<ReturnType<typeof localizedText>>;

export const CURRENCIES = ["SYP", "USD"] as const;
export const currencySchema = z.enum(CURRENCIES);
export type Currency = z.infer<typeof currencySchema>;
/** Whole units of the currency; SYP and USD prices carry no cents. */
export const moneySchema = z
  .object({
    amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    currency: currencySchema,
  })
  .strict();
export type Money = z.infer<typeof moneySchema>;

/** E.164, e.g. +963112345678. */
export const phoneSchema = z.string().regex(/^\+[1-9][0-9]{6,14}$/);

/** OCHA COD-AB pcode: governorate SY01, district SY0100, sub-district SY010000, neighbourhood N0001. */
export const pcodeSchema = z.string().regex(/^(SY[0-9]{2}|SY[0-9]{4}|SY[0-9]{6}|N[0-9]{4})$/);

/** `source_id` of a basemap building (z14): "osm:<id>" or an Overture id. */
export const buildingSourceIdSchema = z.string().regex(/^[A-Za-z0-9:_-]{1,64}$/);

/** Version sent with a write: 0 creates, otherwise the version the client last read. */
export const inputVersionSchema = z.number().int().min(0);
/** Server-owned fields on every stored record. */
export const recordMeta = {
  id: idSchema,
  version: z.number().int().min(1),
  createdAt: dateTimeSchema,
  updatedAt: dateTimeSchema,
  createdBy: userIdSchema,
  updatedBy: userIdSchema,
};
