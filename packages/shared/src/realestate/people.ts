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
import { userAccessInputSchema } from "./access-package";
import { partyKindSchema, rightTypeSchema, SHARES_TOTAL } from "./parcel";
import { listingSearchQuerySchema } from "./search";

// admin: everything, including users, invitations, roles, suspensions and the exchange rate;
//   the only role that approves a staff invitation.
// supervisor: publishes, returns and retires records; approves access requests; invites agents
//   and clients.
// editor: creates and changes parcels, rights, units, listings and projects as drafts and sends
//   them to review; never publishes.
// observer: reads what staff read, and the dashboard; never writes or sees owner names.
// agent: a licensed agent's own land and listings (always reviewed); browses like a client.
// member: a client who browses and taps phone or WhatsApp; the tap is logged. v4 keeps no
//   favourites, saved searches, notifications, inquiries or ID checks.
export const USER_ROLES = ["admin", "supervisor", "editor", "observer", "agent", "member"] as const;
export const userRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof userRoleSchema>;
export const STAFF_ROLES = [
  "admin",
  "supervisor",
  "editor",
  "observer",
] as const satisfies readonly UserRole[];

export const USER_STATUSES = ["pending", "active", "suspended", "closed"] as const;
export const userStatusSchema = z.enum(USER_STATUSES);
export type UserStatus = z.infer<typeof userStatusSchema>;

const userFields = z.object({
  id: userIdSchema,
  role: orNull(userRoleSchema),
  status: userStatusSchema,
  email: orNull(z.email().max(254)),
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
});

export const userSchema = userFields.strict().superRefine((user, ctx) => {
  if ((user.role === null) !== (user.status === "pending")) {
    ctx.addIssue({
      code: "custom",
      message: "role_status_mismatch",
      path: user.role === null ? ["role"] : ["status"],
    });
  }
});
export type User = z.infer<typeof userSchema>;

/** What a user may change about themselves. */
export const profileInputSchema = z
  .object({
    displayName: z.string().trim().min(1).max(100),
    phone: orNull(phoneSchema),
    version: z.number().int().min(1),
  })
  .strict();

export const userAccessChangeSchema = z
  .object({
    role: userRoleSchema,
    status: z.enum(["active", "suspended", "closed"]),
    agencyId: orNull(idSchema),
    agentVerified: z.boolean(),
    reason: orNull(z.string().trim().min(1).max(500)),
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((data, ctx) => {
    if ((data.status === "suspended" || data.status === "closed") && !data.reason) {
      ctx.addIssue({
        code: "custom",
        message: "reason_required",
        path: ["reason"],
      });
    }
  });
export type UserAccessChange = z.infer<typeof userAccessChangeSchema>;

export const INVITATION_DAYS = 7;
export const INVITER_ROLES: Record<"admin" | "supervisor", readonly UserRole[]> = {
  admin: USER_ROLES,
  supervisor: ["agent", "member"] as const,
} as const;

// The link is the key: whoever opens it and accepts gets the role, and the email is a label for
// the team (emails are not verified on this platform). Every invitation works as soon as it is
// made, except an admin invitation: `awaiting_approval` until a second, different admin approves
// it (migration 012). With no other active admin it works at once.
export const INVITATION_STATUSES = [
  "open",
  "accepted",
  "awaiting_approval",
  "revoked",
  "expired",
] as const;
export const invitationStatusSchema = z.enum(INVITATION_STATUSES);
export type InvitationStatus = z.infer<typeof invitationStatusSchema>;

export const invitationInputSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    role: userRoleSchema,
    agencyId: orNull(idSchema),
    note: orNull(z.string().trim().min(1).max(300)),
    /** A client's access (migration 011), applied on acceptance; left out: the default. */
    access: userAccessInputSchema.omit({ version: true }).nullish(),
  })
  .strict();
export type InvitationInput = z.input<typeof invitationInputSchema>;

const invitationFields = z.object({
  id: idSchema,
  email: z.email().max(254),
  role: userRoleSchema,
  agencyId: orNull(idSchema),
  note: orNull(z.string().max(300)),
  status: invitationStatusSchema,
  invitedBy: userIdSchema,
  expiresAt: dateTimeSchema,
  acceptedBy: orNull(userIdSchema),
  acceptedAt: orNull(dateTimeSchema),
  revokedAt: orNull(dateTimeSchema),
  // The second admin who approved an admin invitation.
  approvedBy: orNull(userIdSchema),
  approvedAt: orNull(dateTimeSchema),
  // Bumped by every status change, so an approval cannot be applied twice.
  version: z.number().int().min(1),
  createdAt: dateTimeSchema,
});
export const invitationSchema = invitationFields.strict();
export type Invitation = z.infer<typeof invitationSchema>;

