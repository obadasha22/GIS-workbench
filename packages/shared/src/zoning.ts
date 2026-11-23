import { z } from "zod";

// A zoning plan (مخطط تنظيمي) extracted from the council's CAD file, island by island
// (docs/zoning/RULEBOOK.md). Three levels the team reviews: the island (جزيرة, the property line
// of a block), its plots (مقاسم) and the building in each plot; plus the pavement between the
// island and the kerb; and the plan's green spaces (parks and gardens), across the whole plan.
// Read-only on the maps: the CAD file stays the source.

const position = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]);
const ring = z.array(position).min(4).max(2000);
/** An outline and its holes (the pavement is the kerb with the island cut out; parks have paths). */
const polygonSchema = z.object({
  type: z.literal("Polygon"),
  coordinates: z.array(ring).min(1).max(50),
});

export const ZONING_LEVELS = ["pavement", "island", "plot", "building", "park"] as const;
export type ZoningLevel = (typeof ZONING_LEVELS)[number];

const zoneCode = z.string().regex(/^[A-Z]{1,3}$/);
const metres = z.number().nonnegative();
const sides = z.tuple([metres, metres]);
/** Setback from the building to the plot line, per side: `north|street`, `east|neighbour`, … */
const setbacks = z.record(
  z.string().regex(/^(north|south|east|west)\|(street|neighbour)$/),
  metres,
);

/**
 * The plan's green spaces, one per CAD layer: the central park «حديقة مركزية», the linear park
 * along the highway «sabara», public gardens «حدائق», and the shared private gardens inside
 * plots «حدائق خاصة مشتركة».
 */
export const PARK_KINDS = ["central", "linear", "garden", "private"] as const;
export type ParkKind = (typeof PARK_KINDS)[number];

const common = { island: z.string().min(1).max(60), area: metres };
export const zoningPropertiesSchema = z.discriminatedUnion("level", [
  z.object({ level: z.literal("pavement"), ...common }),
  z.object({ level: z.literal("island"), ...common, plots: z.array(z.string().max(20)).max(200) }),
  z.object({
    level: z.literal("plot"),
    ...common,
    plot: z.string().min(1).max(20),
    zone: zoneCode,
    sides,
    /** No boundary is drawn for it in the CAD file: it is the rest of the island. */
    derived: z.boolean(),
    setbacks,
  }),
  z.object({
    level: z.literal("building"),
    ...common,
    plot: z.string().min(1).max(20),
    zone: zoneCode,
    sides,
    coverage: z.number().min(0).max(100),
    /** From the plan's floor labels, when it has one. */
    floors: z.number().int().min(1).max(100).nullable(),
  }),
  z.object({ level: z.literal("park"), kind: z.enum(PARK_KINDS), area: metres }),
]);
export type ZoningProperties = z.infer<typeof zoningPropertiesSchema>;

export const zoningFeatureSchema = z.object({
  type: z.literal("Feature"),
  geometry: polygonSchema,
  properties: zoningPropertiesSchema,
});
export type ZoningFeature = z.infer<typeof zoningFeatureSchema>;

/** One zone's building rules, from the plan's legend table. */
export const zoningRuleSchema = z.object({
  name: z.object({ ar: z.string().min(1), en: z.string().min(1) }),
  floors: z.number().int().min(1).max(100).optional(),
  height: metres.optional(),
  heightFormula: z.string().max(200).optional(),
  front: metres.optional(),
  side: metres.optional(),
  rear: metres.optional(),
});
export type ZoningRule = z.infer<typeof zoningRuleSchema>;

export const zoningPlanSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.object({ ar: z.string().min(1), en: z.string().min(1) }),
  /** Nothing is approved until the architect signs it off, island by island. */
  status: z.enum(["draft", "reviewed", "approved"]),
  source: z.object({
    file: z.string(),
    crs: z.string(),
    /** The measured shift (metres, in `crs`) applied before converting to WGS84. */
    shift: z.tuple([z.number(), z.number()]),
    extractedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    accuracy: z.string().max(400),
  }),
  rules: z.record(zoneCode, zoningRuleSchema),
  flags: z.array(z.string().max(400)).max(500),
  features: z.array(zoningFeatureSchema).max(20000),
});
export type ZoningPlan = z.infer<typeof zoningPlanSchema>;

/** `GET /manage/zoning`. */
export const zoningListSchema = z.object({ plans: z.array(zoningPlanSchema) });

/**
 * A plot's setbacks against its zone's rule: the street side is the front, the neighbour
 * sides the side setback. `null` when the rule gives no number for that kind of side.
 */
export function setbackShortfalls(
  measured: Record<string, number>,
  rule: Pick<ZoningRule, "front" | "side"> | undefined,
): { side: string; measured: number; required: number }[] {
  const out: { side: string; measured: number; required: number }[] = [];
  for (const [side, value] of Object.entries(measured)) {
    const required = side.endsWith("|street") ? rule?.front : rule?.side;
    if (required !== undefined && value < required) out.push({ side, measured: value, required });
  }
  return out;
}
