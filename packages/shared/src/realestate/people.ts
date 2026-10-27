import { z } from "zod";
import {
  dateTimeSchema,
  idSchema,
  inputVersionSchema,
  localizedText,
  orNull,
  phoneSchema,
  recordMeta,
  userIdSchema,
} from "./common";
import { partyKindSchema, rightTypeSchema, SHARES_TOTAL } from "./parcel";
import { listingSearchQuerySchema } from "./search";

// admin: everything, including roles. reviewer: approves listings, parcels and ID checks.
// data_entry: traces parcels, enters parties, rights and listings. agent: own listings.
// client: favourites, saved searches, inquiries; owner names after an approved ID check.
export const USER_ROLES = ["admin", "reviewer", "data_entry", "agent", "client"] as const;
export const userRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof userRoleSchema>;
export const STAFF_ROLES = ["admin", "reviewer", "data_entry"] as const satisfies UserRole[];

export const userSchema = z
  .object({
    id: userIdSchema,
    role: userRoleSchema,
    displayName: z.string().trim().min(1).max(100),
    phone: orNull(phoneSchema),
    agencyId: orNull(idSchema),
    // The team checked the agent's licence or identity.
    agentVerified: z.boolean(),
    // An approved, unexpired ID check exists (derived).
    idVerified: z.boolean(),
    version: z.number().int().min(1),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();
export type User = z.infer<typeof userSchema>;
/** What a user may change about themselves. */
export const profileInputSchema = z
  .object({
    displayName: z.string().trim().min(1).max(100),
    phone: orNull(phoneSchema),
    version: z.number().int().min(1),
  })
  .strict();
export const roleChangeSchema = z
  .object({
    role: userRoleSchema,
    agencyId: orNull(idSchema),
    agentVerified: z.boolean(),
    version: z.number().int().min(1),
  })
  .strict();

const agencyFields = z.object({
  name: localizedText(200),
  licenseNo: orNull(z.string().trim().min(1).max(50)),
  phone: orNull(phoneSchema),
  verified: z.boolean(),
});
export const agencyInputSchema = agencyFields.extend({ version: inputVersionSchema }).strict();
export const agencySchema = agencyFields.extend(recordMeta).strict();
export type Agency = z.infer<typeof agencySchema>;

export const ID_DOCUMENT_TYPES = ["national_id", "passport"] as const;
export const ID_VERIFICATION_STATUSES = ["pending", "approved", "rejected", "expired"] as const;
export const ID_REJECTION_REASONS = [
  "unreadable",
  "mismatch",
  "expired_document",
  "other",
] as const;
// The images sit in a private bucket; no ID number is stored. An approval lasts a year.
export const idVerificationInputSchema = z
  .object({
    documentType: z.enum(ID_DOCUMENT_TYPES),
    // Private object keys returned by the upload route, front and back.
    documentKeys: z
      .array(z.string().regex(/^id\/[a-z0-9/_.-]{1,200}$/))
      .min(1)
      .max(3),
  })
  .strict();
export const idVerificationSchema = z
  .object({
    id: idSchema,
    userId: userIdSchema,
    documentType: z.enum(ID_DOCUMENT_TYPES),
    status: z.enum(ID_VERIFICATION_STATUSES),
    rejectionReason: orNull(z.enum(ID_REJECTION_REASONS)),
    submittedAt: dateTimeSchema,
    reviewedBy: orNull(userIdSchema),
    reviewedAt: orNull(dateTimeSchema),
    expiresAt: orNull(dateTimeSchema),
    version: z.number().int().min(1),
  })
  .strict();
export const idVerificationDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    rejectionReason: orNull(z.enum(ID_REJECTION_REASONS)),
    version: z.number().int().min(1),
  })
  .strict()
  .refine((d) => (d.decision === "reject") === (d.rejectionReason !== null), {
    message: "reason_required",
    path: ["rejectionReason"],
  });
export type IdVerification = z.infer<typeof idVerificationSchema>;

