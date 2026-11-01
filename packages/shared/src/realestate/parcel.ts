import { z } from "zod";
import { catalogCodeSchema } from "../catalog/schema";
import {
  areaGeometrySchema,
  areaM2Schema,
  buildingSourceIdSchema,
  dateSchema,
  dateTimeSchema,
  idSchema,
  inputVersionSchema,
  localizedText,
  orNull,
  pcodeSchema,
  pointSchema,
  recordMeta,
} from "./common";

// Legal classes of land under Syrian law, plus waqf. The public sees only this class.
export const LEGAL_CLASSES = [
  "mulk", // ملك
  "amiri", // أميرية
  "matruka_murfaqa", // متروكة مرفقة
  "matruka_mahmiya", // متروكة محمية
  "khaliya_mubaha", // خالية مباحة
  "waqf", // وقف
] as const;
export const legalClassSchema = z.enum(LEGAL_CLASSES);
export type LegalClass = z.infer<typeof legalClassSchema>;

// draft → in_review → published; a supervisor may send it back to draft. A parcel that is split,
// merged or replaced by registry data is retired, never deleted.
export const PARCEL_STATUSES = ["draft", "in_review", "published", "retired"] as const;
export const parcelStatusSchema = z.enum(PARCEL_STATUSES);
export type ParcelStatus = z.infer<typeof parcelStatusSchema>;

export const PARCEL_SOURCES = [
  "team_trace",
  "gps_survey",
  "owner_plan",
  "registry",
  "import",
  // Drawn by a licensed agent on the map; always approximate, reviewed with the listing.
  "agent_trace",
] as const;
export const parcelSourceSchema = z.enum(PARCEL_SOURCES);
export const CONFIDENCE_LEVELS = ["low", "medium", "high"] as const;
export const confidenceSchema = z.enum(CONFIDENCE_LEVELS);

/** رقم العقار as written in the registry, with ASCII digits: "1234", "1234/5". */
export const parcelNumberSchema = z.string().regex(/^[0-9]{1,7}([/-][0-9]{1,5}){0,2}$/);

const parcelFields = z.object({
  geometry: areaGeometrySchema,
  // المنطقة العقارية as named in the registry, e.g. "المزة".
  cadastralZone: orNull(z.string().trim().min(1).max(100)),
  parcelNumber: orNull(parcelNumberSchema),
  // المساحة المسجلة; the measured area is computed from the geometry by the server.
  areaDeclaredM2: orNull(areaM2Schema),
  // Traced or surveyed shapes are approximate; only registry data may clear the flag.
  approximate: z.boolean(),
  source: parcelSourceSchema,
  confidence: confidenceSchema,
  sourceNote: orNull(z.string().trim().max(500)),
  legalClass: orNull(legalClassSchema),
  landUse: orNull(catalogCodeSchema),
  zoning: orNull(catalogCodeSchema),
  insideMasterPlan: orNull(z.boolean()),
  maxFloors: orNull(z.number().int().min(0).max(100)),
  // Staff only, never public.
  notes: orNull(z.string().trim().max(2000)),
});
type ParcelFields = z.infer<typeof parcelFields>;
function parcelRules(parcel: ParcelFields, ctx: z.RefinementCtx) {
  if (parcel.parcelNumber && !parcel.cadastralZone)
    ctx.addIssue({ code: "custom", path: ["cadastralZone"], message: "zone_required" });
  if (!parcel.approximate && parcel.source !== "registry")
    ctx.addIssue({ code: "custom", path: ["approximate"], message: "registry_only" });
}

export const parcelInputSchema = parcelFields
  .extend({ version: inputVersionSchema })
  .strict()
  .superRefine(parcelRules);
export const parcelSchema = parcelFields
  .extend({
    ...recordMeta,
    status: parcelStatusSchema,
    areaMeasuredM2: areaM2Schema,
    // Smallest OCHA area holding the centroid (neighbourhood, else sub-district).
    adminArea: orNull(pcodeSchema),
    centroid: pointSchema,
  })
  .strict()
  .superRefine(parcelRules);
