import { z } from "zod";
import { dateTimeSchema, idSchema, localizedText, orNull, phoneSchema, userIdSchema } from "./common";

// What the team reads about logged call and WhatsApp taps (UX-10) and what the back office's
// home page counts (UX-11). Both are staff-only; agents never see the deals of others.

/** One row per (listing, client): the taps of that pair, and the follow-up mark. */
export const contactRevealGroupSchema = z
  .object({
    listingId: idSchema,
    listingTitle: localizedText(200),
    viewerId: userIdSchema,
    viewerName: z.string().trim().min(1).max(100),
    viewerPhone: orNull(phoneSchema),
    viewerEmail: orNull(z.email().max(254)),
    firstRevealedAt: dateTimeSchema,
    lastRevealedAt: dateTimeSchema,
    reveals: z.number().int().min(1),
    followedUpAt: orNull(dateTimeSchema),
    followedUpBy: orNull(userIdSchema),
  })
  .strict();
export type ContactRevealGroup = z.infer<typeof contactRevealGroupSchema>;

export const contactRevealsPageSchema = z
  .object({
    items: z.array(contactRevealGroupSchema),
    total: z.number().int().min(0),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
  })
  .strict();
export type ContactRevealsPage = z.infer<typeof contactRevealsPageSchema>;

/** `open` = no tap of the pair is marked yet; `done` = it is. */
export const CONTACT_REVEAL_STATES = ["open", "done"] as const;
export const contactRevealStateSchema = z.enum(CONTACT_REVEAL_STATES);
export type ContactRevealState = z.infer<typeof contactRevealStateSchema>;

export const contactFollowUpInputSchema = z
  .object({ listingId: idSchema, viewerId: userIdSchema })
  .strict();
export type ContactFollowUpInput = z.infer<typeof contactFollowUpInputSchema>;

/** What waits for the signed-in staff member, as `/dashboard` counts it. */
export const dashboardSchema = z
  .object({
    joinRequests: z.number().int().min(0),
    listingsInReview: z.number().int().min(0),
    invitationsAwaiting: z.number().int().min(0),
    offersClosingSoon: z.number().int().min(0),
    interestedOpen: z.number().int().min(0),
    pendingAccounts: z.number().int().min(0),
  })
  .strict();
export type Dashboard = z.infer<typeof dashboardSchema>;
