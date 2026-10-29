import { z } from "zod";
import { orNull } from "./common";
import { listingStatusSchema, type ListingStatus } from "./listing";
import { parcelStatusSchema, type ParcelStatus } from "./parcel";
import type { UserRole } from "./people";

// Review workflow. Nothing reaches members before a supervisor approves it. Every status
// change is stored with its actor and note.

/** Who may make a status change: the record's author, a role, or the daily expiry job. */
export type TransitionActor = "author" | UserRole | "system";
type Transitions<S extends string> = Record<S, Partial<Record<S, TransitionActor[]>>>;

const REVIEW: TransitionActor[] = ["supervisor", "admin"];
const OWNER: TransitionActor[] = ["author", "supervisor", "admin"];

export const LISTING_TRANSITIONS: Transitions<ListingStatus> = {
  draft: { in_review: ["author", "supervisor", "admin"], withdrawn: OWNER },
  in_review: { active: REVIEW, draft: OWNER, withdrawn: OWNER },
  active: { under_offer: OWNER, closed: OWNER, withdrawn: OWNER, expired: ["system"] },
  under_offer: { active: OWNER, closed: OWNER, withdrawn: OWNER, expired: ["system"] },
  closed: {},
  withdrawn: { draft: ["author", "admin"] },
  expired: { draft: ["author", "admin"] },
};

export const PARCEL_TRANSITIONS: Transitions<ParcelStatus> = {
  draft: { in_review: ["author", "editor", "supervisor", "admin"] },
  in_review: { published: REVIEW, draft: ["author", ...REVIEW] },
  published: { retired: REVIEW, draft: REVIEW },
  retired: {},
};

/** Status changes that publish a record. Nobody makes one on a record they authored. */
export const APPROVALS = [
  { from: "in_review", to: "active" },
  { from: "in_review", to: "published" },
] as const;

export function isApproval(from: string, to: string): boolean {
  return APPROVALS.some((a) => a.from === from && a.to === to);
}

export type Actor = { role: UserRole | null; isAuthor: boolean } | "system";
/**
 * Whether `actor` may move a record from one status to another. Content edits are separate:
 * when an agent edits an active listing, the API moves it back to in_review. A pending user
 * (no role) moves nothing.
 */
export function canTransition<S extends string>(
  transitions: Transitions<S>,
  from: S,
  to: S,
  actor: Actor,
): boolean {
  const allowed = transitions[from][to];
  if (!allowed) return false;
  if (actor === "system") return allowed.includes("system");
  if (actor.isAuthor && isApproval(from, to)) return false;
  if (actor.role === null) return false;
  return allowed.includes(actor.role) || (actor.isAuthor && allowed.includes("author"));
}

/**
 * The error for a refused status change: `self_review` when only authorship stops an approval
 * (a supervisor approving their own record), otherwise `invalid_transition`.
 */
export function transitionError<S extends string>(
  transitions: Transitions<S>,
  from: S,
  to: S,
  actor: Exclude<Actor, "system">,
): "self_review" | "invalid_transition" {
  const asReviewer = { role: actor.role, isAuthor: false };
  return actor.isAuthor && isApproval(from, to) && canTransition(transitions, from, to, asReviewer)
    ? "self_review"
    : "invalid_transition";
}

const note = orNull(z.string().trim().min(1).max(1000));
const version = z.number().int().min(1);
export const listingStatusChangeSchema = z
  .object({ to: listingStatusSchema, note, version })
  .strict();
export const parcelStatusChangeSchema = z
  .object({ to: parcelStatusSchema, note, version })
  .strict();
export type ListingStatusChange = z.input<typeof listingStatusChangeSchema>;
export type ParcelStatusChange = z.input<typeof parcelStatusChangeSchema>;

/** One stored status change, newest last. */
export const statusEventSchema = z
  .object({
    entityType: z.enum(["listing", "parcel"]),
    entityId: z.uuid(),
    fromStatus: z.string(),
    toStatus: z.string(),
    // A user id, or "system" for the daily expiry job.
    actorId: z.string(),
    note: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .strict();
/** A full copy of a record at one version, kept for audit and undo. */
export const historyEntrySchema = z
  .object({
    version: z.number().int().min(1),
    snapshot: z.record(z.string(), z.unknown()),
    actorId: z.string(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export const historySchema = z
  .object({
    history: z.array(historyEntrySchema).max(500),
    events: z.array(statusEventSchema).max(500),
  })
  .strict();
export type StatusEvent = z.infer<typeof statusEventSchema>;
export type HistoryEntry = z.infer<typeof historyEntrySchema>;