/** What the portal sees: no notes, no source note, no editors. Published parcels only. */
export const parcelPublicSchema = parcelFields
  .omit({ notes: true, sourceNote: true })
  .extend({
    id: idSchema,
    areaMeasuredM2: areaM2Schema,
    adminArea: orNull(pcodeSchema),
    centroid: pointSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();
export type ParcelInput = z.input<typeof parcelInputSchema>;

/**
 * An outline an agent draws for a listing (`POST /manage/parcels`). The server sets the rest:
 * source `agent_trace`, approximate, low confidence, draft; only its author and staff see it.
 */
export const agentParcelInputSchema = z
  .object({
    id: idSchema,
    geometry: areaGeometrySchema,
    // What the agent knows about the land, for the reviewer; staff only.
    notes: orNull(z.string().trim().max(2000)),
  })
  .strict();
export type AgentParcelInput = z.infer<typeof agentParcelInputSchema>;

/** Most outlines in one `/manage/parcels/selectable` answer. */
export const SELECTABLE_PARCELS_LIMIT = 1000;
/**
 * A parcel an agent may put a listing on: published, or a draft the agent drew. No rights,
 * parties, notes or source notes.
 */
export const selectableParcelSchema = z
  .object({
    id: idSchema,
    geometry: areaGeometrySchema,
    areaMeasuredM2: areaM2Schema,
    adminArea: orNull(pcodeSchema),
    legalClass: orNull(legalClassSchema),
    status: parcelStatusSchema,
    source: parcelSourceSchema,
    approximate: z.boolean(),
    // Drawn by the caller and not yet published.
    mine: z.boolean(),
  })
  .strict();
export const selectableParcelsSchema = z
  .object({
    parcels: z.array(selectableParcelSchema).max(SELECTABLE_PARCELS_LIMIT),
    truncated: z.boolean(),
  })
  .strict();
export type SelectableParcel = z.infer<typeof selectableParcelSchema>;
export type Parcel = z.infer<typeof parcelSchema>;
export type ParcelPublic = z.infer<typeof parcelPublicSchema>;

export const PARTY_KINDS = [
  "person",
  "company",
  "state_body",
  "municipality",
  "waqf",
  "cooperative",
] as const;
export const partyKindSchema = z.enum(PARTY_KINDS);
export type PartyKind = z.infer<typeof partyKindSchema>;

// Parties are private: only staff read them, and ID-checked clients see names through the
// logged owners route. No national ID numbers are stored.
const partyFields = z.object({
  kind: partyKindSchema,
  name: localizedText(200),
  // Which ministry or state body (catalog state_body); required for state_body, else null.
  stateBody: orNull(catalogCodeSchema),
  // Commercial or cooperative register number.
  registrationNo: orNull(z.string().trim().min(1).max(50)),
  notes: orNull(z.string().trim().max(2000)),
});
function partyRules(party: z.infer<typeof partyFields>, ctx: z.RefinementCtx) {
  if ((party.kind === "state_body") !== (party.stateBody !== null))
    ctx.addIssue({ code: "custom", path: ["stateBody"], message: "state_body_only" });
}
export const partyInputSchema = partyFields
  .extend({ version: inputVersionSchema })
  .strict()
  .superRefine(partyRules);
export const partySchema = partyFields.extend(recordMeta).strict().superRefine(partyRules);
export type PartyInput = z.input<typeof partyInputSchema>;
export type Party = z.infer<typeof partySchema>;

export const RIGHT_TYPES = ["ownership", "usufruct", "mortgage", "easement", "dispute"] as const;
export const rightTypeSchema = z.enum(RIGHT_TYPES);
export type RightType = z.infer<typeof rightTypeSchema>;
/** A Syrian registry parcel is divided into 2400 shares (أسهم). */
export const SHARES_TOTAL = 2400;

// Links a party to a parcel, or to one unit (قسم) of it. Mortgage: the lender; easement: the
// beneficiary; dispute: the claimant.
const rightFields = z.object({
  parcelId: idSchema,
  unitId: orNull(idSchema),
  partyId: idSchema,
  type: rightTypeSchema,
  // Out of 2400. Required for ownership, allowed for usufruct, otherwise null.
  shares: orNull(z.number().int().min(1).max(SHARES_TOTAL)),
  startDate: orNull(dateSchema),
  endDate: orNull(dateSchema),
  // Deed, court or notary reference as written on the document.
  documentRef: orNull(z.string().trim().min(1).max(100)),
  note: orNull(z.string().trim().max(1000)),
  // A team member checked a document for this right.
  verified: z.boolean().default(false),
});
function rightRules(right: z.infer<typeof rightFields>, ctx: z.RefinementCtx) {
  if (right.type === "ownership" && right.shares === null)
    ctx.addIssue({ code: "custom", path: ["shares"], message: "shares_required" });
  if (!["ownership", "usufruct"].includes(right.type) && right.shares !== null)
    ctx.addIssue({ code: "custom", path: ["shares"], message: "shares_not_allowed" });
  if (right.startDate && right.endDate && right.endDate < right.startDate)
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "ends_before_start" });
}
export const rightInputSchema = rightFields
  .extend({ version: inputVersionSchema })
  .strict()
  .superRefine(rightRules);
export const rightSchema = rightFields.extend(recordMeta).strict().superRefine(rightRules);
export type RightInput = z.input<typeof rightInputSchema>;
export type Right = z.infer<typeof rightSchema>;

/**
 * Ownership shares held per parcel (and unit) by current rights, keyed "parcelId" or
 * "parcelId/unitId". The API rejects a write that takes any total above SHARES_TOTAL.
 */
export function ownershipShares(
  rights: Pick<Right, "parcelId" | "unitId" | "type" | "shares" | "endDate">[],
  today: string,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const right of rights) {
    if (right.type !== "ownership" || (right.endDate && right.endDate < today)) continue;
    const key = right.unitId ? `${right.parcelId}/${right.unitId}` : right.parcelId;
    totals.set(key, (totals.get(key) ?? 0) + (right.shares ?? 0));
  }
  return totals;
}

// An apartment, shop or office inside a basemap building: the team picks the footprint
// instead of tracing it.
const buildingUnitFields = z.object({
  parcelId: orNull(idSchema),
  buildingSourceId: buildingSourceIdSchema,
  // Footprint centroid, kept so the unit stays on the map if a basemap refresh drops it.
  location: pointSchema,
  subtype: catalogCodeSchema,
  floor: orNull(z.number().int().min(-5).max(200)),
  // Apartment or shop number, or the registry section (القسم).
  unitNumber: orNull(z.string().trim().min(1).max(20)),
  areaM2: orNull(areaM2Schema),
  rooms: orNull(z.number().int().min(0).max(50)),
  bathrooms: orNull(z.number().int().min(0).max(20)),
});
export const buildingUnitInputSchema = buildingUnitFields
  .extend({ version: inputVersionSchema })
  .strict();
export const buildingUnitSchema = buildingUnitFields.extend(recordMeta).strict();
export type BuildingUnitInput = z.input<typeof buildingUnitInputSchema>;
export type BuildingUnit = z.infer<typeof buildingUnitSchema>;
