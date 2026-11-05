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
  moneySchema,
  orNull,
  pcodeSchema,
  phoneSchema,
  pointSchema,
  recordMeta,
  userIdSchema,
} from "./common";
import { parcelPublicSchema, SHARES_TOTAL } from "./parcel";

/**
 * The categories of the first catalogs, used by the sample data. Plan v4 (V4-2): the team edits
 * the category list in the back office, so a category is any catalog code and the API checks
 * it against the catalog in the database.
 */
export const LISTING_CATEGORIES = [
  "land_agricultural",
  "residential",
  "commercial",
  "projects_investment",
] as const;
export const listingCategorySchema = catalogCodeSchema;
export type ListingCategory = string;

// How a property is offered. "investment" is a long-term investment (usufruct, BOT…) and
// "partnership" a public-private partnership (Law 5/2016); their legal form is
// `investmentForm`, a catalog code the team can extend.
export const DEAL_TYPES = ["sale", "rent", "investment", "partnership", "project"] as const;
export const dealTypeSchema = z.enum(DEAL_TYPES);
export type DealType = z.infer<typeof dealTypeSchema>;

/** Deal types that carry an investment form and term. */
export const INVESTMENT_DEALS = ["investment", "partnership"] as const;

/** A direct offer, or a public auction (مزايدة) or tender (مناقصة) with a deadline. */
export const OFFER_METHODS = ["direct", "auction", "tender"] as const;
export const offerMethodSchema = z.enum(OFFER_METHODS);
export type OfferMethod = z.infer<typeof offerMethodSchema>;

/** The legal state of the offer, shown to clients beside the listing status. */
export const AVAILABILITY = ["available", "under_contract", "legal_review"] as const;
export const availabilitySchema = z.enum(AVAILABILITY);
export type Availability = z.infer<typeof availabilitySchema>;

/**
 * Who owns the property, as clients see it. A public owner (state body, municipality, waqf,
 * cooperative) is named; a private owner (person or company) never is.
 */
export const OWNER_KINDS = ["state", "municipality", "waqf", "cooperative", "private"] as const;
export const ownerKindSchema = z.enum(OWNER_KINDS);
export type OwnerKind = z.infer<typeof ownerKindSchema>;
/** The party kinds each public owner kind may name. */
export const OWNER_PARTY_KINDS = {
  state: "state_body",
  municipality: "municipality",
  waqf: "waqf",
  cooperative: "cooperative",
} as const satisfies Record<Exclude<OwnerKind, "private">, string>;

export const LISTING_STATUSES = [
  "draft",
  "in_review",
  "active",
  "under_offer",
  "closed",
  "withdrawn",
  "expired",
] as const;
export const listingStatusSchema = z.enum(LISTING_STATUSES);
export type ListingStatus = z.infer<typeof listingStatusSchema>;
/** Statuses the portal shows. */
export const PUBLIC_LISTING_STATUSES = ["active", "under_offer"] as const;

export const RENT_PERIODS = ["month", "year"] as const;
/** "approximate" shows a circle of about 300 m instead of the exact pin. */
export const LOCATION_PRECISIONS = ["exact", "approximate"] as const;
/** Longest validity of one listing period, in days. */
export const MAX_LISTING_DAYS = 365;

const contactSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    phone: phoneSchema,
    whatsapp: z.boolean(),
  })
  .strict();