/** A verified client asks for the owners of a parcel; the reason is logged with the view. */
export const ownerNamesRequestSchema = z
  .object({ reason: z.string().trim().min(3).max(200) })
  .strict();
export const parcelOwnersSchema = z
  .object({
    parcelId: idSchema,
    owners: z
      .array(
        z
          .object({
            partyId: idSchema,
            kind: partyKindSchema,
            name: localizedText(200),
            type: rightTypeSchema,
            shares: orNull(z.number().int().min(1).max(SHARES_TOTAL)),
          })
          .strict(),
      )
      .max(500),
  })
  .strict();
/** One row per owners view. Kept for audit, never deleted. */
export const ownerNameViewSchema = z
  .object({
    id: z.number().int().positive(),
    viewerId: userIdSchema,
    parcelId: idSchema,
    partyIds: z.array(idSchema).max(500),
    reason: z.string().max(200),
    viewedAt: dateTimeSchema,
  })
  .strict();
export type ParcelOwners = z.infer<typeof parcelOwnersSchema>;
export type OwnerNameView = z.infer<typeof ownerNameViewSchema>;

/** Answer to a tap on "show phone"; each reveal is logged. */
export const contactRevealSchema = z
  .object({ name: z.string(), phone: phoneSchema, whatsapp: z.boolean() })
  .strict();
export type ContactReveal = z.infer<typeof contactRevealSchema>;

export const INQUIRY_STATUSES = ["new", "answered", "closed"] as const;
export const inquiryInputSchema = z
  .object({
    listingId: idSchema,
    message: z.string().trim().min(1).max(2000),
    // How the agent should reply; the phone is the client's own.
    phone: orNull(phoneSchema),
    preferredContact: z.enum(["phone", "whatsapp"]),
  })
  .strict();
export const inquirySchema = inquiryInputSchema
  .extend({
    id: idSchema,
    clientId: userIdSchema,
    status: z.enum(INQUIRY_STATUSES),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();
export const inquiryUpdateSchema = z.object({ status: z.enum(INQUIRY_STATUSES) }).strict();
export type InquiryInput = z.input<typeof inquiryInputSchema>;
export type Inquiry = z.infer<typeof inquirySchema>;

export const favouriteSchema = z
  .object({ listingId: idSchema, createdAt: dateTimeSchema })
  .strict();
export type Favourite = z.infer<typeof favouriteSchema>;

export const SAVED_SEARCH_ALERTS = ["off", "daily", "instant"] as const;
export const savedSearchInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    query: listingSearchQuerySchema,
    alerts: z.enum(SAVED_SEARCH_ALERTS),
    version: inputVersionSchema,
  })
  .strict();
export const savedSearchSchema = savedSearchInputSchema
  .extend({
    id: idSchema,
    userId: userIdSchema,
    version: z.number().int().min(1),
    lastNotifiedAt: orNull(dateTimeSchema),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();
export type SavedSearchInput = z.input<typeof savedSearchInputSchema>;
export type SavedSearch = z.infer<typeof savedSearchSchema>;

// The text of a notification comes from the interface translations by kind; only ids and
// small values are stored.
export const NOTIFICATION_KINDS = [
  "listing_approved",
  "listing_returned",
  "listing_expiring",
  "inquiry_received",
  "inquiry_answered",
  "saved_search_match",
  "id_verification_result",
] as const;
export const notificationSchema = z
  .object({
    id: idSchema,
    userId: userIdSchema,
    kind: z.enum(NOTIFICATION_KINDS),
    listingId: orNull(idSchema),
    inquiryId: orNull(idSchema),
    savedSearchId: orNull(idSchema),
    data: z
      .record(z.string().max(40), z.union([z.string().max(200), z.number(), z.boolean()]))
      .refine((value) => Object.keys(value).length <= 10)
      .default({}),
    readAt: orNull(dateTimeSchema),
    createdAt: dateTimeSchema,
  })
  .strict();
export type Notification = z.infer<typeof notificationSchema>;
export const notificationsReadSchema = z
  .object({ ids: z.array(idSchema).min(1).max(100) })
  .strict();
