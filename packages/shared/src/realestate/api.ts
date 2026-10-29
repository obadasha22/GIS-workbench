import { z } from "zod";
import type { UserRole } from "./people";

// Error bodies are `{ "error": code }`; the interface translates the code. The first codes
// match the existing map API.
export const API_ERRORS = [
  "invalid_input", // 400: body, query or id failed the schema
  "access_denied", // 403: not signed in or role too low
  "read_only", // 403: signed in, but this role cannot write here
  "verification_required", // 403: owner names need an approved ID check
  "not_found", // 404
  "conflict", // 409: version is not the stored version
  "invalid_transition", // 409: status change not allowed for this actor
  "outside_region", // 422: geometry or point outside Damascus + Rif Dimashq
  "parcel_overlap", // 422: overlaps another parcel that is not retired
  "shares_exceeded", // 422: ownership shares above 2400
  "unknown_code", // 422: code missing from the catalog, or subtype outside its category
  "payload_too_large", // 413
  "rate_limited", // 429
  "setup_required", // 503: database or auth not configured
  "storage_unavailable", // 503
] as const;
export const apiErrorSchema = z.object({ error: z.enum(API_ERRORS) }).strict();
export type ApiError = z.infer<typeof apiErrorSchema>;

/**
 * Who may call a route. "public" needs no sign-in; "signed_in" is any role; "verified" is a
 * signed-in user with an approved ID check; the rest are the lowest role allowed.
 */
export const ACCESS_LEVELS = [
  "public",
  "signed_in",
  "verified",
  "agent",
  "data_entry",
  "reviewer",
  "admin",
] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

// Roles in rising order of trust. An agent is not staff: agents reach only their own records.
const RANK: Record<UserRole, number> = {
  client: 0,
  agent: 1,
  data_entry: 2,
  reviewer: 3,
  admin: 4,
};
const NEEDS: Record<Exclude<AccessLevel, "public" | "signed_in" | "verified">, number> = {
  agent: 1,
  data_entry: 2,
  reviewer: 3,
  admin: 4,
};

/** Whether a user (or an anonymous visitor, null) passes a route's access level. */
export function hasAccess(
  user: { role: UserRole; idVerified: boolean } | null,
  level: AccessLevel,
): boolean {
  if (level === "public") return true;
  if (!user) return false;
  if (level === "signed_in") return true;
  if (level === "verified") return user.idVerified || RANK[user.role] >= RANK.data_entry;
  return RANK[user.role] >= NEEDS[level];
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
} as const;