const listingFields = z.object({
  category: listingCategorySchema,
  // listing_subtype code whose parent is the category; the API checks it against the catalog.
  subtype: catalogCodeSchema,
  dealType: dealTypeSchema,
  title: localizedText(160),
  description: localizedText(5000),
  // null = price on request.
  price: moneySchema.nullable(),
  rentPeriod: orNull(z.enum(RENT_PERIODS)),
  negotiable: z.boolean().default(false),
  areaM2: areaM2Schema,
  // Shares of 2400 (أسهم) offered when only part of the property is for sale; null = the
  // whole property. areaM2 stays the whole property's area and price is for the shares.
  sharesOffered: orNull(z.number().int().min(1).lt(SHARES_TOTAL)),
  rooms: orNull(z.number().int().min(0).max(50)),
  bathrooms: orNull(z.number().int().min(0).max(20)),
  floor: orNull(z.number().int().min(-5).max(200)),
  buildYear: orNull(z.number().int().min(1800).max(2100)),
  // catalog title_document, e.g. طابو أخضر.
  titleDocument: orNull(catalogCodeSchema),
  amenities: z.array(catalogCodeSchema).max(40).default([]),
  parcelId: orNull(idSchema),
  unitId: orNull(idSchema),
  projectId: orNull(idSchema),
  location: pointSchema,
  locationPrecision: z.enum(LOCATION_PRECISIONS).default("exact"),
  // Revealed only through the logged contact route.
  contact: contactSchema,
  agencyId: orNull(idSchema),
  validFrom: dateSchema,
  validUntil: dateSchema,
  offerMethod: offerMethodSchema.default("direct"),
  // Required for an auction or tender: when offers close.
  offerDeadline: orNull(dateTimeSchema),
  // The owner body's announcement number, for an auction or tender.
  announcementRef: orNull(z.string().trim().min(1).max(60)),
  // The offer terms as the owner published them.
  terms: orNull(localizedText(5000)),
  // catalog investment_form, with the term in years; only for investment and partnership.
  investmentForm: orNull(catalogCodeSchema),
  investmentYears: orNull(z.number().int().min(1).max(99)),
  availability: availabilitySchema.default("available"),
  ownerKind: ownerKindSchema,
  // The public owner's party. May stay empty while an agent's listing is a draft; a public
  // owner needs it before the listing is published (`owner_required`). Never set for private.
  ownerPartyId: orNull(idSchema),
});
type ListingFields = z.infer<typeof listingFields>;
function listingRules(listing: ListingFields, ctx: z.RefinementCtx) {
  if ((listing.dealType === "rent") !== (listing.rentPeriod !== null))
    ctx.addIssue({ code: "custom", path: ["rentPeriod"], message: "rent_only" });
  if (listing.dealType === "project" && !listing.projectId)
    ctx.addIssue({ code: "custom", path: ["projectId"], message: "project_required" });
  const timed = listing.offerMethod !== "direct";
  if (timed !== (listing.offerDeadline !== null))
    ctx.addIssue({ code: "custom", path: ["offerDeadline"], message: "deadline_with_auction" });
  if (!timed && listing.announcementRef !== null)
    ctx.addIssue({ code: "custom", path: ["announcementRef"], message: "auction_only" });
  if (listing.offerDeadline !== null) {
    const deadline = listing.offerDeadline.slice(0, 10);
    if (deadline < listing.validFrom || deadline > listing.validUntil)
      ctx.addIssue({ code: "custom", path: ["offerDeadline"], message: "deadline_in_validity" });
  }
  const investment = (INVESTMENT_DEALS as readonly string[]).includes(listing.dealType);
  if (!investment && (listing.investmentForm !== null || listing.investmentYears !== null))
    ctx.addIssue({ code: "custom", path: ["investmentForm"], message: "investment_only" });
  if (listing.ownerKind === "private" && listing.ownerPartyId !== null)
    ctx.addIssue({ code: "custom", path: ["ownerPartyId"], message: "private_owner_unnamed" });
  if (listing.sharesOffered !== null && !["sale", "investment"].includes(listing.dealType))
    ctx.addIssue({ code: "custom", path: ["sharesOffered"], message: "shares_sale_only" });
  if (new Set(listing.amenities).size !== listing.amenities.length)
    ctx.addIssue({ code: "custom", path: ["amenities"], message: "duplicate" });
  const days = (Date.parse(listing.validUntil) - Date.parse(listing.validFrom)) / 86_400_000;
  if (days < 1 || days > MAX_LISTING_DAYS)
    ctx.addIssue({ code: "custom", path: ["validUntil"], message: "validity_range" });
}

export const listingInputSchema = listingFields
  .extend({ version: inputVersionSchema })
  .strict()
  .superRefine(listingRules);
