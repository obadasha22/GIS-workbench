import { z } from "zod";
import { orNull } from "./common";
import { listingStatusSchema, type ListingStatus } from "./listing";
import { parcelStatusSchema, type ParcelStatus } from "./parcel";
import type { UserRole } from "./people";

// Review workflow. Nothing reaches the portal before a reviewer approves it. Every status
// change is stored with its actor and note.

/** Who may make a status change: the record's author, a role, or the daily expiry job. */
export type TransitionActor = "author" | UserRole | "system";
type Transitions<S extends string> = Record<S, Partial<Record<S, TransitionActor[]>>>;

const REVIEW: TransitionActor[] = ["reviewer", "admin"];
const OWNER: TransitionActor[] = ["author", "reviewer", "admin"];

export const LISTING_TRANSITIONS: Transitions<ListingStatus> = {
  draft: { in_review: ["author", "admin"], withdrawn: OWNER },
  in_review: { active: REVIEW, draft: OWNER, withdrawn: OWNER },
  active: { under_offer: OWNER, closed: OWNER, withdrawn: OWNER, expired: ["system"] },
  under_offer: { active: OWNER, closed: OWNER, withdrawn: OWNER, expired: ["system"] },
  closed: {},
  withdrawn: { draft: ["author", "admin"] },
  expired: { draft: ["author", "admin"] },
};

export const PARCEL_TRANSITIONS: Transitions<ParcelStatus> = {
  draft: { in_review: ["author", "data_entry", "admin"] },
  in_review: { published: REVIEW, draft: ["author", ...REVIEW] },
  published: { retired: REVIEW, draft: REVIEW },
  retired: {},
};

export type Actor = { role: UserRole; isAuthor: boolean } | "system";
/**
 * Whether `actor` may move a record from one status to another. Content edits are separate:
 * when an agent edits an active listing, the API moves it back to in_review.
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
  return allowed.includes(actor.role) || (actor.isAuthor && allowed.includes("author"));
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
