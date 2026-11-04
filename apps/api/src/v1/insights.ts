import type { Hono } from "hono";
import {
  contactFollowUpInputSchema,
  contactRevealStateSchema,
  dashboardSchema,
  idSchema,
} from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { caller, PAGE_SIZE, pageNumber, readQuery } from "./input";

// What the team reads back from the clients' side: the logged call and WhatsApp taps, grouped
// per listing and client with a follow-up mark (UX-10), and one count for every action that
// waits on the home page (UX-11). Agents see neither the clients' taps nor other agents' work.

// $1 listing, $2 state, $3 offset. `followed_up_at` is the mark of the latest tap of the pair.
const LIST_REVEALS = `WITH f AS (
    SELECT c.listing_id, c.viewer_id, min(c.revealed_at) AS first_at,
      max(c.revealed_at) AS last_at, count(*)::int AS taps,
      max(c.followed_up_at) AS followed_up_at, max(c.followed_up_by) AS followed_up_by
    FROM realestate.contact_reveals c
    WHERE ($1::uuid IS NULL OR c.listing_id = $1::uuid)
    GROUP BY c.listing_id, c.viewer_id
    HAVING ($2::text IS NULL OR ($2::text = 'done') = (max(c.followed_up_at) IS NOT NULL))
  ) SELECT (SELECT count(*)::int FROM f) AS total,
    COALESCE((SELECT json_agg(json_build_object(
        'listingId', p.listing_id,
        'listingTitle', json_build_object('ar', l.title_ar, 'en', l.title_en),
        'viewerId', p.viewer_id, 'viewerName', u.display_name,
        -- Approving a join request does not copy its phone to the account, so fall back to it.
        'viewerPhone', COALESCE(u.phone, (SELECT r.phone FROM realestate.access_requests r
          WHERE r.user_id = u.id ORDER BY r.created_at DESC LIMIT 1)),
        'viewerEmail', u.email,
        'firstRevealedAt', ${iso("p.first_at")}, 'lastRevealedAt', ${iso("p.last_at")},
        'reveals', p.taps, 'followedUpAt', ${iso("p.followed_up_at")},
        'followedUpBy', p.followed_up_by)
      ORDER BY p.last_at DESC, p.listing_id, p.viewer_id)
      FROM (SELECT * FROM f ORDER BY last_at DESC, listing_id, viewer_id
        LIMIT ${PAGE_SIZE} OFFSET $3::int) p
      JOIN realestate.listings l ON l.id = p.listing_id
      JOIN realestate.users u ON u.id = p.viewer_id), '[]'::json) AS items`;

// Marks every tap of the pair. Repeating it is harmless and keeps the first marker.
const FOLLOW_UP = `UPDATE realestate.contact_reveals
  SET followed_up_at = COALESCE(followed_up_at, now()),
    followed_up_by = COALESCE(followed_up_by, $3::text)
  WHERE listing_id = $1::uuid AND viewer_id = $2::text`;

// One statement, so the home page costs one round trip. $1 all listings (not an agent),
// $2 caller, $3 supervisor or admin, $4 admin.
const DASHBOARD = `SELECT
  (SELECT count(*)::int FROM realestate.access_requests r WHERE r.status = 'pending'
    AND $3::boolean) AS "joinRequests",
  (SELECT count(*)::int FROM realestate.listings l WHERE l.status = 'in_review'
    AND ($1::boolean OR l.author_id = $2::text)) AS "listingsInReview",
  (SELECT count(*)::int FROM realestate.invitations i WHERE i.status = 'awaiting_approval'
    AND $4::boolean) AS "invitationsAwaiting",
  (SELECT count(*)::int FROM realestate.listings l
    WHERE l.status IN ('active', 'under_offer') AND l.offer_deadline >= now()
      AND l.offer_deadline < now() + interval '7 days'
      AND ($1::boolean OR l.author_id = $2::text)) AS "offersClosingSoon",
  (SELECT count(DISTINCT (c.listing_id, c.viewer_id))::int FROM realestate.contact_reveals c
    WHERE c.followed_up_at IS NULL AND $1::boolean) AS "interestedOpen",
  -- Reported, never deleted: people who signed up long ago and never asked for access.
  (SELECT count(*)::int FROM realestate.users u
    WHERE u.status = 'pending' AND u.created_at < now() - interval '30 days'
      AND NOT EXISTS (SELECT 1 FROM realestate.access_requests r
        WHERE r.user_id = u.id AND r.status = 'pending')
      AND NOT EXISTS (SELECT 1 FROM realestate.invitations i
        WHERE i.email = u.email AND i.status IN ('open', 'awaiting_approval'))
      AND $3::boolean) AS "pendingAccounts"`;

export function insightRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/contact-reveals", access("staff_read"), async (c) => {
    const query = readQuery(c, ["listingId", "state", "page"]);
    const listing = query?.listingId === undefined ? null : idSchema.safeParse(query.listingId);
    const state =
      query?.state === undefined ? null : contactRevealStateSchema.safeParse(query.state);
    const page = pageNumber(query?.page);
    if (!query || listing?.success === false || state?.success === false || !page)
      return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ total: number; items: unknown[] }>(LIST_REVEALS, [
        listing?.data ?? null,
        state?.data ?? null,
        (page - 1) * PAGE_SIZE,
      ]);
    return c.json({
      items: row?.items ?? [],
      total: row?.total ?? 0,
      page,
      pageSize: PAGE_SIZE,
    });
  });

  app.post("/contact-reveals/follow-up", access("editor"), async (c) => {
    const body = await c.req.json().catch(() => null);
    const input = contactFollowUpInputSchema.safeParse(body);
    if (!input.success) return fail(c, "invalid_input", 400);
    await c.get("db").query(FOLLOW_UP, [input.data.listingId, input.data.viewerId, caller(c).id]);
    return c.body(null, 204);
  });

  app.get("/dashboard", access("back_office_read"), async (c) => {
    const user = caller(c);
    const staff = user.role === "admin" || user.role === "supervisor";
    const [row] = await c
      .get("db")
      .query<Record<string, number>>(DASHBOARD, [
        user.role !== "agent",
        user.id,
        staff,
        user.role === "admin",
      ]);
    return c.json(dashboardSchema.parse(row ?? {}));
  });
}