const listingRecordFields = listingFields.extend({
  ...recordMeta,
  status: listingStatusSchema,
  // The agent or data-entry user who owns the listing.
  authorId: userIdSchema,
  publishedAt: orNull(dateTimeSchema),
  // Price in USD for sorting and filtering, per month for rent; set by the server from the
  // latest exchange rate. null when the price is on request or no rate exists.
  priceUsd: orNull(z.number().int().min(0)),
  adminArea: orNull(pcodeSchema),
});
export const listingSchema = listingRecordFields.strict().superRefine(listingRules);
export type ListingInput = z.input<typeof listingInputSchema>;
export type Listing = z.infer<typeof listingSchema>;

/** SYP per USD for one day, set by an admin; used to fill priceUsd. */
export const fxRateInputSchema = z.object({ sypPerUsd: z.number().positive().max(1e9) }).strict();
export const fxRateSchema = fxRateInputSchema
  .extend({ day: dateSchema, setBy: userIdSchema, createdAt: dateTimeSchema })
  .strict();
export type FxRate = z.infer<typeof fxRateSchema>;

export const MEDIA_KINDS = ["photo", "floor_plan", "video", "drone", "document"] as const;
export const MEDIA_OWNERS = ["listing", "project", "parcel"] as const;
export const MEDIA_TYPES = [
  "image/webp",
  "image/jpeg",
  "image/png",
  "application/pdf",
  "video/mp4",
] as const;
/** Upload limits per kind, in bytes. Photos are shrunk to about 200 KB WebP in the browser. */
export const MEDIA_MAX_BYTES: Record<(typeof MEDIA_KINDS)[number], number> = {
  photo: 1_000_000,
  floor_plan: 2_000_000,
  drone: 2_000_000,
  document: 10_000_000,
  video: 50_000_000,
};

/** Longest side, in pixels, of a photo's small copy, which lists, cards and the map show. */
export const THUMB_LONGEST_SIDE = 480;
/** Upload limit of the small copy, in bytes (about 25 KB as WebP). */
export const THUMB_MAX_BYTES = 100_000;
/** Public media never change under a key, so browsers may keep them for a year. */
export const MEDIA_CACHE_CONTROL = "public, max-age=31536000, immutable";
/**
 * Key of a photo's small copy, stored beside it: `listing/x/id.webp` → `listing/x/id-480.webp`.
 * Photos uploaded without one have none; viewers fall back to the photo itself.
 */
export function thumbKey(key: string): string {
  return key.replace(/(\.[a-z0-9]+)$/, `-${THUMB_LONGEST_SIDE}$1`);
}

const mediaFields = z.object({
  ownerType: z.enum(MEDIA_OWNERS),
  ownerId: idSchema,
  kind: z.enum(MEDIA_KINDS),
  caption: orNull(localizedText(200)),
  // Order in the gallery; 0 is the cover.
  position: z.number().int().min(0).max(99),
  // Documents are always staff-only.
  visibility: z.enum(["public", "staff"]),
});
function mediaRules(media: z.infer<typeof mediaFields>, ctx: z.RefinementCtx) {
  if (media.kind === "document" && media.visibility !== "staff")
    ctx.addIssue({ code: "custom", path: ["visibility"], message: "documents_are_staff_only" });
}
/** Sent with the file in one multipart upload. */
export const mediaInputSchema = mediaFields.strict().superRefine(mediaRules);
export const mediaSchema = mediaFields
  .extend({
    ...recordMeta,
    // R2 object key, set by the server. Public media are served from a public path.
    key: z.string().regex(/^[a-z0-9][a-z0-9/_.-]{0,199}$/),
    contentType: z.enum(MEDIA_TYPES),
    bytes: z.number().int().positive().max(50_000_000),
    width: orNull(z.number().int().positive().max(20_000)),
    height: orNull(z.number().int().positive().max(20_000)),
  })
  .strict()
  .superRefine(mediaRules);
/** Changes a stored item's caption or gallery position; the file, kind and visibility stay. */
export const mediaUpdateSchema = mediaFields
  .pick({ caption: true, position: true })
  .extend({ version: recordMeta.version })
  .strict();
export const mediaPublicSchema = z
  .object({
    id: idSchema,
    kind: z.enum(MEDIA_KINDS),
    key: mediaSchema.shape.key,
    contentType: z.enum(MEDIA_TYPES),
    width: orNull(z.number().int().positive()),
    height: orNull(z.number().int().positive()),
    caption: orNull(localizedText(200)),
    position: z.number().int().min(0),
  })
  .strict();
