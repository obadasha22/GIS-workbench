import { z } from "zod";
import type { UserRole, UserStatus } from "./people";

// Error bodies are `{ "error": code }`; the interface translates the code. The first codes
// match the existing map API.
export const API_ERRORS = [
  "invalid_input", // 400: body, query or id failed the schema
  "access_denied", // 403: not signed in or role too low
  "read_only", // 403: signed in, but this role cannot write here
  "verification_required", // 403: owner names need an approved ID check
  "not_approved", // 403: signed in, but the account is pending, suspended or closed
  "self_review", // 403: approving or deciding one's own record, request or ID check
  "second_admin_required", // 403: only an invitation another admin approved makes someone an admin
  "already_member", // 409: the invited email already belongs to an active account
  "not_found", // 404
  "conflict", // 409: version is not the stored version
  "invalid_transition", // 409: status change not allowed for this actor
  "invitation_invalid", // 410: unknown, used, revoked or expired
  "outside_region", // 422: geometry or point outside Damascus + Rif Dimashq
  "parcel_overlap", // 422: overlaps another parcel that is not retired
  "shares_exceeded", // 422: ownership shares above 2400
  "unknown_code", // 422: code missing from the catalog, or subtype outside its category
  "owner_mismatch", // 422: the owner party's kind does not match the listing's owner kind
  "owner_required", // 422: a public owner's party must be linked before the listing is published
  "hidden_code", // 422: a hidden catalog code on a new or changed value
  "fixed_list", // 403: the list's codes are fixed by the contract (labels only)
  "code_taken", // 409: the list already has this code
  "code_in_use", // 409: hiding a code records use needs confirmHidden
  "bad_parent", // 422: the parent is missing from the parent list, or the list takes none
  "authority_missing", // 400: an agent's listing goes to review without the authority document
  "parcel_unavailable", // 422: an agent's listing names a parcel that is not published or theirs
  "package_in_use", // 409: an access package still assigned to clients cannot be deleted
  "default_required", // 409: the default access package cannot be deleted or unmarked
  "not_a_client", // 409: access packages apply to clients (members) only
  "payload_too_large", // 413
  "rate_limited", // 429
  "setup_required", // 503: database or auth not configured
  "storage_unavailable", // 503
] as const;
export const apiErrorSchema = z.object({ error: z.enum(API_ERRORS) }).strict();
export type ApiError = z.infer<typeof apiErrorSchema>;

/**
 * Who may call a route.
 * - "public": everyone, signed in or not (landing page, invitation preview only)
 * - "account": any signed-in caller with a user row, any status (/me, the access request, accepting an invitation)
 * - "member": every role (active)
 * - "verified": member with an approved ID check, supervisor, admin
 * - "back_office_read": agent (own records), observer, editor, supervisor, admin
 * - "agent": agent (own records), editor, supervisor, admin
 * - "staff_read": observer, editor, supervisor, admin
 * - "editor": editor, supervisor, admin
 * - "supervisor": supervisor, admin
 * - "admin": admin
 */
export const ACCESS_LEVELS = [
  "public",
  "account",
  "member",
  // V4-9 removes this level: v4 has no ID checks. Kept until the routes that use it go.
  "verified",
  "back_office_read",
  "agent",
  "staff_read",
  "editor",
  "supervisor",
  "admin",
] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export const LEVEL_ROLES: Record<
  Exclude<AccessLevel, "public" | "account" | "verified">,
  readonly UserRole[]
> = {
  member: ["admin", "supervisor", "editor", "observer", "agent", "member"],
  back_office_read: ["admin", "supervisor", "editor", "observer", "agent"],
  agent: ["admin", "supervisor", "editor", "agent"],
  staff_read: ["admin", "supervisor", "editor", "observer"],
  editor: ["admin", "supervisor", "editor"],
  supervisor: ["admin", "supervisor"],
  admin: ["admin"],
};

/** Whether a user (or an anonymous visitor, null) passes a route's access level. */
export function hasAccess(
  user: { role: UserRole | null; status: UserStatus; idVerified: boolean } | null,
  level: AccessLevel,
): boolean {
  if (level === "public") return true;
  if (!user) return false;
  if (level === "account") return true;
  if (user.status !== "active" || user.role === null) return false;
  if (level === "member") return true;
  if (level === "verified") {
    return (
      (user.role === "member" && user.idVerified) ||
      user.role === "supervisor" ||
      user.role === "admin"
    );
  }
  return LEVEL_ROLES[level].includes(user.role);
}

/** A page of a back-office list. */
export function pageOf<T extends z.ZodType>(item: T) {
  return z
    .object({
      items: z.array(item).max(200),
      total: z.number().int().min(0),
      page: z.number().int().min(1),
      pageSize: z.number().int().min(1).max(200),
    })
    .strict();
}

/** Answer to a file upload: the object key to reference. */
export const uploadResultSchema = z.object({ key: z.string().min(1).max(200) }).strict();

/** An ID image (WebP, JPEG or PNG) sent to `/uploads/id`, in bytes. */
export const ID_IMAGE_MAX_BYTES = 2_000_000;

/** Per user and day, counted from the logs (ID images from the private bucket's listing). */
export const RATE_LIMITS = {
  contactReveals: 30,
  ownerNameParcels: 20,
  inquiries: 20,
  idVerificationSubmissions: 3,
  idUploads: 10,
  accessRequests: 3,
  invitations: 50,
} as const;