export const invitationCreatedSchema = invitationFields
  .extend({
    token: z.string().min(1).max(128),
  })
  .strict();
export type InvitationCreated = z.infer<typeof invitationCreatedSchema>;

/** The approve and reject bodies: the invitation version the admin saw. */
export const invitationDecisionSchema = z.object({ version: z.number().int().min(1) }).strict();
export type InvitationDecision = z.infer<typeof invitationDecisionSchema>;

/** GET /manage/invitations: newest first, filtered and paged on the server. */
export const invitationsPageSchema = z
  .object({
    items: z.array(invitationSchema),
    total: z.number().int().min(0),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
  })
  .strict();
export type InvitationsPage = z.infer<typeof invitationsPageSchema>;

/** What the link shows to whoever holds it; the email is the one the team typed. */
export const invitationPreviewSchema = z
  .object({
    email: z.email().max(254),
    role: userRoleSchema,
    inviterName: z.string().min(1).max(100),
    expiresAt: dateTimeSchema,
    status: invitationStatusSchema,
  })
  .strict();
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

export const ACCESS_REQUEST_KINDS = ["agent", "member"] as const;
export const accessRequestKindSchema = z.enum(ACCESS_REQUEST_KINDS);
export type AccessRequestKind = z.infer<typeof accessRequestKindSchema>;

export const accessRequestInputSchema = z
  .object({
    kind: accessRequestKindSchema,
    displayName: z.string().trim().min(1).max(100),
    phone: phoneSchema,
    reason: z.string().trim().min(10).max(500),
    agencyName: orNull(z.string().trim().min(1).max(200)),
    licenseNo: orNull(z.string().trim().min(1).max(50)),
  })
  .strict()
  .superRefine((req, ctx) => {
    if (req.kind === "agent" && !req.agencyName) {
      ctx.addIssue({
        code: "custom",
        message: "agency_name_required",
        path: ["agencyName"],
      });
    }
  });
export type AccessRequestInput = z.infer<typeof accessRequestInputSchema>;

export const ACCESS_REQUEST_STATUSES = ["pending", "approved", "rejected", "withdrawn"] as const;
export const accessRequestStatusSchema = z.enum(ACCESS_REQUEST_STATUSES);
export type AccessRequestStatus = z.infer<typeof accessRequestStatusSchema>;

const accessRequestFields = z.object({
  id: idSchema,
  userId: userIdSchema,
  email: z.email().max(254),
  kind: accessRequestKindSchema,
  displayName: z.string().trim().min(1).max(100),
  phone: phoneSchema,
  reason: z.string().trim().min(10).max(500),
  agencyName: orNull(z.string().trim().min(1).max(200)),
  licenseNo: orNull(z.string().trim().min(1).max(50)),
  status: accessRequestStatusSchema,
  decidedBy: orNull(userIdSchema),
  decidedAt: orNull(dateTimeSchema),
  rejectionReason: orNull(z.string().trim().min(1).max(500)),
  version: z.number().int().min(1),
  createdAt: dateTimeSchema,
  updatedAt: dateTimeSchema,
});
export const accessRequestSchema = accessRequestFields.strict();
export type AccessRequest = z.infer<typeof accessRequestSchema>;

export const accessRequestDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    role: orNull(accessRequestKindSchema),
    agencyId: orNull(idSchema),
    reason: orNull(z.string().trim().min(1).max(500)),
    version: z.number().int().min(1),
    /** A client's access (migration 011); left out or null: the default package. */
    access: userAccessInputSchema.omit({ version: true }).nullish(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.decision === "approve" && !data.role) {
      ctx.addIssue({
        code: "custom",
        message: "role_required",
        path: ["role"],
      });
    }
    if (data.decision === "reject" && !data.reason) {
      ctx.addIssue({
        code: "custom",
        message: "reason_required",
        path: ["reason"],
      });
    }
  });
export type AccessRequestDecision = z.infer<typeof accessRequestDecisionSchema>;

export const USER_EVENT_KINDS = [
  "invited",
  "invitation_accepted",
  "request_submitted",
  "request_approved",
  "request_rejected",
  "access_changed",
] as const;
export const userEventKindSchema = z.enum(USER_EVENT_KINDS);
export type UserEventKind = z.infer<typeof userEventKindSchema>;

export const userEventSchema = z
  .object({
    id: z.number().int().positive(),
    userId: userIdSchema,
    kind: userEventKindSchema,
    fromRole: orNull(userRoleSchema),
    toRole: orNull(userRoleSchema),
    fromStatus: orNull(userStatusSchema),
    toStatus: orNull(userStatusSchema),
    reason: orNull(z.string().max(500)),
    actorId: orNull(userIdSchema),
    createdAt: dateTimeSchema,
  })
  .strict();
export type UserEvent = z.infer<typeof userEventSchema>;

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