export type MediaInput = z.input<typeof mediaInputSchema>;
export type MediaUpdate = z.input<typeof mediaUpdateSchema>;
export type Media = z.infer<typeof mediaSchema>;

/** A row of the back office's listing list: the listing and its cover, the first public photo. */
export const listingRowSchema = listingRecordFields
  .extend({ cover: orNull(mediaSchema) })
  .strict()
  .superRefine(listingRules);
export type ListingRow = z.infer<typeof listingRowSchema>;
export type MediaPublic = z.infer<typeof mediaPublicSchema>;

export const PROJECT_STAGES = ["planned", "under_construction", "completed", "on_hold"] as const;
// A project holds the structured facts; it is published through a listing with deal type
// "project", so it shares the listing review.
const projectFields = z.object({
  name: localizedText(160),
  description: localizedText(5000),
  developerName: orNull(localizedText(200)),
  stage: z.enum(PROJECT_STAGES),
  location: pointSchema,
  footprint: orNull(areaGeometrySchema),
  parcelIds: z.array(idSchema).max(50).default([]),
  deliveryDate: orNull(dateSchema),
  unitsTotal: orNull(z.number().int().min(1).max(100_000)),
  // Instalment terms in words.
  paymentPlan: orNull(localizedText(2000)),
});
export const projectInputSchema = projectFields.extend({ version: inputVersionSchema }).strict();
export const projectSchema = projectFields.extend(recordMeta).strict();
export type ProjectInput = z.input<typeof projectInputSchema>;
export type Project = z.infer<typeof projectSchema>;

export const UNIT_AVAILABILITY = ["available", "reserved", "sold"] as const;
const projectUnitFields = z.object({
  projectId: idSchema,
  // As the developer names it, e.g. "A-12".
  label: z.string().trim().min(1).max(40),
  subtype: catalogCodeSchema,
  floor: orNull(z.number().int().min(-5).max(200)),
  areaM2: areaM2Schema,
  rooms: orNull(z.number().int().min(0).max(50)),
  price: moneySchema.nullable(),
  availability: z.enum(UNIT_AVAILABILITY),
  buildingSourceId: orNull(buildingSourceIdSchema),
});
export const projectUnitInputSchema = projectUnitFields
  .extend({ version: inputVersionSchema })
  .strict();
export const projectUnitSchema = projectUnitFields.extend(recordMeta).strict();
export type ProjectUnitInput = z.input<typeof projectUnitInputSchema>;
export type ProjectUnit = z.infer<typeof projectUnitSchema>;
export const projectPublicSchema = projectFields
  .extend({
    id: idSchema,
    units: z.array(projectUnitFields.extend({ id: idSchema }).strict()).max(2000),
    media: z.array(mediaPublicSchema).max(100),
    updatedAt: dateTimeSchema,
  })
  .strict();
export type ProjectPublic = z.infer<typeof projectPublicSchema>;

/** The listing page. Contact phone, author and internal fields stay out. */
export const listingPublicSchema = listingFields
  .omit({ contact: true, agencyId: true, ownerPartyId: true })
  .extend({
    id: idSchema,
    status: z.enum(PUBLIC_LISTING_STATUSES),
    publishedAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
    adminArea: orNull(pcodeSchema),
    contactName: z.string(),
    contactWhatsapp: z.boolean(),
    agency: orNull(
      z.object({ id: idSchema, name: localizedText(200), verified: z.boolean() }).strict(),
    ),
    agentVerified: z.boolean(),
    media: z.array(mediaPublicSchema).max(100),
    parcel: orNull(parcelPublicSchema),
    // The owner as clients see it: a public owner's name, never a private one's.
    owner: z
      .object({ kind: ownerKindSchema, name: orNull(localizedText(200)) })
      .strict()
      .refine((owner) => owner.kind !== "private" || owner.name === null, {
        message: "private_owner_unnamed",
      }),
  })
  .strict();
export type ListingPublic = z.infer<typeof listingPublicSchema>;
